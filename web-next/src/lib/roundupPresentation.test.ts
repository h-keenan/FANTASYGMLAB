import { describe, expect, it } from "vitest";

import type { RoundupSwap } from "./api";
import {
  BENCH_CARD_COPY,
  beatMarginLabel,
  beatStarterNote,
  benchCardItems,
  calloutDetail,
  calloutNumbers,
  formatPoints,
  predictabilityColorVar,
  regretBarPercent,
  roundupReasonMessage,
  roundupWeeks,
  swapLine,
} from "./roundupPresentation";

const swap = {
  slot: "RB",
  started: { player_id: "1", name: "Alpha", position: "RB", team: "X", points: 3 },
  benched: { player_id: "2", name: "Beta", position: "RB", team: "Y", points: 21.04 },
} as RoundupSwap;

describe("roundup presentation", () => {
  it("formats points and swap lines", () => {
    expect(formatPoints(3)).toBe("3.0");
    expect(formatPoints(null)).toBe("0.0");
    expect(swapLine(swap)).toBe("Alpha (3.0) over Beta (21.0)");
  });

  it("gives each predictability tag its own semantic color", () => {
    const colors = (["foreseeable", "coin_flip", "unforeseeable"] as const).map(predictabilityColorVar);
    expect(new Set(colors).size).toBe(3);
  });

  it("degrades every reason to specific copy, with a generic fallback", () => {
    expect(roundupReasonMessage("no_completed_week").title).toBe("No roundup yet");
    expect(roundupReasonMessage("unsupported_platform").subtitle).toContain("ESPN");
    expect(roundupReasonMessage("mystery").title).toBe("Roundup is not ready");
  });

  it("builds week lists and regret bars", () => {
    expect(roundupWeeks(3)).toEqual([1, 2, 3]);
    expect(roundupWeeks(0)).toEqual([]);
    expect(regretBarPercent(10, 20)).toBe(50);
    expect(regretBarPercent(0, 20)).toBe(0);
    expect(regretBarPercent(0.1, 100)).toBe(4);
  });

  it("never uses a red verdict color for a tag", () => {
    for (const tag of ["foreseeable", "coin_flip", "unforeseeable"] as const) expect(predictabilityColorVar(tag)).not.toContain("danger");
  });

  it("hides a bench card when the server sent nothing and caps at three", () => {
    expect(benchCardItems(undefined)).toEqual([]);
    expect(benchCardItems(null)).toEqual([]);
    expect(benchCardItems([])).toEqual([]);
    expect(benchCardItems([1, 2, 3, 4, 5])).toEqual([1, 2, 3]);
  });

  it("writes the beat-a-starter lines and the callout sentence in plain words", () => {
    const item = { name: "D. Kessler", points: 17.3, margin: 8.24, beat: { name: "T. Brandt", points: 9.1, slot_label: "Flex" } };
    expect(beatStarterNote(item)).toBe("Started T. Brandt at Flex, scored 9.1");
    expect(beatMarginLabel(item)).toBe("+8.2 over starter");
    const base = { week: 9, lost_by: 3.2, left_on_bench: 13.2, your_score: 118.4, opponent_score: 121.6 };
    expect(calloutNumbers({ ...base, flip_players: [] })).toEqual({ lostBy: "3.2", left: "13.2" });
    expect(calloutDetail({ ...base, flip_players: [{ name: "J. Marlowe" }, { name: "D. Kessler" }] })).toBe(
      "Starting J. Marlowe and D. Kessler instead of two of your starters would have flipped Week 9 into a win. Final: 118.4 to 121.6.",
    );
    expect(calloutDetail({ ...base, flip_players: [{ name: "J. Marlowe" }] })).toContain("instead of one of your starters");
    expect(calloutDetail({ ...base, flip_players: [] })).toBe("Your best possible lineup would have flipped Week 9 into a win. Final: 118.4 to 121.6.");
  });

  it("keeps copy free of em dashes and all caps", () => {
    const text = JSON.stringify(BENCH_CARD_COPY);
    expect(text).not.toContain("\u2014");
    expect(text).not.toMatch(/\b[A-Z]{4,}\b/);
  });
});
