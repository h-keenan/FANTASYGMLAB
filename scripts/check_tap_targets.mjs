#!/usr/bin/env node
// Guard (tap-target audit 2026-12-24, coridian_): a thing meant to be tapped has a >= 44px (pt) hit area, and the WHOLE row / pill is the
// target, never a tiny inner control. This script flags the statically knowable cases:
//   app: a Pressable / PressableScale / TouchableOpacity / TouchableHighlight whose own style (inline or a `styles.x` entry in the same
//        file) fixes width / height / minWidth / minHeight below 44 and whose hitSlop does not make up the difference.
//   web: a <button>, <a> or <Link> whose inline style or Tailwind classes fix a width / height / min size below 44px.
// Grow the hit area, not the visual: min-height 44, padding, hitSlop (app) or an expanded ::after (web). A target that is
// intentionally small and already covered (an expanded ::after, a bigger parent target) carries `tap-ok: reason` in a comment on
// the line above or inside the opening tag.
//
// WARN mode: prints the findings and the count and exits 0 unless the count rises above scripts/tap_targets_baseline.json
// (the ratchet only moves down). `--strict` exits 1 on any finding; `--update-baseline` rewrites the baseline after a fix.
//
// Usage: node scripts/check_tap_targets.mjs [--strict] [--update-baseline] [--list]
import { readdirSync, readFileSync, statSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE = path.join(ROOT, "scripts/tap_targets_baseline.json");
const MIN = 44;
const APP_OPEN = /<(Pressable|PressableScale|TouchableOpacity|TouchableHighlight)\b/g;
const WEB_OPEN = /<(button|a|Link)\b/g;

function* walk(dir, exts) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* walk(full, exts);
    else if (exts.test(name) && !/\.test\./.test(name)) yield full;
  }
}

function openingTagEnd(src, start) {
  let depth = 0;
  for (let i = start; i < src.length; i += 1) {
    const c = src[i];
    if (c === "{") depth += 1;
    else if (c === "}") depth -= 1;
    else if (c === ">" && depth === 0 && src[i - 1] !== "=") return i;
  }
  return -1;
}

const lineOf = (src, idx) => src.slice(0, idx).split("\n").length;
const exempt = (src, idx, opening) => {
  if (/tap-ok:/.test(opening)) return true;
  const prev = src.slice(0, idx).split("\n").slice(-3).join("\n");
  return /tap-ok:/.test(prev);
};

/** Fixed dims found in a style fragment: { width, height, minWidth, minHeight } (numbers only). */
function dims(frag) {
  const out = {};
  for (const m of frag.matchAll(/\b(width|height|minWidth|minHeight)\s*:\s*([1-9]\d*(?:\.\d+)?)\b(?!\s*[%*+\-/])/g)) out[m[1]] = Number(m[2]);
  return out;
}

function styleEntry(src, name) {
  const m = src.match(new RegExp(`\\b${name}\\s*:\\s*\\{`));
  if (!m) return "";
  let depth = 0;
  for (let i = m.index + m[0].length - 1; i < src.length; i += 1) {
    if (src[i] === "{") depth += 1;
    else if (src[i] === "}" && (depth -= 1) === 0) return src.slice(m.index + m[0].length, i).replace(/\{[^{}]*\}/g, ""); // drop nested objects (shadowOffset, transform)
  }
  return "";
}

function slop(opening) {
  const m = opening.match(/hitSlop\s*=\s*\{([^]*?)\}(?=\s|\/|>|$)/);
  if (!m) return { x: 0, y: 0 };
  const body = m[1].replace(/^\{|\}$/g, "");
  if (/^\s*\d+(\.\d+)?\s*$/.test(body)) return { x: Number(body) * 2, y: Number(body) * 2 };
  const g = (k) => Number((body.match(new RegExp(`${k}\\s*:\\s*(\\d+)`)) ?? [0, 0])[1]);
  return { x: g("left") + g("right"), y: g("top") + g("bottom") };
}

