import { describe, expect, it } from "vitest";

import { gainChip, heroPickView, maxPickGain, moreCountLabel, neverPlayedChip, pickRowView, seeAllLabel, topCountLabel, type PickLike } from "./waiverPickView";

const short = (n: string | null | undefined) => (n ? `${n[0]}. ${n.split(" ").slice(1).join(" ")}` : "Player");

function pick(extra: Partial<PickLike> = {}): PickLike {
  return {
    player_id: "p1", name: "Tyrone Johnson", team: "NYG", position: "TE", age: 24, value: 2304, value_delta: 1196, acquisition: "free_agent_now",
    evidence: { ppg: 6.2, position_rank: 3, cost: { text: "" }, usage: null },
    add_drop: { drop: { name: "Andrei Iosivas" }, drop_cost: { value: 1108 } },
    ...extra,
  };
}

describe("waiverPickView", () => {
  it("builds the hero with a green gain and a drop-versus-add split", () => {
    const v = heroPickView(pick(), short);
    expect(v.title).toBe("Add T. Johnson");
    expect(v.subtitle).toBe("NYG · TE · free agent, no bid");
    expect(v.gain).toEqual({ value: "+1,196", label: "value" });
    expect(v.split?.dropLabel).toBe("Drop A. Iosivas 1,108");
    expect(v.split?.addLabel).toBe("T. Johnson 2,304");
    expect(v.split?.dropFraction).toBeCloseTo(0.325, 2);
  });

  it("omits the gain and split when there is nothing to show", () => {
    const v = heroPickView(pick({ value_delta: -50, add_drop: { drop: null, drop_cost: null } }), short);
    expect(v.gain).toBeNull();
    expect(v.split).toBeNull();
  });

  it("never colors a flat or negative gain as a loss", () => {
    expect(gainChip(545)).toEqual({ label: "+545 value", tone: "positive" });
    expect(gainChip(-120)).toEqual({ label: "-120 value", tone: "neutral" });
    expect(gainChip(0)?.tone).toBe("neutral");
    expect(gainChip(null)).toBeNull();
  });

  it("scales row bars against the biggest gain and builds the sub line", () => {
    const items = [pick({ value_delta: 545 }), pick({ value_delta: 272 })];
    const max = maxPickGain(items);
    expect(max).toBe(545);
    expect(pickRowView(items[0], short, max).gainFill).toBe(1);
    expect(pickRowView(items[1], short, max).gainFill).toBeCloseTo(0.5, 1);
    expect(pickRowView(items[0], short, max).sub).toBe("NYG · 24 · TE3");
  });

  it("words the top-3 header and the See all row", () => {
    expect(topCountLabel(6)).toBe("top 3 of 6");
    expect(topCountLabel(3)).toBeNull();
    expect(seeAllLabel("dynasty upside", 6, 3, false)).toBe("See all 6 dynasty upside");
    expect(seeAllLabel("dynasty upside", 6, 3, true)).toBe("Show fewer");
    expect(seeAllLabel("dynasty upside", 3, 3, false)).toBeNull();
    expect(moreCountLabel(6)).toBe("3 more");
  });

  it("labels a dynasty stash with no NFL game in a neutral chip, and nobody else", () => {
    expect(neverPlayedChip({ never_played: true })).toEqual({ label: "Hasn't played an NFL game yet", tone: "neutral" });
    expect(neverPlayedChip({})).toBeNull();
    expect(neverPlayedChip({ never_played: false })).toBeNull();
  });
});
