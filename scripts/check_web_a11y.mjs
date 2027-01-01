#!/usr/bin/env node
// Static accessibility guard for the website (web-next/src). Three rules that a screen reader user notices and a browser test
// does not (docs/ui-patterns.md, "Accessibility"):
//
//   1. Every route has its OWN title. A page.tsx needs `metadata` / `generateMetadata` in itself, in a layout.tsx next to it, or
//      (only when the trailing folders are dynamic, such as /matchup/[leagueId]) in the layout of the static folder above. A named
//      sub-page (/sim-leagues/[id]/chat) never borrows its parent's title, because the route announcer would say the same thing
//      for every page of the section. The root layout's "FantasyDesk" counts only for the home page itself.
//   2. Every hand-built role="radio" goes through the shared `useRadioGroup` hook (lib/useRadioGroup.ts: roving tabindex, Arrow,
//      Home and End). SegmentedControl implements the same keys itself and is the only exception.
//   3. aria-pressed never sits on a button whose name changes with the pressed state ("Remove X" / "Queue X"): a changing label
//      reads as "Remove X, pressed", which contradicts itself. Use one fixed name with aria-pressed, or a changing label alone.
//
// Usage: node scripts/check_web_a11y.mjs   (exit 1 on any violation)
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "web-next/src");
const APP = path.join(SRC, "app");

/** Files that legitimately contain role="radio" without the hook (they implement the same keys themselves). */
export const RADIO_HOOK_EXEMPT = ["components/ui/SegmentedControl.tsx"];

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full);
    else yield full;
  }
}

const isTest = (file) => /\.(test|spec)\.[tj]sx?$/.test(file);

// ---------------------------------------------------------------- 1. titles
const HAS_METADATA = /export\s+(?:const\s+metadata\b|(?:async\s+)?function\s+generateMetadata\b|const\s+generateMetadata\b)/;
const hasMetadata = (file) => existsSync(file) && HAS_METADATA.test(readFileSync(file, "utf8"));

/** Routes (as /a/[b]/c) whose page has no title of its own. `appDir` is the app folder. */
export function scanTitles(appDir = APP) {
  const out = [];
  for (const file of walk(appDir)) {
    if (path.basename(file) !== "page.tsx" || isTest(file)) continue;
    const dir = path.dirname(file);
    const own = hasMetadata(file) || hasMetadata(path.join(dir, "layout.tsx"));
    // Trailing dynamic folders share the title of the static folder above them (same page, another league or id).
    let owner = dir;
    while (owner !== appDir && /^\[.*\]$/.test(path.basename(owner))) owner = path.dirname(owner);
    const inherited = owner !== dir && owner !== appDir && hasMetadata(path.join(owner, "layout.tsx"));
    if (own || inherited) continue;
    out.push(`/${path.relative(appDir, dir).split(path.sep).join("/")}`.replace(/\/$/, "") || "/");
  }
  return out.sort();
}

// ---------------------------------------------------------------- 2. radios
const RADIO_ROLE = /\brole\s*[=:]\s*(?:\{[^}]*)?["']radio["']/;

/** True when `source` builds radios by hand without the shared hook. */
export function radioWithoutHook(source) {
  return RADIO_ROLE.test(source) && !/\buseRadioGroup\b/.test(source);
}

export function scanRadios(files = null) {
  const out = [];
  for (const file of files ?? [...walk(SRC)].filter((f) => /\.tsx?$/.test(f) && !isTest(f))) {
    const rel = path.relative(SRC, file).split(path.sep).join("/");
    if (RADIO_HOOK_EXEMPT.includes(rel) || rel === "lib/useRadioGroup.ts") continue;
    if (radioWithoutHook(readFileSync(file, "utf8"))) out.push(rel);
  }
  return out.sort();
}

// ---------------------------------------------------------------- 3. aria-pressed with a changing label
/** Index just past the `}` that closes the `{` at `start`, skipping strings and nested braces. */
function closeBrace(src, start) {
  let depth = 0;
  for (let i = start; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      const quote = ch;
      i += 1;
      while (i < src.length && src[i] !== quote) i += src[i] === "\\" ? 2 : 1;
    } else if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return src.length;
}

/** The JSX opening tag that starts at `<` index `at`: its text, and the index just past its `>`. */
function openingTag(src, at) {
  let i = at + 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "{") i = closeBrace(src, i);
    else if (ch === '"' || ch === "'") {
      const quote = ch;
      i += 1;
      while (i < src.length && src[i] !== quote) i += 1;
      i += 1;
    } else if (ch === ">") return { text: src.slice(at, i + 1), end: i + 1 };
    else i += 1;
  }
  return { text: src.slice(at), end: src.length };
}

