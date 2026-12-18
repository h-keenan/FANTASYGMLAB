#!/usr/bin/env node
// Guard: no em-dash (U+2014) in user-visible strings anywhere in web-next/src and mobile/src (house rule: use a colon,
// period or comma). Comments are ignored. The one exception is a lone dash standing for "no value" in a stat slot
// ("—" as the whole string or the whole JSX text), which is a placeholder, not copy.
// check_onboarding_copy.mjs stays as the stricter guard for onboarding files (it has no placeholder exception).
//
// Usage: node scripts/check_emdash_copy.mjs   (exit 1 on any violation)
import fs from "node:fs";
import path from "node:path";
import { sourceFiles, codeLines, finish, ROOT } from "./guardrails/source.mjs";

// Per-line exceptions: { file, needle, why }. Keep this empty unless a string cannot change.
const ALLOW = [
  { file: "web-next/src/components/WaiversContent.tsx", needle: "Place claims in Sleeper", why: "WaiversContent.test.tsx pins this exact disclosure string; tests are never edited to pass a scan. Change both together with owner approval" },
  { file: "web-next/src/lib/matchupPresentation.ts", needle: '" — "', why: "filters API-provided parts that contain a dash; it matches data, it is not shown" },
  { file: "web-next/src/lib/moduleTemplates.ts", needle: "PLACEHOLDER =", why: "regex recognising an empty-value dash from the API; not shown" },
  { file: "mobile/src/lib/moduleTemplates.ts", needle: "PLACEHOLDER =", why: "web twin of the regex above" },
  { file: "web-next/src/lib/simReview.ts", needle: "u2014", why: "regex normalising dash characters in parsed grades; not shown" },
  { file: "mobile/src/lib/simReview.ts", needle: "u2014", why: "web twin of the regex above" },
  { file: "mobile/src/components/ContentSections.tsx", needle: "' — '", why: "splits API-provided text on its dash separator; the dash is removed or re-rendered by the section" },
];

const PLACEHOLDER = [/(["'`])(?:—|\\u2014)\1/g, />\s*—\s*</g, /\{\s*(["'`])—\1\s*\}/g];
const EM = /—|&mdash;|\\u2014/;

const problems = [];
let files = 0;
// Also scans the app entry file (outside mobile/src) and .js/.jsx/.mjs sources, not just .ts/.tsx.
const extra = ["mobile/App.tsx", "mobile/index.ts"].filter((r) => fs.existsSync(path.join(ROOT, r))).map((rel) => ({ abs: path.join(ROOT, rel), rel }));
for (const { abs, rel } of [...sourceFiles(/\.(tsx?|jsx?|mjs)$/), ...extra]) {
  files += 1;
  codeLines(fs.readFileSync(abs, "utf8")).forEach((code, i) => {
    if (!EM.test(code)) return;
    let rest = code;
    for (const re of PLACEHOLDER) rest = rest.replace(re, " ");
    if (!EM.test(rest)) return;
    if (ALLOW.some((a) => a.file === rel && code.includes(a.needle))) return;
    problems.push(`${rel}:${i + 1}: ${code.trim().slice(0, 110)}`);
  });
}
finish("check_emdash_copy", problems, "Em-dash in user-visible copy (use a colon, period or comma):", `${files} files`);
