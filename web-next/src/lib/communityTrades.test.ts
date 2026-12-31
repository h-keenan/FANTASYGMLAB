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

describe("shared trade reactions", () => {
  it("shows reaction buttons only when the server says reactions are available", () => {
      expect(c.sharedReactionEmoji(null)).toEqual([]);
      expect(c.sharedReactionEmoji({ reaction_emoji: ["a"] })).toEqual([]);
      expect(c.sharedReactionEmoji({ reactions_available: false, reaction_emoji: ["a"] })).toEqual([]);
      expect(c.sharedReactionEmoji({ reactions_available: true, reaction_emoji: ["a", "", "b"] })).toEqual(["a", "b"]);
      expect(c.sharedReactionEmoji({ reactions_available: true })).toEqual([]);
  });

  function harness(initial = [{ id: "t1", reactions: { a: 2 } as Record<string, number>, my_reactions: [] as string[] }]) {
      const state = { list: initial };
      const update = (change: (list: typeof initial) => typeof initial) => {
          state.list = change(state.list);
      };
      return { state, update, inFlight: new Set<string>() };
  }

  it("a reaction shows at once and stays when the server saves it", async () => {
      const h = harness();
      const seen: string[] = [];
      const outcome = await c.reactOptimistically({
          list: h.state.list,
          id: "t1",
          emoji: "a",
          inFlight: h.inFlight,
          update: h.update,
          send: async (action) => {
              seen.push(action, String(h.state.list[0].reactions.a));
              return { ok: true };
          },
      });
      expect(outcome).toBe("saved");
      expect(seen).toEqual(["add", "3"]);
      expect(h.state.list[0].my_reactions).toEqual(["a"]);
      expect(h.inFlight.size).toBe(0);
  });

  it("a reaction that does not save is undone, whether the server said no or the request threw", async () => {
      for (const send of [async () => ({ ok: false }), async () => null, async () => { throw new Error("down"); }]) {
          const h = harness();
          const before = JSON.stringify(h.state.list);
          const outcome = await c.reactOptimistically({ list: h.state.list, id: "t1", emoji: "a", inFlight: h.inFlight, update: h.update, send });
          expect(outcome).toBe("undone");
          expect(JSON.stringify(h.state.list)).toBe(before);
          expect(h.inFlight.size).toBe(0);
      }
  });

  it("a second tap on the same emoji while one is in flight is ignored, other emoji are not", async () => {
      const h = harness();
      let release: (value: { ok: boolean }) => void = () => {};
      let sent = 0;
      const first = c.reactOptimistically({
          list: h.state.list,
          id: "t1",
          emoji: "a",
          inFlight: h.inFlight,
          update: h.update,
          send: () => {
              sent += 1;
              return new Promise((resolve) => { release = resolve; });
          },
      });
      const repeat = await c.reactOptimistically({ list: h.state.list, id: "t1", emoji: "a", inFlight: h.inFlight, update: h.update, send: async () => { sent += 1; return { ok: true }; } });
      expect(repeat).toBe("ignored");
      const other = await c.reactOptimistically({ list: h.state.list, id: "t1", emoji: "b", inFlight: h.inFlight, update: h.update, send: async () => { sent += 1; return { ok: true }; } });
      expect(other).toBe("saved");
      release({ ok: true });
      expect(await first).toBe("saved");
      expect(sent).toBe(2);
  });

  it("an unknown trade is ignored and nothing is sent", async () => {
      const h = harness();
      let sent = false;
      const outcome = await c.reactOptimistically({ list: h.state.list, id: "nope", emoji: "a", inFlight: h.inFlight, update: h.update, send: async () => { sent = true; return { ok: true }; } });
      expect(outcome).toBe("ignored");
      expect(sent).toBe(false);
  });

  it("removes a reaction the viewer already had", async () => {
      const h = harness([{ id: "t1", reactions: { a: 1 }, my_reactions: ["a"] }]);
      let action = "";
      await c.reactOptimistically({ list: h.state.list, id: "t1", emoji: "a", inFlight: h.inFlight, update: h.update, send: async (a) => { action = a; return { ok: true }; } });
      expect(action).toBe("remove");
      expect(h.state.list[0].reactions).toEqual({});
  });
});
