#!/usr/bin/env node
/**
 * Design-token guard (phase 1 of the Apple-style consistency cleanup). The single source of truth is
 * web-next/src/lib/designTokens.ts (byte-identical twin in mobile/src/lib, enforced by check_lib_twins.mjs) plus lib/motion.ts
 * for durations. Two kinds of finding:
 *   1. DRIFT (fails, exit 1): the web CSS variables (--space-*, --radius-*, --text-*, --motion-*) or the app's theme.ts
 *      (spacing, radii, TYPE_RAMP) disagree with the token file, or the two token files differ.
 *   2. OFF-SCALE LITERALS (WARN only, never fails, `--strict` makes them fail for local use): spacing literals that are not on
 *      the 4-pt grid, corner radii that are not on the radius scale, and motion durations that are not a MOTION_MS value.
 *      The baseline counts are printed so the cleanup can be ratcheted later.
 *
 * Usage: node scripts/check_design_tokens.mjs [--strict] [--json]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const strict = process.argv.includes("--strict");
const asJson = process.argv.includes("--json");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const tokenSrc = read("web-next/src/lib/designTokens.ts");
const drift = [];
if (tokenSrc !== read("mobile/src/lib/designTokens.ts")) drift.push("designTokens.ts differs between web-next/src/lib and mobile/src/lib");

function objectOf(src, name) {
  const body = new RegExp(`export const ${name} = \\{([\\s\\S]*?)\\} as const`).exec(src)?.[1] ?? "";
  const out = {};
  for (const m of body.matchAll(/(?:"([\w-]+)"|(\w+)):\s*(\d+)/g)) out[m[1] ?? m[2]] = Number(m[3]);
  return out;
}
const SPACE = objectOf(tokenSrc, "SPACE");
const RADIUS = objectOf(tokenSrc, "RADIUS");
const TYPE = objectOf(tokenSrc, "TYPE_SIZE");
const WEIGHT = objectOf(tokenSrc, "FONT_WEIGHT");
const TYPE_FLOOR = Number(/export const TYPE_FLOOR = (\d+)/.exec(tokenSrc)?.[1] ?? 0);
const GRID = Number(/export const GRID = (\d+)/.exec(tokenSrc)?.[1] ?? 4);
const RHYTHM = objectOf(tokenSrc, "RHYTHM");
const MOTION = objectOf(read("web-next/src/lib/motion.ts"), "MOTION_MS");
if (!Object.keys(SPACE).length || !Object.keys(RADIUS).length || !Object.keys(TYPE).length || !Object.keys(MOTION).length) drift.push("could not parse the token files");
if (read("web-next/src/lib/motion.ts") !== read("mobile/src/lib/motion.ts")) drift.push("lib/motion.ts differs between web and app");

// ---- 1. drift -------------------------------------------------------------------------------------------------------------
const css = read("web-next/src/app/globals.css");
const theme = read("mobile/src/theme.ts");
const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const cssPx = (name) => {
  const m = new RegExp(`^\\s*--${name}:\\s*([\\d.]+)(px|rem);`, "m").exec(css);
  return m ? Math.round(parseFloat(m[1]) * (m[2] === "rem" ? 16 : 1)) : undefined;
};
for (const [k, v] of Object.entries(SPACE)) if (cssPx(`space-${k}`) !== v) drift.push(`web --space-${k} is ${cssPx(`space-${k}`)}, token says ${v}`);
for (const [k, v] of Object.entries(RADIUS)) if (cssPx(`radius-${k}`) !== v) drift.push(`web --radius-${k} is ${cssPx(`radius-${k}`)}, token says ${v}`);
for (const [k, v] of Object.entries(TYPE)) if (cssPx(`text-${kebab(k)}`) !== v) drift.push(`web --text-${kebab(k)} is ${cssPx(`text-${kebab(k)}`)}, token says ${v}`);
const appObj = (name, re) => {
  const body = re.exec(theme)?.[1] ?? "";
  const out = {};
  for (const m of body.matchAll(/(\w+):\s*(?:\{\s*size:\s*)?(\d+)/g)) out[m[1]] = Number(m[2]);
  return out;
};
const appSpace = appObj("spacing", /export const spacing = \{([\s\S]*?)\};/);
const appRadii = appObj("radii", /export const radii = \{([\s\S]*?)\};/);
const appType = appObj("TYPE_RAMP", /TYPE_RAMP = \{([\s\S]*?)\} as const/);
const appSpaceNames = { xs: "xs", sm: "sm", md: "md", lg: "lg", xl: "xl", xxl: "2xl" };
for (const [k, n] of Object.entries(appSpaceNames)) if (appSpace[k] !== SPACE[n]) drift.push(`app spacing.${k} is ${appSpace[k]}, token ${n} says ${SPACE[n]}`);
for (const k of ["sm", "md", "lg", "pill"]) if (appRadii[k] !== RADIUS[k]) drift.push(`app radii.${k} is ${appRadii[k]}, token says ${RADIUS[k]}`);
for (const [k, v] of Object.entries(TYPE)) if (appType[k] !== v) drift.push(`app TYPE_RAMP.${k} is ${appType[k]}, token says ${v}`);
for (const [k, v] of Object.entries(WEIGHT)) {
  const m = new RegExp(`^\\s*--font-weight-${k}:\\s*(\\d+);`, "m").exec(css);
  if (Number(m?.[1]) !== v) drift.push(`web --font-weight-${k} is ${m?.[1]}, token says ${v}`);
  const a = new RegExp(`export const fontWeights = \\{[^}]*\\b${k}:\\s*'(\\d+)'`).exec(theme);
  if (Number(a?.[1]) !== v) drift.push(`app fontWeights.${k} is ${a?.[1]}, token says ${v}`);
}
if (!Object.keys(WEIGHT).length) drift.push("could not parse FONT_WEIGHT");
if (TYPE_FLOOR !== Math.min(...Object.values(TYPE))) drift.push(`TYPE_FLOOR ${TYPE_FLOOR} is not the smallest TYPE_SIZE step`);
// Vertical rhythm: web --stack-gap / --section-gap / --heading-gap / --title-gap and the app's `rhythm` must equal RHYTHM.
if (!Object.keys(RHYTHM).length) drift.push("could not parse RHYTHM");
const rhythmCss = { stack: "stack-gap", section: "section-gap", heading: "heading-gap", title: "title-gap" };
for (const [k, n] of Object.entries(rhythmCss)) {
  const ref = new RegExp(`^\\s*--${n}:\\s*var\\(--space-([\\w]+)\\);`, "m").exec(css)?.[1];
  if (SPACE[ref] !== RHYTHM[k]) drift.push(`web --${n} is ${ref ? `var(--space-${ref})` : "missing"}, RHYTHM.${k} says ${RHYTHM[k]}`);
  const a = new RegExp(`export const rhythm = \\{[^}]*\\b${k}:\\s*spacing\\.(\\w+)`).exec(theme)?.[1];
  if (appSpace[a] !== RHYTHM[k]) drift.push(`app rhythm.${k} is ${a ? `spacing.${a}` : "missing"}, RHYTHM.${k} says ${RHYTHM[k]}`);
}
const motionCss = { instant: "motion-instant", fast: "motion-standard", base: "motion-base", emphasized: "motion-emphasized", slow: "motion-slow" };
for (const [k, n] of Object.entries(motionCss)) {
  const m = new RegExp(`^\\s*--${n}:\\s*(\\d+)ms;`, "m").exec(css);
  if (Number(m?.[1]) !== MOTION[k]) drift.push(`web --${n} is ${m?.[1]}ms, MOTION_MS.${k} says ${MOTION[k]}`);
}

// ---- 2. off-scale literals (warn) -------------------------------------------------------------------------------------------
function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    if (name === "node_modules") continue;
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}
const SKIP = [/\.test\.tsx?$/, /\/app\/design\//, /DesignScreen\.tsx$/, /\/shareCard\//, /global-error\.tsx$/];
const radiusOk = new Set([0, ...Object.values(RADIUS)]);
const motionOk = new Set(Object.values(MOTION));
const counts = { web: { spacing: 0, radius: 0, motion: 0 }, app: { spacing: 0, radius: 0, motion: 0 } };
const samples = { spacing: {}, radius: {}, motion: {} };
const byFile = {};
let currentFile = "";
let currentLine = 0;
const note = (kind, value) => {
  samples[kind][value] = (samples[kind][value] ?? 0) + 1;
  (byFile[currentFile] ??= []).push(`${currentLine}:${kind}:${value}`);
};
const offGrid = (n) => n !== 0 && n % GRID !== 0;
const stripComment = (line) => (/^\s*(\/\/|\/\*|\*)/.test(line) ? "" : line);

function scanWeb(file, source) {
  const isCss = file.endsWith(".css");
  for (const [li, raw] of source.split("\n").entries()) {
    currentLine = li + 1;
    const line = stripComment(raw);
    if (!line || (isCss && /^\s*--/.test(line))) continue;
    // Tailwind arbitrary spacing / radius / duration utilities.
    for (const m of line.matchAll(/\b(?:-?[mp][xytrbl]?|gap(?:-[xy])?|space-[xy]|inset(?:-[xy])?|top|left|right|bottom)-\[(-?[\d.]+)px\]/g)) if (offGrid(Math.abs(Number(m[1])))) (counts.web.spacing++, note("spacing", m[1]));
    // Tailwind half steps (gap-1.5 = 6px, p-2.5 = 10px, px-3.5 = 14px, p-0.5 = 2px): every .5 utility is off the 4-pt grid.
    for (const m of line.matchAll(/(?<![-\w])(?:-?[mp][xytrbl]?|gap(?:-[xy])?|space-[xy])-(\d+\.5)(?![\w.])/g)) (counts.web.spacing++, note("spacing", String(Number(m[1]) * 4)));
    for (const m of line.matchAll(/\brounded(?:-[a-z]{1,2})?-\[([\d.]+)px\]/g)) if (!radiusOk.has(Number(m[1]))) (counts.web.radius++, note("radius", m[1]));
    for (const m of line.matchAll(/\bduration-\[(\d+)ms\]/g)) if (!motionOk.has(Number(m[1]))) (counts.web.motion++, note("motion", m[1]));
    // CSS declarations and inline style objects (px literals only; var() tokens are already on the scale).
    for (const m of line.matchAll(/(?<![-\w])(?:padding|margin|gap|row-gap|column-gap)(?:-(?:top|right|bottom|left|inline|block))?:\s*([\d.]+)px\b/g)) if (offGrid(Number(m[1]))) (counts.web.spacing++, note("spacing", m[1]));
    for (const m of line.matchAll(/(?<![-\w])border-radius:\s*([\d.]+)px\b/g)) if (!radiusOk.has(Number(m[1]))) (counts.web.radius++, note("radius", m[1]));
    for (const m of line.matchAll(/(?<![-\w])(?:transition|animation)(?:-duration)?:[^;]*?\b([\d.]+)(ms|s)\b/g)) {
      const ms = Math.round(Number(m[1]) * (m[2] === "s" ? 1000 : 1));
      if (ms > 0 && !motionOk.has(ms)) (counts.web.motion++, note("motion", String(ms)));
    }
    if (!isCss) {
      for (const m of line.matchAll(/\b(?:padding|margin|gap)(?:Top|Right|Bottom|Left|Inline|Block)?:\s*(\d+)\b(?!\s*[*/+-])/g)) if (offGrid(Number(m[1]))) (counts.web.spacing++, note("spacing", m[1]));
      for (const m of line.matchAll(/\bborderRadius:\s*(\d+)\b(?!\s*[*/+-])/g)) if (!radiusOk.has(Number(m[1]))) (counts.web.radius++, note("radius", m[1]));
    }
  }
}
function scanApp(source) {
  for (const [li, raw] of source.split("\n").entries()) {
    currentLine = li + 1;
    const line = stripComment(raw);
    if (!line) continue;
    for (const m of line.matchAll(/\b(?:padding|margin|gap|rowGap|columnGap)(?:Top|Right|Bottom|Left|Horizontal|Vertical|Start|End)?:\s*(-?\d+(?:\.\d+)?)\b(?!\s*[*/+-])/g)) if (offGrid(Math.abs(Number(m[1])))) (counts.app.spacing++, note("spacing", m[1]));
    for (const m of line.matchAll(/\b(?:border(?:Top|Bottom)?(?:Left|Right|Start|End)?Radius):\s*(\d+(?:\.\d+)?)\b(?!\s*[*/+-])/g)) if (!radiusOk.has(Number(m[1]))) (counts.app.radius++, note("radius", m[1]));
    for (const m of line.matchAll(/\bduration:\s*(\d+)\b(?!\s*[*/+-])/g)) if (!motionOk.has(Number(m[1]))) (counts.app.motion++, note("motion", m[1]));
  }
}
for (const file of walk(path.join(root, "web-next/src"))) {
  const rel = path.relative(root, file);
  if (!/\.(tsx?|css)$/.test(file) || SKIP.some((r) => r.test(file))) continue;
  currentFile = rel;
  scanWeb(file, fs.readFileSync(file, "utf8"));
}
for (const file of walk(path.join(root, "mobile/src"))) {
  if (!/\.tsx?$/.test(file) || SKIP.some((r) => r.test(file))) continue;
  currentFile = path.relative(root, file);
  scanApp(fs.readFileSync(file, "utf8"));
}