export function scanApp(src, file) {
  const found = [];
  for (const m of src.matchAll(APP_OPEN)) {
    const end = openingTagEnd(src, m.index);
    if (end === -1) continue;
    const opening = src.slice(m.index, end + 1);
    if (exempt(src, m.index, opening)) continue;
    let frag = (opening.match(/style\s*=\s*\{([^]*)\}/) ?? [, ""])[1];
    const refs = [...frag.matchAll(/\bstyles\.(\w+)/g)].map((r) => r[1]);
    const d = {};
    for (const r of refs) Object.assign(d, dims(styleEntry(src, r)));
    Object.assign(d, dims(frag.replace(/styles\.\w+/g, ""))); // an inline entry comes later in the array, so it wins
    const s = slop(opening);
    const w = d.width ?? d.minWidth;
    const h = d.height ?? d.minHeight;
    const bad = [];
    if (w !== undefined && w + s.x < MIN) bad.push(`width ${w}${s.x ? `+${s.x} slop` : ""}`);
    if (h !== undefined && h + s.y < MIN) bad.push(`height ${h}${s.y ? `+${s.y} slop` : ""}`);
    if (bad.length) found.push({ file, line: lineOf(src, m.index), what: `${m[1]} ${bad.join(", ")}` });
  }
  return found;
}

const TW = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 7: 28, 8: 32, 9: 36, 10: 40, 11: 44 };
export function scanWeb(src, file) {
  const found = [];
  for (const m of src.matchAll(WEB_OPEN)) {
    const end = openingTagEnd(src, m.index);
    if (end === -1) continue;
    const opening = src.slice(m.index, end + 1);
    if (exempt(src, m.index, opening)) continue;
    if (/after:(absolute|-?inset)/.test(opening)) continue; // expanded ::after hit area
    const bad = [];
    for (const t of opening.matchAll(/(?<![-\w:])(min-)?([hw])-(\d+)(?![\w.\[/])/g)) {
      const px = TW[Number(t[3])];
      if (px !== undefined && px < MIN) bad.push(`${t[0]} (${px}px)`);
    }
    for (const t of opening.matchAll(/(?<![-\w:])(min-)?([hw])-\[(\d+)px\]/g)) if (Number(t[3]) < MIN) bad.push(`${t[0]}`);
    const style = (opening.match(/style=\{\{([^]*?)\}\}/) ?? [, ""])[1];
    for (const [k, v] of Object.entries(dims(style))) if (v < MIN) bad.push(`style ${k}: ${v}`);
    // a bigger min-height next to a small width still leaves the width short; only flag a size when nothing else grows it
    const hasMinH = /min-h-11|touch-target-min|minHeight:\s*(4[4-9]|[5-9]\d)/.test(opening);
    const filtered = bad.filter((b) => !(hasMinH && /(^|\s)(h-|min-h-|style height|style minHeight)/.test(b) && /\bmin-?h/i.test(opening) && /min-h-11|touch-target-min/.test(opening) && /h-/.test(b)));
    if (filtered.length) found.push({ file, line: lineOf(src, m.index), what: `<${m[1]}> ${filtered.join(", ")}` });
  }
  return found;
}

function main() {
  const args = new Set(process.argv.slice(2));
  const findings = [];
  for (const f of walk(path.join(ROOT, "mobile/src"), /\.tsx$/)) findings.push(...scanApp(readFileSync(f, "utf8"), path.relative(ROOT, f)));
  for (const f of walk(path.join(ROOT, "web-next/src"), /\.tsx$/)) findings.push(...scanWeb(readFileSync(f, "utf8"), path.relative(ROOT, f)));
  const app = findings.filter((x) => x.file.startsWith("mobile/")).length;
  const web = findings.length - app;
  if (args.has("--list") || args.has("--strict")) for (const x of findings) console.log(`${x.file}:${x.line}  ${x.what}`);
  if (args.has("--update-baseline")) {
    writeFileSync(BASELINE, JSON.stringify({ app, web }, null, 2) + "\n");
    console.log(`baseline written: app ${app}, web ${web}`);
    return;
  }
  const base = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : { app: 0, web: 0 };
  console.log(`tap targets under ${MIN}: app ${app} (baseline ${base.app}), web ${web} (baseline ${base.web}). Grow the hit area (min size 44, padding, hitSlop / ::after) or add \`tap-ok: reason\`.`);
  if (args.has("--strict") && findings.length) process.exit(1);
  if (app > base.app || web > base.web) {
    console.error("FAIL: new pressable under 44px (the baseline only shrinks). Run with --list to see them.");
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
