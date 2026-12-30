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
