#!/usr/bin/env node
// Drift guard for the "Start your first league" guide. One content module (lib/firstLeagueGuide.ts) feeds web and app:
//   1. the web and mobile copies are byte-identical;
//   2. no em-dash, "coming soon" or claim the source check removed (15 minutes, half-PPR, a fixed 12 teams, ...) in the
//      module's code lines (comments are ignored, like check_onboarding_copy.mjs);
//   3. every https URL is on a platform help domain, and every step that gives an instruction lists at least one source;
//   4. both renderers use the shared module and the shared ExpandRow, with no copy of their own.
//
// Usage: node scripts/check_first_league_guide.mjs   (exit 1 on any violation)
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// GUIDE_CHECK_ROOT lets the test point the check at a throwaway tree.
const ROOT = process.env.GUIDE_CHECK_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WEB = "web-next/src/lib/firstLeagueGuide.ts";
const MOBILE = "mobile/src/lib/firstLeagueGuide.ts";
const RENDERERS = [
  ["web-next/src/components/FirstLeagueGuide.tsx", "@/lib/firstLeagueGuide", "@/components/ui/ExpandRow"],
  ["mobile/src/screens/FirstLeagueGuideScreen.tsx", "../lib/firstLeagueGuide", "../components/ExpandRow"],
];
const HOSTS = new Set(["support.sleeper.com", "support.espn.com", "help.yahoo.com"]);
const BANNED = [
  [/—|&mdash;|\\u2014/, "em-dash"],
  [/coming soon/i, "coming soon"],
  [/15 minutes/i, "unsupported time claim (15 minutes)"],
  [/half-PPR/i, "unsupported Sleeper scoring option (half-PPR)"],
  [/\b12 teams\b|value:\s*"12"/i, "unsupported fixed team count"],
  [/Moving a Dynasty League/i, "wrong source (dynasty migration article)"],
  [/no money/i, "unsupported cost claim"],
];

const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");
const errors = [];

function codeLines(text) {
  const out = [];
  let inBlock = false;
  text.split("\n").forEach((line, i) => {
    let code = line;
    if (inBlock) {
      const end = code.indexOf("*/");
      if (end === -1) return;
      inBlock = false;
      code = code.slice(end + 2);
    }
    code = code.replace(/\/\*.*?\*\//g, "");
    const open = code.indexOf("/*");
    if (open !== -1) {
      inBlock = true;
      code = code.slice(0, open);
    }
    code = code.replace(/(^|\s)\/\/.*$/, "$1");
    out.push([i + 1, code]);
  });
  return out;
}

if (!existsSync(path.join(ROOT, WEB)) || !existsSync(path.join(ROOT, MOBILE))) {
  errors.push("guide content module missing from web-next/src/lib or mobile/src/lib");
} else {
  const web = read(WEB);
  if (web !== read(MOBILE)) errors.push(`${WEB} and ${MOBILE} differ: edit one, then copy it over the other`);
  for (const [n, code] of codeLines(web)) {
    for (const [re, why] of BANNED) if (re.test(code)) errors.push(`${WEB}:${n}: ${why}: ${code.trim()}`);
    for (const m of code.matchAll(/https?:\/\/[^\s"'`]+/g)) {
      let u;
      try {
        u = new URL(m[0]);
      } catch {
        errors.push(`${WEB}:${n}: bad URL ${m[0]}`);
        continue;
      }
      if (u.protocol !== "https:" || !HOSTS.has(u.host)) errors.push(`${WEB}:${n}: source must be https on a platform help domain: ${m[0]}`);
    }
  }
  // Each step object must carry a `links:` entry; the four instruction steps must not be empty.
  const steps = web.split(/\n  \{\n    key: "/).slice(1);
  if (steps.length !== 5) errors.push(`expected 5 guide steps, found ${steps.length}`);
  for (const block of steps) {
    const key = block.slice(0, block.indexOf('"'));
    if (!/\n\s+links: \[/.test(block)) errors.push(`step ${key} has no links field`);
    if (key !== "connect" && /links: \[\],?\n  \},?$/.test(block.trimEnd()) && !/platforms:/.test(block)) errors.push(`step ${key} gives instructions but cites no source`);
  }
}

for (const [rel, lib, row] of RENDERERS) {
  if (!existsSync(path.join(ROOT, rel))) {
    errors.push(`${rel} missing`);
    continue;
  }
  const src = read(rel);
  if (!src.includes(lib)) errors.push(`${rel} must import the shared module ${lib}`);
  if (!src.includes(row)) errors.push(`${rel} must use the shared ExpandRow (${row})`);
  for (const [n, code] of codeLines(src)) {
    for (const [re, why] of BANNED) if (re.test(code)) errors.push(`${rel}:${n}: ${why}: ${code.trim()}`);
  }
}

if (errors.length) {
  console.error("First-league guide drift check failed:\n" + errors.join("\n"));
  process.exit(1);
}
console.log("check_first_league_guide: ok");
