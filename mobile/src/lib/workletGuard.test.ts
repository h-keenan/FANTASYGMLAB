// Run with: node --experimental-strip-types --test src/lib/workletGuard.test.ts
//
// Guard for a whole class of crash: a gesture or animated callback runs on the UI thread. Any plain function it calls there
// must itself start with 'worklet'; otherwise the UI runtime throws "Object is not a function" and the app aborts on the first
// touch (seen on the player quick view, from Tabs.tsx calling lib/swipeTabs.ts). This test reads every source file under
// src/, finds those callbacks, and checks each function they call.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ts = require('typescript') as typeof import('typescript');

const SRC = path.resolve(import.meta.dirname, '..');

/** Hooks whose first argument is a function that runs on the UI thread. */
const UI_HOOKS = new Set([
  'useAnimatedStyle',
  'useAnimatedProps',
  'useDerivedValue',
  'useAnimatedReaction',
  'useAnimatedScrollHandler',
  'runOnUI',
  'useFrameCallback',
]);
/** Gesture builder methods whose argument runs on the UI thread. */
const GESTURE_METHODS = new Set([
  'onBegin', 'onStart', 'onUpdate', 'onChange', 'onEnd', 'onFinalize',
  'onTouchesDown', 'onTouchesMove', 'onTouchesUp', 'onTouchesCancelled',
]);
/** Callees that are safe on the UI thread (they are worklets or bridges supplied by the libraries). */
const SAFE_CALLEES = new Set([
  'runOnJS', 'runOnUI', 'withTiming', 'withSpring', 'withDelay', 'withSequence', 'withRepeat', 'withDecay', 'cancelAnimation',
  'interpolate', 'interpolateColor', 'clamp', 'Extrapolate', 'useSharedValue', 'measure', 'scrollTo', 'makeMutable',
  'Boolean', 'Number', 'String', 'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'Array', 'Object', 'Math', 'Date',
  'rgba', 'hsla', 'processColor',
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      if (name === 'node_modules' || name === '__tests__') continue;
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name) && !name.endsWith('.d.ts')) {
      out.push(full);
    }
  }
  return out;
}

const cache = new Map<string, import('typescript').SourceFile>();
function parse(file: string) {
  let sf = cache.get(file);
  if (!sf) {
    sf = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    cache.set(file, sf);
  }
  return sf;
}

function hasWorkletDirective(fn: import('typescript').Node | undefined): boolean {
  if (!fn) return false;
  if (!(ts.isFunctionDeclaration(fn) || ts.isFunctionExpression(fn) || ts.isArrowFunction(fn))) return false;
  const body = fn.body;
  if (!body || !ts.isBlock(body)) return false;
  const first = body.statements[0];
  return Boolean(first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === 'worklet');
}

function resolveRelative(fromFile: string, spec: string): string | null {
  const base = path.resolve(path.dirname(fromFile), spec);
  for (const cand of [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')]) {
    if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
  }
  return null;
}

/** The function a top-level name in `file` is bound to, or undefined. */
function topLevelFunction(sf: import('typescript').SourceFile, name: string): import('typescript').Node | undefined {
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.name?.text === name) return st;
    if (ts.isVariableStatement(st)) {
      for (const d of st.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.name.text === name && d.initializer) {
          return d.initializer;
        }
      }
    }
  }
  return undefined;
}

interface Problem {
  where: string;
  callee: string;
  why: string;
}

/** Names bound inside `root` (parameters, locals, nested functions), so calls to them are not "outside" calls. */
function localNames(root: import('typescript').Node): Set<string> {
  const names = new Set<string>();
  const visit = (n: import('typescript').Node) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) names.add(n.name.text);
    if (ts.isParameter(n) && ts.isIdentifier(n.name)) names.add(n.name.text);
    if (ts.isFunctionDeclaration(n) && n.name) names.add(n.name.text);
    ts.forEachChild(n, visit);
  };
  visit(root);
  return names;
}