// WARN-only ratchet: off-scale motion durations may only go down. A count above the baseline means NEW code added a duration
// that is not a MOTION_MS value (use var(--motion-*) on web, MOTION_MS / TRANSITION_MS from lib/motion in the app). Lower the
// baseline when you migrate literals. This never fails the build.
export const MOTION_BASELINE = { web: 55, app: 11 };
const motionWarnings = [];
for (const side of ["web", "app"]) {
  if (counts[side].motion > MOTION_BASELINE[side]) motionWarnings.push(`${side}: ${counts[side].motion} off-scale motion durations, baseline ${MOTION_BASELINE[side]}: new code must use the motion tokens`);
}
// WARN-only ratchet (warn mode first, never fails): off-scale SPACING and RADIUS literals may only go down. A count above the
// baseline means new code wrote a gap, padding, margin or corner radius that is not on the scale: use var(--space-*) /
// var(--stack-gap) / var(--radius-*) on web and spacing / rhythm / radii (theme.ts) in the app. Lower the baselines when you migrate.
export const SPACING_BASELINE = { web: 484, app: 504 };
export const RADIUS_BASELINE = { web: 29, app: 135 };
const layoutWarnings = [];
for (const side of ["web", "app"]) {
  if (counts[side].spacing > SPACING_BASELINE[side]) layoutWarnings.push(`${side}: ${counts[side].spacing} off-grid spacing literals, baseline ${SPACING_BASELINE[side]}: use the spacing / rhythm tokens`);
  if (counts[side].radius > RADIUS_BASELINE[side]) layoutWarnings.push(`${side}: ${counts[side].radius} off-scale radius literals, baseline ${RADIUS_BASELINE[side]}: use the radius tokens`);
}
const top = (kind) => Object.entries(samples[kind]).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([v, n]) => `${v}x${n}`).join(" ");
const total = (k) => counts.web[k] + counts.app[k];
if (asJson) console.log(JSON.stringify({ drift, counts, motionWarnings, layoutWarnings, byFile, top: { spacing: top("spacing"), radius: top("radius"), motion: top("motion") } }, null, 2));
else {
  console.log("Design-token baseline (WARN only: off-scale literals do not fail the build)");
  for (const k of ["spacing", "radius", "motion"]) console.log(`  off-scale ${k}: web ${counts.web[k]}, app ${counts.app[k]}, total ${total(k)}   top: ${top(k)}`);
}
for (const w of layoutWarnings) console.warn(`::warning title=Off-scale spacing or radius literal::${w}`);
for (const w of motionWarnings) console.warn(`::warning title=Off-scale motion literal::${w}`);
if (drift.length) {
  console.error(`Design-token DRIFT (${drift.length}):\n${drift.slice(0, 40).map((d) => `  - ${d}`).join("\n")}`);
  process.exit(1);
}
if (strict && (total("spacing") || total("radius") || total("motion"))) {
  console.error("--strict: off-scale literals present");
  process.exit(1);
}
if (!asJson) console.log("Design-token check passed (web CSS, app theme and the shared token file agree).");
