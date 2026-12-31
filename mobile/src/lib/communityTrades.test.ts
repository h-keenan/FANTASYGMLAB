import assert from "node:assert/strict";
import { test } from "node:test";

import * as c from "./communityTrades.ts";

const trade = { id: "t1", reactions: { a: 2 } as Record<string, number>, my_reactions: [] as string[] };

test("adds then removes a reaction, and toggling twice restores the original", () => {
    const added = c.toggleReaction(trade, "a");
    assert.equal(added.reactions.a, 3);
    assert.deepEqual(added.my_reactions, ["a"]);
    assert.deepEqual(c.toggleReaction(added, "a"), trade);
});
test("drops an emoji whose count reaches zero", () => {
    const mine = { id: "t", reactions: { b: 1 }, my_reactions: ["b"] };
    const out = c.toggleReaction(mine, "b");
    assert.deepEqual(out.reactions, {});
    assert.deepEqual(out.my_reactions, []);
});
test("does not mutate its input and only touches the targeted trade", () => {
    const other = { id: "t2", reactions: {} as Record<string, number>, my_reactions: [] as string[] };
    const list = c.toggleReactionInList([trade, other], "t1", "a");
    assert.equal(trade.reactions.a, 2);
    assert.equal(list[1], other);
    assert.equal(list[0].reactions.a, 3);
});
test("picks the server action from current state", () => {
    assert.equal(c.reactionAction(trade, "a"), "add");
    assert.equal(c.reactionAction({ ...trade, my_reactions: ["a"] }, "a"), "remove");
});
test("treats a missing or not-ok response as failed", () => {
    assert.equal(c.reactionFailed(null), true);
    assert.equal(c.reactionFailed({ ok: false }), true);
    assert.equal(c.reactionFailed({ ok: true }), false);
});
test("a report counts as taken only when the server says ok", () => {
    assert.equal(c.reportFailed(null), true);
    assert.equal(c.reportFailed({}), true);
    assert.equal(c.reportFailed({ ok: false }), true);
    assert.equal(c.reportFailed({ ok: true }), false);
});
test("formats the verdict detail like Trade History", () => {
    assert.equal(
      c.communityVerdictDetail({ production: { avg_net_per_week: 3.24 }, value: { net_delta_pct: -12.4 } }),
      "+3.2 PPR pts/wk edge since the trade · -12% value trend edge",
    );
    assert.equal(c.communityVerdictDetail({ production: null, value: null }), "");
});
test("keeps copy free of em-dashes", () => {
    for (const v of Object.values(c)) if (typeof v === "string") assert.equal(v.includes("\u2014"), false);
});

test("shows reaction buttons only when the server says reactions are available", () => {
    assert.deepEqual(c.sharedReactionEmoji(null), []);
    assert.deepEqual(c.sharedReactionEmoji({ reaction_emoji: ["a"] }), []);
    assert.deepEqual(c.sharedReactionEmoji({ reactions_available: false, reaction_emoji: ["a"] }), []);
    assert.deepEqual(c.sharedReactionEmoji({ reactions_available: true, reaction_emoji: ["a", "", "b"] }), ["a", "b"]);
    assert.deepEqual(c.sharedReactionEmoji({ reactions_available: true }), []);
});

function harness(initial = [{ id: "t1", reactions: { a: 2 } as Record<string, number>, my_reactions: [] as string[] }]) {
    const state = { list: initial };
    const update = (change: (list: typeof initial) => typeof initial) => {
        state.list = change(state.list);
    };
    return { state, update, inFlight: new Set<string>() };
}

test("a reaction shows at once and stays when the server saves it", async () => {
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
    assert.equal(outcome, "saved");
    assert.deepEqual(seen, ["add", "3"]);
    assert.deepEqual(h.state.list[0].my_reactions, ["a"]);
    assert.equal(h.inFlight.size, 0);
});

test("a reaction that does not save is undone, whether the server said no or the request threw", async () => {
    for (const send of [async () => ({ ok: false }), async () => null, async () => { throw new Error("down"); }]) {
        const h = harness();
        const before = JSON.stringify(h.state.list);
        const outcome = await c.reactOptimistically({ list: h.state.list, id: "t1", emoji: "a", inFlight: h.inFlight, update: h.update, send });
        assert.equal(outcome, "undone");
        assert.equal(JSON.stringify(h.state.list), before);
        assert.equal(h.inFlight.size, 0);
    }
});

test("a second tap on the same emoji while one is in flight is ignored, other emoji are not", async () => {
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
    assert.equal(repeat, "ignored");
    const other = await c.reactOptimistically({ list: h.state.list, id: "t1", emoji: "b", inFlight: h.inFlight, update: h.update, send: async () => { sent += 1; return { ok: true }; } });
    assert.equal(other, "saved");
    release({ ok: true });
    assert.equal(await first, "saved");
    assert.equal(sent, 2);
});

test("an unknown trade is ignored and nothing is sent", async () => {
    const h = harness();
    let sent = false;
    const outcome = await c.reactOptimistically({ list: h.state.list, id: "nope", emoji: "a", inFlight: h.inFlight, update: h.update, send: async () => { sent = true; return { ok: true }; } });
    assert.equal(outcome, "ignored");
    assert.equal(sent, false);
});

test("removes a reaction the viewer already had", async () => {
    const h = harness([{ id: "t1", reactions: { a: 1 }, my_reactions: ["a"] }]);
    let action = "";
    await c.reactOptimistically({ list: h.state.list, id: "t1", emoji: "a", inFlight: h.inFlight, update: h.update, send: async (a) => { action = a; return { ok: true }; } });
    assert.equal(action, "remove");
    assert.deepEqual(h.state.list[0].reactions, {});
});
