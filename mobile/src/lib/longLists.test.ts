import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Long data-driven runs of rows inside a scrolling page are mounted in steps (components/ProgressiveRows.tsx, the repo's pattern for rows in
// a card), never all in one turn. Short bounded lists (career seasons, schedule weeks, a handful of cards) stay plain maps on purpose.
const LONG: Record<string, RegExp> = {
  "src/components/NewsFeed.tsx": /<ProgressiveRows items=\{section\.stories\}/, // up to 30 stories a feed
  "src/screens/GamesScreen.tsx": /<ProgressiveRows items=\{data\.roster\}/, // the whole roster, 25 to 50 players
  "src/components/SimGameReserves.tsx": /<ProgressiveRows\s+items=\{roster\}/, // make-room list: the whole sim roster
  "src/components/SimGameTeam.tsx": /<ProgressiveRows\s+items=\{roster\}/, // claim sheet drop list: the whole sim roster
};
test("long row lists render through ProgressiveRows and keep every row", () => {
  for (const [file, pattern] of Object.entries(LONG)) {
    const src = readFileSync(file, "utf8");
    assert.match(src, pattern, file);
    assert.match(src, /import ProgressiveRows from/, file);
  }
  const rows = readFileSync("src/components/ProgressiveRows.tsx", "utf8");
  assert.match(rows, /\{items\.slice\(0, shown\)\.map\(renderItem\)\}/, "every row is mounted eventually: nothing is capped");
});
