#!/usr/bin/env node
/**
 * "The page settles together" guard (docs/ui-patterns.md, "Page settles together"). The pages below used to show one module at a time, so
 * every late module pushed the ones under it (measured layout shift 0.12 to 0.6 on a phone). They now hold a skeleton of their own shape
 * until every above-the-fold source has answered (or a 2 s deadline), then show once (SettleGate / useSettleGate). This scan fails when:
 *   1. a settled page stops using the shared piece (the gate was removed or replaced by a per-page patch);
 *   2. a module that the page waits for stops reporting through `useSettleSource` (the page would then reveal before it answers and the
 *      module would land late above existing content again);
 *   3. the settle rules are re-implemented outside lib/settle.ts (`createSettleStore` must exist once, twin-identical on web and app).
 * Add a page to SETTLED (with the token it must keep) when it is given a gate; never delete an entry to silence a failure.
 * Run by `npm test` in web-next and mobile (src/lib/settledPages.test.ts); run directly: `node scripts/check_settled_pages.mjs`.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** file -> tokens that must all be present. */
export const SETTLED = {
  // Web pages: the gate wraps the page body.
  "web-next/src/app/account/page.tsx": ["<SettleGate"],
  "web-next/src/app/league-rankings/[leagueId]/page.tsx": ["<SettleGate"],
  "web-next/src/app/draft-center/[leagueId]/page.tsx": ["<SettleGate"],
  "web-next/src/app/my-team/[leagueId]/page.tsx": ["<SettleGate"],
  "web-next/src/components/SimGameContent.tsx": ["<SettleGate", "SkeletonSimHome"],
  // Web modules a gate waits for: each says when its own read has answered.
  "web-next/src/components/UsernameProfileRow.tsx": ["useSettleSource("],
  "web-next/src/components/friends/FriendsEntry.tsx": ["useSettleSource("],
  "web-next/src/components/SavedLeaguesSection.tsx": ["useSettleSource("],
  // Held places for a source still out after the deadline, so nothing under it moves when it lands.
  "web-next/src/components/RankingsGlass.tsx": ["pending"],
  "web-next/src/components/SimHub.tsx": ["SkeletonTile"],
  // App screens.
  "mobile/src/screens/MoreScreen.tsx": ["<SettleGate"],
  "mobile/src/screens/GmGameScreen.tsx": ["<SettleGate", "SkeletonSimHome"],
  "mobile/src/screens/MyTeamScreen.tsx": ["useSettleGate(", "<SettleReveal"],
  "mobile/src/screens/TeamsScreen.tsx": ["useSettleGate(", "<SettleReveal"],
  "mobile/src/screens/DraftCenterScreen.tsx": ["useSettleGate(", "<SettleReveal"],
  "mobile/src/components/UsernameProfileRow.tsx": ["useSettleSource("],
  "mobile/src/components/friends/FriendsEntry.tsx": ["useSettleSource("],
  "mobile/src/components/SimHub.tsx": ["SkeletonTile"],
};

const EXT = /\.(tsx?|jsx?)$/;
function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) {
      if (!/(node_modules|\.next|\.expo|dist|build|coverage)$/.test(name)) walk(full, out);
    } else if (EXT.test(name) && !/\.test\.(tsx?|mjs|js)$/.test(name)) out.push(full);
  }
  return out;
}

export function scan() {
  const problems = [];
  for (const [file, tokens] of Object.entries(SETTLED)) {
    const abs = path.join(root, file);
    if (!fs.existsSync(abs)) {
      problems.push(`${file}  settled page is gone: update SETTLED if it moved`);
      continue;
    }
    const text = fs.readFileSync(abs, "utf8");
    for (const token of tokens) if (!text.includes(token)) problems.push(`${file}  lost \`${token}\`: this page settles together (lib/settle.ts); a late module would push content down again`);
  }
  const definers = [];
  for (const tree of ["web-next/src", "mobile/src"]) {
    for (const abs of walk(path.join(root, tree))) {
      const rel = path.relative(root, abs).split(path.sep).join("/");
      if (/function createSettleStore\b/.test(fs.readFileSync(abs, "utf8"))) definers.push(rel);
    }
  }
  const expected = ["mobile/src/lib/settle.ts", "web-next/src/lib/settle.ts"];
  if (definers.sort().join() !== expected.join()) problems.push(`createSettleStore must live only in ${expected.join(" and ")} (found: ${definers.join(", ") || "none"}): do not re-implement the settle rules per page`);
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = scan();
  if (problems.length) {
    console.error(`Settled pages check failed (${problems.length}):\n` + problems.join("\n"));
    process.exit(1);
  }
  console.log("Settled pages check passed.");
}
