#!/usr/bin/env node
// Guard for the "Apple dark" look (founder decision 2026-12-27: plain black and grey like Apple's own apps, a matching light version).
// Blocks glass (blur and backdrop-filter), glow and coloured shadows, and gradients from coming back, in web-next/src and mobile/src
// (tests and comments excluded). Small caps labels are blocked by check_caps_copy.mjs, which runs next to this one.
//
// Two places are allowed to paint these, because the founder may bring frosted glass and the animated background back later and each
// must be one switch (lib/look.ts): the files in ALLOWED_FILES. Everywhere else is a finding.
//
// Existing uses on screens not converted yet are a per-file RATCHET (scripts/guardrails/look_allowlist.json, one section per kind):
// a file may not exceed its max, a file under its max must lower it, and with LOOK_BASE set (CI) no max may be higher than it was on the
// base commit and no new entry may appear, so the baseline can only go down. Convert the screen, then lower the number.
//
// Usage: node scripts/check_look.mjs   (exit 1 on any violation; --write-baseline rewrites counts DOWNWARD only; LOOK_BASE=<sha> enables the base comparison)
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { ROOT, sourceFiles, codeLines, ratchet, finish } from "./guardrails/source.mjs";

const ALLOW_PATH = path.join(ROOT, "scripts/guardrails/look_allowlist.json");

// The one-switch places: the ambient background and the frosted edge/blur components (all inert while lib/look.ts says plain/solid),
// and the surface token files.
export const ALLOWED_FILES = new Set([
  "web-next/src/components/AppBackground.css",
  "web-next/src/components/AppBackground.tsx",
  "mobile/src/components/AppBackground.tsx",
  "mobile/src/components/GlassEdges.tsx",
  "mobile/src/components/GlassPanel.tsx",
  "mobile/src/components/HeaderBackdrop.tsx",
  "mobile/src/lib/glass.ts",
  "web-next/src/lib/look.ts",
  "mobile/src/lib/look.ts",
  // Founder decision 2026-12-27, THE DESK ONLY: frosted panels and sideways team-colour fades. All Desk blur and fade painting
  // lives in these one-per-platform files (driven by lib/look.ts deskWindow); every other Desk file stays solid and flat, and
  // scripts/check_look.test.mjs fails if any other file paints them or if a non-Desk file imports DeskSurface. No glow here.
  "web-next/src/components/desk/DeskSurface.css",
  "mobile/src/components/desk/DeskSurface.tsx",
]);

export const KINDS = {
  // Frosted glass: a literal blur or backdrop-filter. `var(--frost)`, `var(--pill-glass-blur)` and `var(--sheet-glass-blur)` are the one off-by-default token.
  glass: (line) => {
    if (/backdrop-?filter["']?\s*:\s*["']?(var\(--(frost|pill-glass-blur|sheet-glass-blur)\)|none)/i.test(line)) return false;
    return /backdrop-?filter|backdropFilter|\bBlurView\b|expo-blur|[^-\w]blur\(|backdrop-blur/i.test(line);
  },
  // Glow and coloured shadows: drop-shadow, text-shadow, a zero-offset halo, an accent/colour-mix shadow, a non-black native shadow, any "glow" identifier.
  glow: (line) => {
    if (/(box-shadow|boxShadow)\s*:\s*none/.test(line)) return false;
    if (/drop-shadow\(|text-shadow\s*:|textShadow|\bglow/i.test(line)) return true;
    if (/(box-shadow|boxShadow)\s*:[^;]*(0 0 \d|color-mix|rgba\((34|103|255, 92|240)\b)/i.test(line)) return true;
    if (/shadowColor\s*:/.test(line) && !/shadowColor\s*:\s*['"](#000|#000000|black|transparent)['"]/.test(line)) return true;
    return /shadow-\[[^\]]*(accent|cyan|rgba|color-mix|#)/.test(line);
  },
  // Gradients: CSS gradients and the app's LinearGradient.
  gradient: (line) => /(linear|radial|conic)-gradient\(|\bLinearGradient\b|expo-linear-gradient|\bbg-gradient-|gradient-to-/.test(line),
};

export function scan() {
  const found = Object.fromEntries(Object.keys(KINDS).map((k) => [k, new Map()]));
  for (const { abs, rel } of sourceFiles(/\.(tsx?|css)$/)) {
    if (ALLOWED_FILES.has(rel)) continue;
    for (const code of codeLines(fs.readFileSync(abs, "utf8"))) {
      if (!code.trim()) continue;
      for (const [kind, test] of Object.entries(KINDS)) if (test(code)) found[kind].set(rel, (found[kind].get(rel) ?? 0) + 1);
    }
  }
  return found;
}

function baseAllow(ref) {
  try {
    return JSON.parse(execFileSync("git", ["show", `${ref}:scripts/guardrails/look_allowlist.json`], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  } catch {
    return null; // the base has no baseline yet (this is the PR that adds it)
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const found = scan();
  const WHY = "Old look (glass, glow or gradient) on a screen not converted to Apple dark yet; baseline only, convert the screen and lower this";
  if (process.argv.includes("--write-baseline")) {
    const prev = fs.existsSync(ALLOW_PATH) ? JSON.parse(fs.readFileSync(ALLOW_PATH, "utf8")) : null;
    const next = {};
    for (const kind of Object.keys(KINDS)) {
      next[kind] = {};
      for (const [file, count] of [...found[kind]].sort(([a], [b]) => a.localeCompare(b))) {
        const was = prev?.[kind]?.[file]?.max;
        if (prev && (was === undefined || count > was)) {
          console.error(`refusing to raise the baseline: ${kind} ${file} ${was ?? "new"} -> ${count}`);
          process.exit(1);
        }
        next[kind][file] = { max: count, why: prev?.[kind]?.[file]?.why ?? WHY };
      }
    }
    fs.writeFileSync(ALLOW_PATH, `${JSON.stringify(next, null, 1)}\n`);
    console.log("check_look: baseline written");
    process.exit(0);
  }
  const allow = JSON.parse(fs.readFileSync(ALLOW_PATH, "utf8"));
  const problems = [];
  for (const kind of Object.keys(KINDS)) problems.push(...ratchet(found[kind], allow[kind] ?? {}, `${kind} site(s)`));
  const base = process.env.LOOK_BASE ? baseAllow(process.env.LOOK_BASE) : null;
  if (base) {
    for (const kind of Object.keys(KINDS)) {
      for (const [file, a] of Object.entries(allow[kind] ?? {})) {
        const was = base[kind]?.[file]?.max;
        if (was === undefined) problems.push(`${kind} ${file}: new allowlist entry (the baseline may only shrink)`);
        else if (a.max > was) problems.push(`${kind} ${file}: allowlist raised ${was} -> ${a.max} (the baseline may only shrink)`);
      }
    }
  }
  const total = Object.values(found).reduce((n, m) => n + [...m.values()].reduce((a, b) => a + b, 0), 0);
  finish("check_look", problems, "The look is plain black/grey with solid surfaces: no glass, glow, coloured shadow or gradient. Use the shared Surface/GlassCard tokens; the only switches are lib/look.ts, AppBackground and the --frost token.", `${total} legacy sites in screens not converted yet, none new`);
}
