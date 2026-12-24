import { describe, expect, it } from "vitest";

import * as c from "./communityTrades";

const trade = { id: "t1", reactions: { a: 2 } as Record<string, number>, my_reactions: [] as string[] };

describe("communityTrades", () => {
  it("adds then removes a reaction, and toggling twice restores the original", () => {
    const added = c.toggleReaction(trade, "a");
    expect(added.reactions.a).toBe(3);
    expect(added.my_reactions).toEqual(["a"]);
    expect(c.toggleReaction(added, "a")).toEqual(trade);
  });
  it("drops an emoji whose count reaches zero", () => {
    const mine = { id: "t", reactions: { b: 1 }, my_reactions: ["b"] };
    const out = c.toggleReaction(mine, "b");
    expect(out.reactions).toEqual({});
    expect(out.my_reactions).toEqual([]);
  });
  it("does not mutate its input and only touches the targeted trade", () => {
    const other = { id: "t2", reactions: {} as Record<string, number>, my_reactions: [] as string[] };
    const list = c.toggleReactionInList([trade, other], "t1", "a");
    expect(trade.reactions.a).toBe(2);
    expect(list[1]).toBe(other);
    expect(list[0].reactions.a).toBe(3);
  });
  it("picks the server action from current state", () => {
    expect(c.reactionAction(trade, "a")).toBe("add");
    expect(c.reactionAction({ ...trade, my_reactions: ["a"] }, "a")).toBe("remove");
  });
  it("treats a missing or not-ok response as failed", () => {
    expect(c.reactionFailed(null)).toBe(true);
    expect(c.reactionFailed({ ok: false })).toBe(true);
    expect(c.reactionFailed({ ok: true })).toBe(false);
  });
  it("formats the verdict detail like Trade History", () => {
    expect(c.communityVerdictDetail({ production: { avg_net_per_week: 3.24 }, value: { net_delta_pct: -12.4 } })).toBe(
      "+3.2 PPR pts/wk edge since the trade · -12% value trend edge",
    );
    expect(c.communityVerdictDetail({ production: null, value: null })).toBe("");
  });
  it("keeps copy free of em-dashes", () => {
    for (const v of Object.values(c)) if (typeof v === "string") expect(v.includes("—")).toBe(false);
  });
});