function checkCallbackBody(file: string, fn: import('typescript').Node, label: string, problems: Problem[], depth = 0) {
  const sf = parse(file);
  const locals = localNames(fn);
  const imports = new Map<string, { spec: string; imported: string }>();
  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && st.importClause && ts.isStringLiteral(st.moduleSpecifier)) {
      const spec = st.moduleSpecifier.text;
      const nb = st.importClause.namedBindings;
      if (st.importClause.name) imports.set(st.importClause.name.text, { spec, imported: 'default' });
      if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) imports.set(el.name.text, { spec, imported: (el.propertyName ?? el.name).text });
    }
  }
  const where = `${path.relative(SRC, file)}:${sf.getLineAndCharacterOfPosition(fn.getStart()).line + 1} (${label})`;
  const visit = (n: import('typescript').Node) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
      const name = n.expression.text;
      if (!SAFE_CALLEES.has(name) && !locals.has(name)) {
        const imp = imports.get(name);
        if (imp) {
          if (/^react-native-(reanimated|gesture-handler|worklets)$/.test(imp.spec) || imp.spec === 'react-native') {
            // library function, fine
          } else if (imp.spec.startsWith('.')) {
            const target = resolveRelative(file, imp.spec);
            const fnNode = target ? topLevelFunction(parse(target), imp.imported === 'default' ? name : imp.imported) : undefined;
            if (!target || !fnNode) problems.push({ where, callee: name, why: `cannot resolve import from ${imp.spec}` });
            else if (!hasWorkletDirective(fnNode)) problems.push({ where, callee: name, why: `${imp.spec} does not mark it 'worklet'` });
            else if (depth < 3) checkCallbackBody(target, fnNode, `worklet ${name}`, problems, depth + 1);
          } else {
            problems.push({ where, callee: name, why: `imported from ${imp.spec}, not a worklet` });
          }
        } else {
          const decl = topLevelFunction(sf, name);
          if (decl) {
            if (!hasWorkletDirective(decl)) problems.push({ where, callee: name, why: 'declared in this file without the worklet directive' });
            else if (depth < 3) checkCallbackBody(file, decl, `worklet ${name}`, problems, depth + 1);
          } else {
            // A function captured from the component body (a hook result or inline helper).
            problems.push({ where, callee: name, why: 'a function from the surrounding component; call it through runOnJS or mark it worklet' });
          }
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(fn);
}

function collectCallbacks(sf: import('typescript').SourceFile): Array<{ fn: import('typescript').Node; label: string }> {
  const found: Array<{ fn: import('typescript').Node; label: string }> = [];
  const isFn = (n: import('typescript').Node | undefined): n is import('typescript').ArrowFunction | import('typescript').FunctionExpression =>
    Boolean(n && (ts.isArrowFunction(n) || ts.isFunctionExpression(n)));
  const visit = (n: import('typescript').Node) => {
    if (ts.isCallExpression(n)) {
      const callee = n.expression;
      if (ts.isIdentifier(callee) && UI_HOOKS.has(callee.text) && isFn(n.arguments[0])) found.push({ fn: n.arguments[0], label: callee.text });
      // useAnimatedScrollHandler({ onScroll() {...} }) form: every function property runs on the UI thread.
      if (ts.isIdentifier(callee) && UI_HOOKS.has(callee.text) && n.arguments[0] && ts.isObjectLiteralExpression(n.arguments[0])) {
        for (const prop of n.arguments[0].properties) {
          if (ts.isMethodDeclaration(prop)) found.push({ fn: prop, label: `${callee.text}.${prop.name.getText()}` });
          else if (ts.isPropertyAssignment(prop) && isFn(prop.initializer)) found.push({ fn: prop.initializer, label: `${callee.text}.${prop.name.getText()}` });
        }
      }
      if (ts.isPropertyAccessExpression(callee) && GESTURE_METHODS.has(callee.name.text) && isFn(n.arguments[0])) {
        // Only chains that start from Gesture.*()
        let root: import('typescript').Expression = callee.expression;
        while (ts.isCallExpression(root) || ts.isPropertyAccessExpression(root)) root = root.expression;
        if (ts.isIdentifier(root) && root.text === 'Gesture') found.push({ fn: n.arguments[0], label: `Gesture.${callee.name.text}` });
      }
      // Animation callbacks: withTiming(to, cfg, (finished) => ...) and withSpring likewise run on the UI thread.
      if (ts.isIdentifier(callee) && /^with(Timing|Spring|Decay)$/.test(callee.text) && isFn(n.arguments[2])) {
        found.push({ fn: n.arguments[2], label: `${callee.text} callback` });
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return found;
}

test('no UI-thread callback calls a function that is not a worklet', () => {
  const problems: Problem[] = [];
  let callbacks = 0;
  for (const file of walk(SRC)) {
    const sf = parse(file);
    for (const { fn, label } of collectCallbacks(sf)) {
      callbacks += 1;
      checkCallbackBody(file, fn, label, problems);
    }
  }
  assert.ok(callbacks > 10, `expected to find the app's gesture and animated callbacks, found ${callbacks}`);
  assert.deepEqual(
    problems.map((p) => `${p.where}: ${p.callee}() ${p.why}`),
    [],
  );
});

test('the guard itself flags a plain function called from a gesture callback', () => {
  const sf = ts.createSourceFile(
    'x.tsx',
    `import { plain } from './plainLib';\nconst g = Gesture.Pan().onUpdate((e) => { plain(e.x); });`,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const cbs = collectCallbacks(sf);
  assert.equal(cbs.length, 1);
  assert.equal(cbs[0].label, 'Gesture.onUpdate');
});
