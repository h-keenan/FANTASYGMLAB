// @vitest-environment node
import assert from "node:assert/strict";
import { describe, it } from "vitest";

import {
  CARD_LOOKS,
  CARD_STYLE_LOAD_ERROR,
  CARD_STYLE_SAVE_ERROR,
  RIM_WIDTH,
  GAUNTLET_PRIZE_LINE,
  cardLook,
  cardStylesFailed,
  chosenName,
  hasAccent,
  metalStops,
  orderStyles,
  pickerStyles,
  proMark,
  saveFailureText,
  tileCaption,
  tileLabel,
  tileMark,
  tileTappable,
  washedSurface,
  type CardStylesResponse,
} from "./simCardStyles.ts";
import {
  GAUNTLET_PROFILE,
  OTHER_PROFILE,
  STYLES_FAILED,
  STYLES_GAUNTLET_CHAMPION,
  STYLES_LOCKED_REFUSAL,
  STYLES_NOTHING_EARNED,
  STYLES_PLAN_UNKNOWN,
  STYLES_PRO_ACTIVE,
  STYLES_PRO_LAPSED,
  STYLES_SOME_EARNED,
  STYLES_UNAVAILABLE,
} from "./simCardStylesFixtures.ts";
import { leaguesUnavailable } from "./simLeagues.ts";

const EM_DASH = String.fromCharCode(0x2014);
const ALL = [STYLES_NOTHING_EARNED, STYLES_SOME_EARNED, STYLES_PRO_ACTIVE, STYLES_PRO_LAPSED, STYLES_GAUNTLET_CHAMPION, STYLES_PLAN_UNKNOWN];

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const open = (res: CardStylesResponse) => (res.styles ?? []).filter((s) => s.state !== "locked").map((s) => s.id);

describe("the looks", () => {
  it("has one look per style the server knows and an unknown id wears the starter look", () => {
    assert.deepEqual(Object.keys(CARD_LOOKS).sort(), ["bronze", "daily_champion", "diamond", "gauntlet_champion", "gold_edge", "gold_foil", "platinum", "starter", "steel"]);
    assert.equal(cardLook("nope").id, "starter");
    assert.equal(cardLook(null).id, "starter");
    assert.equal(cardLook("steel").id, "steel");
  });

  it("marks the two title styles by a double rim, a shape and not only a colour", () => {
    assert.deepEqual(Object.values(CARD_LOOKS).filter((l) => l.rim === "double").map((l) => l.id).sort(), ["daily_champion", "gauntlet_champion"]);
  });

  it("keeps text at 4.5 to 1 or better on the washed card face in light and dark, from the real colours", () => {
    const themes = [{ name: "dark", surface: "#1f2226", text: "#f7f8fa", muted: "#e5e7eb" }, { name: "light", surface: "#f8fbfd", text: "#101820", muted: "#34424d" }];
    for (const look of Object.values(CARD_LOOKS)) {
      for (const t of themes) {
        const face = washedSurface(look, t.surface);
        assert.ok(contrast(t.text, face) >= 4.5, `${look.id} ${t.name} primary ${contrast(t.text, face).toFixed(2)}`);
        assert.ok(contrast(t.muted, face) >= 4.5, `${look.id} ${t.name} muted ${contrast(t.muted, face).toFixed(2)}`);
      }
    }
  });

  it("draws a metal rim: light, dark, light, 3 points wide, and the foil clearly apart from the gold edge", () => {
    assert.equal(RIM_WIDTH, 3);
    for (const look of Object.values(CARD_LOOKS)) {
      const [a, b, c] = metalStops(look);
      assert.ok(luminance(a) > luminance(b) && a === c, look.id);
    }
    assert.notEqual(CARD_LOOKS.gold_foil.base, CARD_LOOKS.gold_edge.base);
    assert.equal(CARD_LOOKS.gold_foil.sheen, "strong");
    assert.equal(CARD_LOOKS.gold_edge.sheen, "none");
    assert.ok(contrast(metalStops(CARD_LOOKS.gold_foil)[0], metalStops(CARD_LOOKS.gold_edge)[0]) >= 1 && luminance(metalStops(CARD_LOOKS.gold_foil)[1]) !== luminance(metalStops(CARD_LOOKS.gold_edge)[1]));
  });

  it("orders the tiles: in use first, open best first, locked easiest first, and the same answer always gives the same order", () => {
    const ids = (r: CardStylesResponse) => orderStyles(r.styles ?? []).map((s) => s.id);
    assert.deepEqual(ids(STYLES_SOME_EARNED), ["steel", "bronze", "starter", "gold_foil", "daily_champion", "gold_edge", "platinum", "diamond", "gauntlet_champion"]);
    assert.deepEqual(ids(STYLES_GAUNTLET_CHAMPION).slice(0, 3), ["gauntlet_champion", "gold_edge", "steel"]);
    assert.deepEqual(ids(STYLES_SOME_EARNED), ids({ ...STYLES_SOME_EARNED }));
    assert.equal(proMark(STYLES_SOME_EARNED.styles!.find((s) => s.id === "gold_foil")!), "PRO");
    assert.equal(proMark(STYLES_SOME_EARNED.styles!.find((s) => s.id === "bronze")!), "");
  });

  it("shows an accent only for a real style that is not the plain starter", () => {
    assert.equal(hasAccent({ id: "steel", name: "Steel" }), true);
    assert.equal(hasAccent({ id: "starter", name: "Plain" }), false);
    assert.equal(hasAccent({ id: "mystery", name: "?" }), false);
    assert.equal(hasAccent(null), false);
    assert.equal(hasAccent(undefined), false);
  });
});

