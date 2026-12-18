#!/usr/bin/env node
// Guard: no new "AI slop" in user-visible copy.
//   FAIL  em-dash (or " -- " stand-in) in a user-visible string added in the diff (Python user copy: push, notification,
//         recommendation text) -- web/app TypeScript is already covered tree-wide by check_emdash_copy.mjs.
//   FAIL  emoji used as an icon or bullet in web-next/src or mobile/src (whole tree; it is clean today, keep it so).
//         Use the platform's shared icon components. Typographic glyphs (arrows, check, close, bullets) are not emoji and
//         are only flagged by the warning list in the PR, not here.
//   WARN  hype/filler words and exclamation marks in added copy (printed, never fails).
//
// "Added in the diff" = lines added between COPY_SLOP_BASE (a commit sha or ref) and HEAD. With no base the diff checks
// are skipped with a notice; the whole-tree emoji check always runs.
//
// Usage: COPY_SLOP_BASE=<sha> node scripts/check_copy_slop.mjs
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { sourceFiles, codeLines } from "./guardrails/source.mjs";

export const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2705}\u{274C}\u{274E}\u{2B50}\u{26A0}\u{26A1}\u{2728}\u{2757}\u{2753}\u{2714}\u{2716}\u{2764}\u{FE0F}]/u;
const EM = /—|&mdash;|\\u2014/;
const DOUBLE_HYPHEN = / -- /;
export const HYPE = /\b(seamless(ly)?|supercharg\w*|elevat(e|es|ed|ing)|game[- ]chang\w*|revolutionar\w*|revolutioniz\w*|leverag(e|es|ed|ing)|delve\w*|cutting[- ]edge|next[- ]level|unleash\w*|empower\w*|effortless(ly)?|journey)\b/i;
const PLACEHOLDER = [/(["'`])(?:—|\\u2014)\1/g, />\s*—\s*</g];

const isComment = (t) => /^\s*(#|\/\/|\/\*|\*|\{\/\*)/.test(t);
const hasString = (t) => /["'`]/.test(t);

/** Classify one added line. `file` decides which rules apply. Returns { fail: string[], warn: string[] }. */
export function classifyAddedLine(file, line) {
  const out = { fail: [], warn: [] };
  if (isComment(line) || !hasString(line)) return out;
  const isPy = file.endsWith(".py");
  const isTs = /\.(tsx?)$/.test(file);
  if (!isPy && !isTs) return out;
  let rest = line;
  for (const re of PLACEHOLDER) rest = rest.replace(re, " ");
  if (isPy && (EM.test(rest) || DOUBLE_HYPHEN.test(rest))) out.fail.push("em-dash in user copy (use a colon, period or comma)");
  if (EMOJI.test(line)) out.fail.push("emoji used as an icon or bullet (use the shared icon components)");
  if (HYPE.test(line)) out.warn.push(`hype/filler word "${line.match(HYPE)[0]}"`);
  if (/[A-Za-z)]!(?=["'`<]|\s|$)/.test(line)) out.warn.push("exclamation mark in system copy");
  return out;
}

/** Parse `git diff -U0` output into { file, line, text } for added lines of user-source files. */
export function addedLines(diff) {
  const out = [];
  let file = null;
  let n = 0;
  for (const raw of diff.split("\n")) {
    if (raw.startsWith("+++ ")) { file = raw.slice(4).replace(/^b\//, ""); continue; }
    const h = raw.match(/^@@ -\S+ \+(\d+)/);
    if (h) { n = Number(h[1]); continue; }
    if (raw.startsWith("+") && !raw.startsWith("+++")) { if (file) out.push({ file, line: n, text: raw.slice(1) }); n += 1; }
  }
  return out.filter(({ file: f }) => userSource(f));
}

export function userSource(f) {
  if (/(^|\/)(tests?|__tests__|node_modules)\//.test(f) || /\.(test|spec)\./.test(f) || /(^|\/)test_[^/]*\.py$/.test(f)) return false;
  if (f.startsWith("scripts/")) return false;
  return /^(web-next\/src|mobile\/src)\/.*\.tsx?$/.test(f) || /^(modules|services)\/.*\.py$/.test(f);
}

function main() {
  const failures = [];
  const warnings = [];
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

  let files = 0;
  for (const { abs, rel } of sourceFiles(/\.(tsx?)$/)) {
    files += 1;
    codeLines(fs.readFileSync(abs, "utf8")).forEach((code, i) => {
      if (hasString(code) && EMOJI.test(code)) failures.push(`${rel}:${i + 1}: emoji used as an icon or bullet: ${code.trim().slice(0, 100)}`);
    });
  }

  const base = process.env.COPY_SLOP_BASE;
  let diffNote = "diff checks skipped (no COPY_SLOP_BASE)";
  if (base) {
    let diff = "";
    try {
      diff = execFileSync("git", ["diff", "-U0", "--no-color", base, "HEAD", "--", "web-next/src", "mobile/src", "modules", "services"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
      const added = addedLines(diff);
      for (const a of added) {
        const r = classifyAddedLine(a.file, a.text);
        for (const m of r.fail) failures.push(`${a.file}:${a.line}: ${m}: ${a.text.trim().slice(0, 100)}`);
        for (const m of r.warn) warnings.push(`${a.file}:${a.line}: ${m}: ${a.text.trim().slice(0, 100)}`);
      }
      diffNote = `${added.length} added lines checked against ${base.slice(0, 12)}`;
    } catch (e) {
      failures.push(`could not diff against COPY_SLOP_BASE=${base}: ${String(e.message).split("\n")[0]}`);
    }
  }

  if (warnings.length) console.warn(`check_copy_slop warnings (not failing):\n  ${warnings.join("\n  ")}`);
  if (failures.length) {
    console.error(`check_copy_slop failed. Remove em-dashes and emoji-as-icon from user copy:\n  ${failures.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`check_copy_slop: ok (${files} files scanned for emoji; ${diffNote})`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
