#!/usr/bin/env node
/**
 * Type-scale guard (docs/ui-patterns.md "Type scale"; UI_MAGNA_CARTA "Type scale"). ONE ramp across web + app:
 *   1. web: no arbitrary Tailwind text size (`text-[0.6875rem]`, `text-[11px]`, ...). Use text-caption / text-label /
 *      text-body-sm / text-body / text-body-lg / text-title-sm / text-title / text-headline / text-display / text-hero.
 *      (`text-[var(--...)]`, `text-[color:...]` colour forms are not sizes and stay legal.)
 *   2. web: no `font-size: <number>px|rem` in a stylesheet (use `var(--text-*)`); token definitions (`--x: ...`) and clamp()
 *      fluid tokens are the only exceptions. Nothing below 12px anywhere.
 *   3. web: no literal numeric/rem `fontSize` in inline styles, except the allowlist (fixed-canvas share cards, the
 *      root error page that renders without our CSS, avatar/crest text derived from its box size).
 *   4. the web ramp (globals.css `--text-*`) and the app ramp (mobile/src/theme.ts TYPE_RAMP) are identical.
 * The app's literal-fontSize ratchet lives in mobile/src/lib/typographyMinimums.test.ts. Run by web `npm test`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEB = path.join(root, "web-next/src");
const failures = [];

/** Inline numeric fontSize that is deliberate: fixed-canvas image renderers, and the error page with no stylesheet. */
const INLINE_ALLOW = [/components\/ModelRadarChart\.tsx$/, /\/lib\/shareCard\//, /app\/global-error\.tsx$/, /app\/design\//];

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

for (const file of walk(WEB)) {
  const rel = path.relative(root, file);
  if (/\.test\.tsx?$/.test(file)) continue;
  if (/\.(tsx?|css)$/.test(file)) {
    const lines = fs.readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      const at = `${rel}:${i + 1}`;
      for (const m of line.matchAll(/\btext-\[(-?[\d.]+(?:px|rem|em|pt))\]/g)) failures.push(`${at} arbitrary text size ${m[0]}; use a ramp utility (text-caption ... text-hero)`);
      if (file.endsWith(".css") && !/^\s*--/.test(line)) {
        for (const m of line.matchAll(/(?<![-\w])font-size:\s*([\d.]+(?:px|rem|em|pt))/g)) failures.push(`${at} literal font-size ${m[1]}; use var(--text-*)`);
      }
      if (/\.tsx?$/.test(file) && !INLINE_ALLOW.some((r) => r.test(file))) {
        for (const m of line.matchAll(/\bfontSize:\s*("[\d.]+(?:px|rem)"|\d+(?:\.\d+)?\b(?!\s*[*/+-]))/g)) failures.push(`${at} literal inline fontSize ${m[1]}; use "var(--text-*)" or a ramp class`);
      }
    });
  }
}

// Parity: web --text-* === app TYPE_RAMP (px).
const css = fs.readFileSync(path.join(WEB, "app/globals.css"), "utf8");
const theme = fs.readFileSync(path.join(root, "mobile/src/theme.ts"), "utf8");
const camel = (s) => s.replace(/-(\w)/g, (_, c) => c.toUpperCase());
const web = {};
for (const m of css.matchAll(/^\s*--text-([a-z-]+):\s*([\d.]+)rem;/gm)) web[camel(m[1])] = Math.round(parseFloat(m[2]) * 16);
const block = /TYPE_RAMP = \{([\s\S]*?)\} as const/.exec(theme)?.[1] ?? "";
const app = {};
for (const m of block.matchAll(/(\w+):\s*\{\s*size:\s*(\d+)/g)) app[m[1]] = Number(m[2]);
const names = new Set([...Object.keys(web), ...Object.keys(app)]);
if (names.size < 10) failures.push(`type ramp incomplete (web ${Object.keys(web).length}, app ${Object.keys(app).length} steps)`);
for (const n of names) {
  if (web[n] !== app[n]) failures.push(`ramp drift: ${n} web=${web[n]} app=${app[n]}`);
  if (web[n] < 12) failures.push(`ramp step ${n} below the 12px floor`);
}

if (failures.length) {
  console.error(`Type-scale guard failed (${failures.length}):\n${failures.slice(0, 60).join("\n")}`);
  process.exit(1);
}
console.log(`Type-scale guard passed (${names.size} ramp steps, web and app identical).`);
