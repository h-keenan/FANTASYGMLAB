#!/usr/bin/env node
// Guard: no new ALL-CAPS user-visible copy (docs/ui-patterns.md, anti-slop guide: sentence case everywhere; caps only for
// short codes such as positions, team abbreviations and the compact stat captions that tests pin).
//
// Flags, in web-next/src and mobile/src (tests and comments excluded):
//   1. `textTransform: 'uppercase'` (app styles)
//   2. CSS `text-transform: uppercase` and the Tailwind class `uppercase` (web)
//   3. `.toUpperCase()` used to build visible text (a label/title/kicker/caption/chip/badge value or JSX text).
//      Not flagged: sentence-casing idioms (`charAt(0).toUpperCase()`), position/slot code normalisation, comparisons.
//
// The allowlist (scripts/guardrails/caps_allowlist.json) is a per-file RATCHET: { "<file>": { "max": n, "why": "..." } }.
// A file may not exceed its max, and a file below its max must lower it, so the list only shrinks. Every entry needs a reason.
// Do not edit a test to remove a caps caption: allowlist it here with that reason instead.
//
// Usage: node scripts/check_caps_copy.mjs   (exit 1 on any violation; --write-baseline rewrites counts, never raises reasons)
import fs from "node:fs";
import path from "node:path";
import { ROOT, sourceFiles, codeLines, ratchet, finish } from "./guardrails/source.mjs";

const ALLOW_PATH = path.join(ROOT, "scripts/guardrails/caps_allowlist.json");

const STYLE = [/textTransform\s*:\s*['"]uppercase['"]/, /text-transform\s*:\s*uppercase/, /(^|["'`\s])uppercase(?=["'`\s]|$)/];
const CALL = /\.toUpperCase\(\)/;
const IDIOM = /(charAt\(\s*0\s*\)|\[0\])\s*\.toUpperCase\(\)/;
const CODE_NORMALISE = /(position|slot|pos)\b[^;]*toUpperCase\(\)/i;
const DISPLAY = /\b(label|title|kicker|caption|eyebrow|subtitle|heading|chip|badge|note|text|sub|tag|headline|name|detail)\w*\s*[:=]|>\s*\{[^}]*toUpperCase\(\)|\{[^}]*toUpperCase\(\)\}\s*</i;
// Prose that merely mentions the word (docs strings, design showcase captions) is not a style.
const MENTION = /\(uppercase\)|are uppercase|, uppercase/;

export function scan() {
  const found = new Map();
  const bump = (rel) => found.set(rel, (found.get(rel) ?? 0) + 1);
  for (const { abs, rel } of sourceFiles(/\.(tsx?|css)$/)) {
    for (const code of codeLines(fs.readFileSync(abs, "utf8"))) {
      if (!code.includes("ppercase")) {
        if (!CALL.test(code)) continue;
      }
      if (STYLE.some((re) => re.test(code)) && !MENTION.test(code)) bump(rel);
      else if (CALL.test(code) && !IDIOM.test(code) && !CODE_NORMALISE.test(code) && DISPLAY.test(code)) bump(rel);
    }
  }
  return found;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const found = scan();
  const allow = JSON.parse(fs.readFileSync(ALLOW_PATH, "utf8"));
  const problems = ratchet(found, allow, "caps-copy site(s)");
  const total = [...found.values()].reduce((a, b) => a + b, 0);
  finish("check_caps_copy", problems, "All-caps copy: write it in sentence case, or (only for a short code or a test-pinned caption) add a reasoned entry to scripts/guardrails/caps_allowlist.json.", `${total} allowlisted sites in ${found.size} files, none new`);
}
