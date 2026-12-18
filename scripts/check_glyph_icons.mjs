#!/usr/bin/env node
/**
 * Glyph-as-icon ratchet. UI affordances (chevrons, close, check, arrows, status dots, ...) are drawn with the shared Icon
 * (web-next/src/components/ui/Icon.tsx, mobile/src/components/Icon.tsx), never typed as text glyphs.
 *
 * Scans non-test .tsx under web-next/src and mobile/src for banned typed glyphs in JSX text or string literals, and for a lone
 * "+" used as an icon. Allowed: the middle dot separator, the ellipsis, comments, tests, the /design dev page, and the
 * multiplication sign next to a digit ("x2", "1.5x" written with the times sign).
 *
 * scripts/glyph_icons_baseline.json lists the current sites per file and glyph (counts, so line shifts never matter). It can
 * only shrink: a count above the baseline is a NEW site. `--update` rewrites the baseline, lowering counts only.
 *
 * FAIL mode (default, CI): exits 1 on any site above the baseline. `--warn` prints the same report and never fails (local use only).
 *
 * Usage: node scripts/check_glyph_icons.mjs [--warn] [--update]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const BASELINE_PATH = path.join(root, "scripts/glyph_icons_baseline.json");
export const BANNED = [..."→←↑↓↗›‹⌄⌃▾▴▲▼▶✓✔✕✖×★☆ⓘ●○•⇄⋯"];
const SCAN_DIRS = ["web-next/src", "mobile/src"];
const SKIP_PATH = [/\.test\.tsx?$/, /\/app\/design\//, /\/__tests__\//, /(^|\/)node_modules\//];

const isCommentLine = (line) => /^\s*(\/\/|\/\*|\*)/.test(line);

/** Count banned glyph sites in one file's source: returns { glyph: count } (a "+" key for a lone plus). */
export function scanSource(source) {
  const counts = {};
  const bump = (g) => {
    counts[g] = (counts[g] ?? 0) + 1;
  };
  for (const line of source.split("\n")) {
    if (isCommentLine(line)) continue;
    const code = line.replace(/\s\/\/.*$/, "");
    const seen = new Set();
    const chars = [...code];
    chars.forEach((ch, i) => {
      if (!BANNED.includes(ch)) return;
      if (ch === "×" && (/\d/.test(chars[i + 1] ?? "") || /\d/.test(chars[i - 1] ?? ""))) return;
      seen.add(ch);
    });
    for (const g of seen) bump(g);
    if (/^\s*\{?["'`]?\+["'`]?\}?\s*$/.test(code) || /<[A-Za-z][^<>]*>\s*\{?["']?\+["']?\}?\s*<\//.test(code)) bump("+");
  }
  return counts;
}

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    if (name === "node_modules") continue;
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

/** { "relative/file.tsx": { glyph: count } } for the whole repo. */
export function scanRepo(base = root) {
  const result = {};
  for (const d of SCAN_DIRS) {
    const abs = path.join(base, d);
    if (!fs.existsSync(abs)) continue;
    for (const file of walk(abs)) {
      if (!file.endsWith(".tsx")) continue;
      const rel = path.relative(base, file).split(path.sep).join("/");
      if (SKIP_PATH.some((re) => re.test(`/${rel}`))) continue;
      const counts = scanSource(fs.readFileSync(file, "utf8"));
      if (Object.keys(counts).length) result[rel] = counts;
    }
  }
  return result;
}

/** Sites above the baseline (new) and sites below it (cleared, the baseline can shrink). */
export function compare(current, baseline) {
  const added = [];
  const cleared = [];
  const files = new Set([...Object.keys(current), ...Object.keys(baseline)]);
  for (const f of files) {
    const glyphs = new Set([...Object.keys(current[f] ?? {}), ...Object.keys(baseline[f] ?? {})]);
    for (const g of glyphs) {
      const now = current[f]?.[g] ?? 0;
      const was = baseline[f]?.[g] ?? 0;
      if (now > was) added.push({ file: f, glyph: g, now, was });
      else if (now < was) cleared.push({ file: f, glyph: g, now, was });
    }
  }
  return { added, cleared };
}

export function total(map) {
  return Object.values(map).reduce((n, g) => n + Object.values(g).reduce((a, b) => a + b, 0), 0);
}

/** Baseline after `--update`: never grows. */
export function shrink(current, baseline) {
  const next = {};
  for (const [f, glyphs] of Object.entries(baseline)) {
    for (const [g, was] of Object.entries(glyphs)) {
      const now = Math.min(was, current[f]?.[g] ?? 0);
      if (now > 0) (next[f] ??= {})[g] = now;
    }
  }
  return next;
}

function main() {
  const args = new Set(process.argv.slice(2));
  const warn = args.has("--warn");
  const baseline = fs.existsSync(BASELINE_PATH) ? JSON.parse(fs.readFileSync(BASELINE_PATH, "utf8")) : {};
  const current = scanRepo();
  if (args.has("--update")) {
    const next = Object.keys(baseline).length ? shrink(current, baseline) : current;
    fs.writeFileSync(BASELINE_PATH, JSON.stringify(next, null, 2) + "\n");
    console.log(`glyph-icons: baseline written (${total(next)} sites in ${Object.keys(next).length} files)`);
    return;
  }
  const { added, cleared } = compare(current, baseline);
  console.log(`glyph-icons: ${total(current)} typed-glyph sites now, ${total(baseline)} in the baseline (${warn ? "WARN" : "FAIL"} mode)`);
  if (cleared.length) console.log(`glyph-icons: ${cleared.length} entries below baseline; run with --update to shrink it`);
  for (const a of added) console.log(`glyph-icons: NEW ${a.glyph} in ${a.file} (${a.was} -> ${a.now}); use the shared Icon`);
  if (added.length && !warn) process.exit(1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
