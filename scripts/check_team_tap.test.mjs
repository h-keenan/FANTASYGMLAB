import assert from "node:assert/strict";
import test from "node:test";

import { mobileTeamNameErrors } from "./check_team_tap.mjs";

const F = "mobile/src/components/TradeHeroCard.tsx";

test("a hero titled with a partner team name and no teamLink fails", () => {
  const src = `<HeroCard kicker="x" title={idea.partner_team_name} testID="t">`;
  assert.equal(mobileTeamNameErrors(F, src).length, 1);
});

test("the same hero with teamLink passes", () => {
  const src = `<HeroCard kicker="x" title={idea.partner_team_name} teamLink={{ leagueId, leagueName, rosterId: idea.partner_roster_id }}>`;
  assert.deepEqual(mobileTeamNameErrors(F, src), []);
});

test("a team name stat value needs its roster id", () => {
  assert.equal(mobileTeamNameErrors(F, `{ label: 'Held by', value: pick.owner_team_name },`).length, 1);
  assert.deepEqual(mobileTeamNameErrors(F, `{ label: 'Held by', value: pick.owner_team_name, rosterId: pick.owner_roster_id },`), []);
});

test("the rules are mobile only", () => {
  assert.deepEqual(mobileTeamNameErrors("web-next/src/components/TradeHeroCard.tsx", `<HeroCard title={idea.partner_team_name}>`), []);
});
