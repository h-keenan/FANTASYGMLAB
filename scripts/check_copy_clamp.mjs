#!/usr/bin/env node
// Guard: explanatory copy is never cut off by a line clamp (anti-slop guide: show the whole why). A name or a one-line label
// may truncate (`numberOfLines={1}`, `truncate`); a multi-line clamp is what hides a sentence.
//
// Flags, in web-next/src and mobile/src (tests and comments excluded), any clamp to 2 or more lines:
//   `numberOfLines={2..9}` (also `numberOfLines: 2` and `numberOfLines = 2` defaults), Tailwind `line-clamp-2..6`,
//   CSS `-webkit-line-clamp: 2+`, inline `WebkitLineClamp: 2+` and satori `lineClamp: 2+`.
//
// The allowlist (scripts/guardrails/clamp_allowlist.json) is a per-file RATCHET: { "<file>": { "max": n, "why": "..." } }.
// A file may not exceed its max, and a file below its max must lower it, so the list only shrinks. Every entry needs a reason.
//
// Usage: node scripts/check_copy_clamp.mjs   (exit 1 on any violation)
import fs from "node:fs";
import path from "node:path";
import { ROOT, sourceFiles, codeLines, ratchet, finish } from "./guardrails/source.mjs";

const ALLOW_PATH = path.join(ROOT, "scripts/guardrails/clamp_allowlist.json");
const CLAMP = [
  /numberOfLines\s*[=:]\s*\{?[^}\n]*?\b[2-9]\b/,
  /line-clamp-[2-9]\b/,
  /line-clamp\s*:\s*[2-9]\b/,
  /[lL]ineClamp\s*:\s*['"]?[2-9]\b/,
];

export function scan() {
  const found = new Map();
  for (const { abs, rel } of sourceFiles(/\.(tsx?|css)$/)) {
    for (const code of codeLines(fs.readFileSync(abs, "utf8"))) {
      if (CLAMP.some((re) => re.test(code))) found.set(rel, (found.get(rel) ?? 0) + 1);
    }
  }
  return found;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const found = scan();
  const allow = JSON.parse(fs.readFileSync(ALLOW_PATH, "utf8"));
  const problems = ratchet(found, allow, "multi-line clamp(s)");
  const total = [...found.values()].reduce((a, b) => a + b, 0);
  finish("check_copy_clamp", problems, "Multi-line clamp: let explanatory copy wrap in full. Only a name or a one-line label may truncate; if this really is a name, add a reasoned entry to scripts/guardrails/clamp_allowlist.json.", `${total} allowlisted sites in ${found.size} files, none new`);
}
