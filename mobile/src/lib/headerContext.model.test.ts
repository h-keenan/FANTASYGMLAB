import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { HEADER_SPORTS, headerContextFor, identitySublineFor, showSportSwitcher, sportHasLens, staticChipsFor, type HeaderContext, type HeaderSportEntry } from "./headerContext.model.ts";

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

test("football: subline stays 'Dynasty lens', no chips, no switcher", () => {
  const ctx = headerContextFor("/dashboard/L1");
  assert.equal(identitySublineFor(ctx, "Dynasty"), "Dynasty lens");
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
    assert.equal(identitySublineFor(headerContextFor("/dashboard/L1"), "Dynasty"), "Football · Dynasty lens");
    const ctx = headerContextFor("/dashboard/L1", "fixture") as unknown as HeaderContext;
    assert.equal(identitySublineFor(ctx, "Dynasty"), null);
    assert.equal(sportHasLens(ctx), false);
    assert.equal(staticChipsFor(ctx).length, 1);
  });
  assert.equal(showSportSwitcher(), false);
});

test("web and mobile copies are byte-identical", () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const web = readFileSync(path.join(here, "../../../web-next/src/lib/headerContext.model.ts"), "utf8");
  const app = readFileSync(path.join(here, "headerContext.model.ts"), "utf8");
  assert.equal(app, web);
});