const idents = (expr) => [...new Set((expr.match(/[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*/g) ?? []).filter((w) => !/^(true|false|null|undefined|Boolean|String)$/.test(w)))];
const mentions = (text, ids) => ids.some((id) => new RegExp(`(?<![\\w$.])${id.replace(/[.$]/g, "\\$&")}(?![\\w$])`).test(text));
const attrExpr = (tag, name) => {
  const at = tag.search(new RegExp(`\\s${name.replace("-", "\\-")}\\s*=\\s*\\{`));
  if (at < 0) return null;
  const open = tag.indexOf("{", at);
  return tag.slice(open + 1, closeBrace(tag, open) - 1);
};

/** Elements that carry aria-pressed while their accessible name or visible words change with the same value. */
export function scanPressed(source) {
  const out = [];
  const re = /<([A-Za-z][\w.]*)\b/g;
  let m;
  while ((m = re.exec(source))) {
    const { text: tag, end } = openingTag(source, m.index);
    if (!/\saria-pressed\s*=/.test(tag)) continue;
    const pressed = attrExpr(tag, "aria-pressed");
    if (pressed === null) continue;
    const ids = idents(pressed).filter((id) => id.length > 1 || id === "on");
    if (ids.length === 0) continue;
    const line = source.slice(0, m.index).split("\n").length;
    const label = attrExpr(tag, "aria-label");
    if (label !== null && /\?|\$\{/.test(label) && mentions(label, ids)) {
      out.push({ line, why: "aria-label changes with aria-pressed" });
      continue;
    }
    // Visible words that flip with the same value: {on ? "Remove" : "Queue"} before the closing tag.
    if (!/\saria-label\s*=/.test(tag) && !tag.endsWith("/>")) {
      const close = source.indexOf(`</${m[1]}>`, end);
      const body = close < 0 ? "" : source.slice(end, close);
      for (let i = 0; i < body.length; ) {
        if (body[i] === "<" && /[A-Za-z/]/.test(body[i + 1] ?? "")) {
          i = openingTag(body, i).end; // a child element's own attributes are not words
        } else if (body[i] === "{") {
          const stop = closeBrace(body, i);
          const expr = body.slice(i + 1, stop - 1);
          if (expr.includes("?") && /[?:]\s*["'`][^"'`]*[A-Za-z]/.test(expr) && mentions(expr, ids)) {
            out.push({ line, why: "visible label changes with aria-pressed" });
            break;
          }
          i = stop;
        } else i += 1;
      }
    }
  }
  return out;
}

export function scanAllPressed(files = null) {
  const out = [];
  for (const file of files ?? [...walk(SRC)].filter((f) => /\.tsx$/.test(f) && !isTest(f))) {
    const rel = path.relative(SRC, file).split(path.sep).join("/");
    for (const hit of scanPressed(readFileSync(file, "utf8"))) out.push(`${rel}:${hit.line} ${hit.why}`);
  }
  return out.sort();
}

export function run() {
  const problems = [];
  for (const route of scanTitles()) problems.push(`route has no title of its own: ${route} (add a layout.tsx with a title, see app/account/layout.tsx and lib/pageMetadata.ts)`);
  for (const file of scanRadios()) problems.push(`role="radio" without useRadioGroup: web-next/src/${file}`);
  for (const hit of scanAllPressed()) problems.push(`aria-pressed with a changing label: web-next/src/${hit}`);
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = run();
  if (problems.length > 0) {
    console.error(`web accessibility guard: ${problems.length} problem(s)\n`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  console.log("web accessibility guard: ok");
}