describe("the picker words", () => {
  it("says how to earn a locked style and how an open one was earned", () => {
    const rows = Object.fromEntries((STYLES_SOME_EARNED.styles ?? []).map((s) => [s.id, s]));
    assert.equal(tileCaption(rows.platinum), "Reach Platinum rank");
    assert.equal(tileCaption(rows.gold_foil), "Pro only");
    assert.equal(tileCaption(rows.gauntlet_champion), "Win The Gauntlet");
    assert.equal(tileCaption(rows.bronze), "Bronze rank");
    assert.equal(tileCaption(rows.steel), "Silver rank");
  });

  it("marks the chosen tile and a locked tile in words, and nothing on an open one", () => {
    const rows = Object.fromEntries((STYLES_SOME_EARNED.styles ?? []).map((s) => [s.id, s]));
    assert.equal(tileMark(rows.steel), "In use");
    assert.equal(tileMark(rows.platinum), "Locked");
    assert.equal(tileMark(rows.bronze), "");
    assert.equal(tileLabel(rows.steel), "Steel card style. In use. Silver rank");
    assert.equal(tileLabel(rows.platinum), "Platinum card style. Locked. Reach Platinum rank");
    assert.equal(tileLabel(rows.bronze), "Bronze card style. Bronze rank");
  });

  it("lets only an open, not chosen, tile be tapped", () => {
    const rows = Object.fromEntries((STYLES_SOME_EARNED.styles ?? []).map((s) => [s.id, s]));
    assert.equal(tileTappable(rows.bronze), true);
    assert.equal(tileTappable(rows.steel), false);
    assert.equal(tileTappable(rows.platinum), false);
  });

  it("reads the failures apart: unavailable hides, failed says so, a refused choice shows the plain reason from the server", () => {
    assert.equal(pickerStyles(STYLES_FAILED), null);
    assert.equal(cardStylesFailed(STYLES_FAILED), true);
    assert.equal(cardStylesFailed(STYLES_UNAVAILABLE), false);
    assert.equal(leaguesUnavailable(STYLES_UNAVAILABLE), true);
    assert.equal(leaguesUnavailable(STYLES_FAILED), false);
    assert.equal(cardStylesFailed(STYLES_SOME_EARNED), false);
    assert.equal(cardStylesFailed(null), false);
    assert.equal(saveFailureText(STYLES_LOCKED_REFUSAL), "Platinum is locked. Reach Platinum rank.");
    assert.equal(saveFailureText({ ok: false }), CARD_STYLE_SAVE_ERROR);
    assert.equal(STYLES_FAILED.message, CARD_STYLE_LOAD_ERROR);
  });
});

describe("the fixtures match the server rules", () => {
  it("opens only the plain card when nothing is earned, with no saved choice", () => {
    assert.deepEqual(open(STYLES_NOTHING_EARNED), ["starter"]);
    assert.equal(STYLES_NOTHING_EARNED.saved, null);
    assert.equal(chosenName(STYLES_NOTHING_EARNED), "Plain");
  });

  it("opens the tiers up to Silver for some earned and wears the best earned", () => {
    assert.deepEqual(open(STYLES_SOME_EARNED), ["starter", "bronze", "steel"]);
    assert.equal(chosenName(STYLES_SOME_EARNED), "Steel");
  });

  it("opens Gold foil with Pro, and when Pro ends the card falls back to Steel while the choice is kept", () => {
    assert.ok(open(STYLES_PRO_ACTIVE).includes("gold_foil"));
    assert.equal(chosenName(STYLES_PRO_ACTIVE), "Gold foil");
    assert.ok(!open(STYLES_PRO_LAPSED).includes("gold_foil"));
    assert.equal(chosenName(STYLES_PRO_LAPSED), "Steel");
    assert.equal(STYLES_PRO_LAPSED.saved, "gold_foil");
    assert.equal(STYLES_PLAN_UNKNOWN.plan_checked, false);
  });

  it("opens the Gauntlet style only with a Gauntlet title, on the profile as a badge and a card", () => {
    assert.ok(open(STYLES_GAUNTLET_CHAMPION).includes("gauntlet_champion"));
    assert.ok(!open(STYLES_SOME_EARNED).includes("gauntlet_champion"));
    assert.equal(GAUNTLET_PROFILE.badges[0].kind, "gauntlet_champion");
    assert.equal(GAUNTLET_PROFILE.card?.id, "gauntlet_champion");
    assert.equal(OTHER_PROFILE.is_you, false);
    assert.equal(OTHER_PROFILE.card?.id, "steel");
  });

  it("marks exactly one tile as chosen and says it is looks only", () => {
    for (const res of ALL) {
      assert.equal((res.styles ?? []).filter((s) => s.state === "chosen").length, 1);
      assert.equal(res.label, "Looks only");
      assert.equal(res.looks_only, true);
    }
  });

  it("never says anything about price, buying or packs, uses no emoji and no em-dash", () => {
    const text = JSON.stringify([ALL, OTHER_PROFILE, GAUNTLET_PROFILE, GAUNTLET_PRIZE_LINE]);
    assert.ok(!text.includes(EM_DASH));
    assert.ok(!/\b(buy|price|pack|purchase|store|\$)/i.test(text.replace("cannot be bought", "")));
    assert.ok(!/[\u{1F300}-\u{1FAFF}☀-➿]/u.test(text));
    assert.equal(GAUNTLET_PRIZE_LINE, "Champion wins a rare badge and a card style that cannot be bought.");
  });
});
