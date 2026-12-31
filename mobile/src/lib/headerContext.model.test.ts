import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { HEADER_SPORTS, headerContextFor, identitySublineFor, leagueInSport, showSportSwitcher, simInSport, sportHasLens, sportRowFor, staticChipsFor, type HeaderContext, type HeaderSportEntry } from "./headerContext.model.ts";

const fixture: HeaderSportEntry = {
  id: "fixture",
  label: "Fixture",
  hasData: true,
  hasLens: false,
  identitySubline: () => null,
  staticChips: () => [{ key: "f", text: "Fixture chip" }],
};
const withFixture = (fn: () => void) => {
  HEADER_SPORTS.push(fixture);
  try {
    fn();
  } finally {
    HEADER_SPORTS.pop();
  }
};

test("mode comes from the route; a missing or unknown sport is football", () => {
  assert.deepEqual(headerContextFor("/dashboard/L1"), { sport: "football", mode: "league" });
  assert.deepEqual(headerContextFor("/gm-game/G1", null), { sport: "football", mode: "sim" });
  assert.equal(headerContextFor("/premium", undefined).mode, "none");
  assert.equal(headerContextFor("/dashboard/L1", "curling").sport, "football");
});

test("football: subline is the lens (and the team count when known), no chips, no switcher", () => {
  const ctx = headerContextFor("/dashboard/L1");
  assert.equal(identitySublineFor(ctx, "Dynasty"), "Dynasty");
  assert.equal(identitySublineFor(ctx, "Dynasty", 12), "Dynasty, 12 teams");
  assert.deepEqual(staticChipsFor(ctx), []);
  assert.equal(sportHasLens(ctx), true);
  assert.equal(showSportSwitcher(), false);
});

test("a sport with no registry entry has no chips, subline or lens", () => {
  const ctx = { sport: "ghost", mode: "league" } as unknown as HeaderContext;
  assert.deepEqual(staticChipsFor(ctx), []);
  assert.equal(identitySublineFor(ctx, "Dynasty"), null);
  assert.equal(sportHasLens(ctx), false);
});

test("a second sport turns the switcher on, names the sport in the subline and omits a missing lens", () => {
  withFixture(() => {
    assert.equal(showSportSwitcher(), true);
    assert.equal(identitySublineFor(headerContextFor("/dashboard/L1"), "Dynasty"), "Football, Dynasty");
    const ctx = headerContextFor("/dashboard/L1", "fixture") as unknown as HeaderContext;
    assert.equal(identitySublineFor(ctx, "Dynasty"), null);
    assert.equal(sportHasLens(ctx), false);
    assert.equal(staticChipsFor(ctx).length, 1);
  });
  assert.equal(showSportSwitcher(), false);
});

test("the sport row exists only with more than one sport, and marks the chosen one (an unknown choice is football)", () => {
  assert.equal(sportRowFor("football"), null);
  withFixture(() => {
    assert.deepEqual(sportRowFor("fixture"), [{ id: "football", label: "Football", active: false }, { id: "fixture", label: "Fixture", active: true }]);
    assert.equal(sportRowFor("curling")?.find((o) => o.active)?.id, "football");
    assert.equal(leagueInSport(null, "football"), true);
    assert.equal(leagueInSport("fixture", "football"), false);
    assert.equal(simInSport("football"), true);
    assert.equal(simInSport("fixture"), false);
  });
});

test("web and mobile copies are byte-identical", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const web = readFileSync(path.join(here, "../../../web-next/src/lib/headerContext.model.ts"), "utf8");
  const app = readFileSync(path.join(here, "headerContext.model.ts"), "utf8");
  assert.equal(app, web);
});
