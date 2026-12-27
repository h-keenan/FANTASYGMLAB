import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  DESK_SECTIONS,
  defaultDeskLayout,
  editableSections,
  moveActions,
  moveSection,
  moveSectionTo,
  needsUpload,
  newerLayout,
  normalizeDeskLayout,
  resetLayout,
  toggleSection,
  visibleSections,
} from "./deskSections";

const ids = (l: { sections: Array<{ id: string }> }) => l.sections.map((s) => s.id);
const none = { matchups: false, actions: false, playersToday: false, tradeIdeas: false, waivers: false, news: false };

describe("desk sections", () => {
  it("matches the server allow-list (ids, order, defaults)", () => {
    const py = readFileSync(path.join(__dirname, "../../../modules/desk_layout.py"), "utf8");
    const rows = [...py.matchAll(/\("([a-z_]+)", (True|False)\),/g)].map((m) => [m[1], m[2] === "True"]);
    expect(rows).toEqual(DESK_SECTIONS.map((s) => [s.id, s.defaultOn]));
  });

  it("junk, unknown ids and duplicates give a valid layout; empty gives the default", () => {
    expect(normalizeDeskLayout(null)).toEqual(defaultDeskLayout());
    const out = normalizeDeskLayout({ sections: [{ id: "news", on: true }, { id: "nope" }, { id: "news", on: false }, 4] });
    expect(ids(out)).not.toContain("nope");
    expect(ids(out).filter((i) => i === "news")).toHaveLength(1);
    expect(ids(out)).toHaveLength(DESK_SECTIONS.length);
  });

  it("a section added later joins after its default predecessor", () => {
    const saved = { sections: ids(defaultDeskLayout()).filter((i) => i !== "news").map((id) => ({ id, on: true })) };
    const out = normalizeDeskLayout(saved);
    expect(ids(out).indexOf("news")).toBe(ids(out).indexOf("player_value_changes") + 1);
  });

  it("a section with no real source is not listed in Edit and never renders", () => {
    expect(editableSections(defaultDeskLayout()).map((s) => s.id)).not.toContain("player_value_changes");
    const on = toggleSection(defaultDeskLayout(), "player_value_changes", true, 1);
    expect(visibleSections(on, { ...none, matchups: true }).map((s) => s.id)).not.toContain("player_value_changes");
  });

  it("hides list sections with no data, keeps rows, honours order and off", () => {
    const layout = moveSection(toggleSection(defaultDeskLayout(), "trade_ideas", false, 1), "waiver_targets", -3, 2);
    const shown = visibleSections(layout, { ...none, matchups: true, tradeIdeas: true, waivers: true }).map((s) => s.id);
    expect(shown).toEqual(["league_scores", "waiver_targets", "practice_season", "assistant", "connect_league", "exposure"]);
  });

  it("move up / down and drag agree, and the ends have one action", () => {
    const l = defaultDeskLayout();
    expect(moveActions(l, "league_scores").map((a) => a.key)).toEqual(["down"]);
    expect(moveActions(l, "exposure").map((a) => a.key)).toEqual(["up"]);
    expect(moveActions(l, "news")[0].label).toBe("Move News up");
    const a = moveSection(l, "news", -1, 5);
    const b = moveSectionTo(l, "news", "waiver_targets", 5);
    expect(ids(a)).toEqual(ids(b));
    expect(a.updated_at).toBe(5);
  });

  it("reset wins over an older save; the newest write wins between devices", () => {
    const old = toggleSection(defaultDeskLayout(), "news", true, 10);
    const reset = resetLayout(20);
    expect(newerLayout(old, reset)).toEqual(reset);
    expect(newerLayout(reset, old)).toEqual(reset);
    expect(newerLayout(null, null)).toEqual(defaultDeskLayout());
    expect(needsUpload(reset, old)).toBe(true);
    expect(needsUpload(old, reset)).toBe(false);
    expect(needsUpload(defaultDeskLayout(), null)).toBe(false);
  });
});
