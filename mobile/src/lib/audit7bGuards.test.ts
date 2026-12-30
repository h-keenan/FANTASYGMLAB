import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

// Audit 7b: shared causes. Each test pins the shared step so a screen cannot quietly stop following it.
const ROOT = join(import.meta.dirname, "..");
const read = (name: string) => readFileSync(join(ROOT, name), "utf8");

test("2: every one-shot Pro lock follows the plan version, so a purchase clears it without leaving the screen", () => {
  for (const name of [
    "components/PlayoffOddsSection.tsx",
    "screens/GamesScreen.tsx",
    "components/TrackRecordModule.tsx",
    "components/MultiTeamIdeasSection.tsx",
    "screens/WaiversScreen.tsx",
    "components/CollegeScoutingPanel.tsx",
    "components/LiveDraftRoom.tsx",
    "screens/FantasySimScreen.tsx",
    "screens/TradeOfferScreen.tsx",
    "components/LeaguesGlanceSection.tsx",
  ]) {
    const src = read(name);
    assert.match(src, /usePlanVersion\(\)/, name);
    assert.match(src, /planVersion/, name);
  }
});

test("2: the Playoff odds lock is cleared on a plan change, and Waivers skips its freshness window", () => {
  assert.match(read("components/PlayoffOddsSection.tsx"), /setLocked\(null\)/);
  assert.match(read("screens/WaiversScreen.tsx"), /\$\{reloadToken\}\|\$\{planVersion\}/);
});

test("1: every paged Show more asks the shared step what to do", () => {
  for (const name of ["components/SimGamePlayers.tsx", "components/SimDraftBoard.tsx"]) {
    const src = read(name);
    assert.match(src, /simShowMoreStep\(/, name);
    assert.doesNotMatch(src, /value: filter\.page \+ 1/, name);
  }
});

test("3: the News league recap restarts clean for another league", () => {
  const src = read("screens/NewsScreen.tsx");
  assert.match(src, /<LeagueRecapPanel\s+key=\{league\.leagueId\}/);
});
