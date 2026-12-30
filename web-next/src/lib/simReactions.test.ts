// @vitest-environment node
import { describe, expect, it } from "vitest";

import { MUTED_BLOCK, reactionsBlock } from "./simReactionsFixtures";
import { choicesFor, currentBlock, myMatchup, reactionOutcome, reactionTags, showsControl, weekCountText } from "./simReactions";

describe("reactions words and rules", () => {
  it("finds your game by week and part of the week", () => {
    const b = reactionsBlock();
    expect(myMatchup(b, 9, "before")?.home).toBe("3");
    expect(myMatchup(b, 8, "after")?.mine?.text).toBe("Good game");
    expect(myMatchup(b, 8, "before")).toBeNull();
    expect(myMatchup(undefined, 9, "before")).toBeNull();
    expect(myMatchup(b, null, "before")).toBeNull();
  });

  it("offers only what the game accepts, in the server's order", () => {
    const b = reactionsBlock();
    expect(choicesFor(b, myMatchup(b, 9, "before")!).map((o) => o.text)).toEqual(["Good luck", "Let's go"]);
    expect(choicesFor(b, myMatchup(b, 8, "after")!).map((o) => o.text)).toEqual(["Good game", "Nice win", "Ouch", "Lucky", "Rematch?"]);
  });

  it("tags say who sent what, theirs first, and nothing when nothing was sent", () => {
    const b = reactionsBlock();
    expect(reactionTags(myMatchup(b, 8, "after")!)).toEqual(["Pike Street Owls: Nice win", "You: Good game"]);
    expect(reactionTags(myMatchup(b, 9, "before")!)).toEqual([]);
  });

  it("counts a finished week for everybody and says nothing for none", () => {
    expect(weekCountText(reactionsBlock(), 8)).toBe("3 reactions");
    expect(weekCountText(reactionsBlock(), 9)).toBe("");
    expect(weekCountText(reactionsBlock({}, [{}, { count: 0 }, { count: 1 }]), 8)).toBe("1 reaction");
    expect(weekCountText(undefined, 8)).toBe("");
  });

  it("draws no control for a muted person or a game without one", () => {
    const b = reactionsBlock();
    expect(showsControl(b, myMatchup(b, 9, "before"))).toBe(true);
    expect(showsControl(MUTED_BLOCK, null)).toBe(false);
    expect(showsControl({ ...b, muted: true }, myMatchup(b, 9, "before"))).toBe(false);
    expect(showsControl(b, null)).toBe(false);
    expect(showsControl(b, { ...myMatchup(b, 9, "before")!, can_react: false })).toBe(false);
  });

  it("maps an answer to the new block or a plain Try again line", () => {
    const block = reactionsBlock();
    expect(reactionOutcome({ ok: true, reactions: block })).toEqual({ kind: "done", block });
    expect(reactionOutcome({ ok: false, reason: "opponent_is_ai" })).toEqual({ kind: "error", message: "Only people can get a reaction." });
    expect(reactionOutcome({ ok: false, reason: "never_heard_of_it" })).toEqual({ kind: "error", message: "Could not send that. Try again." });
    expect(reactionOutcome(null)).toEqual({ kind: "error", message: "Could not send that. Try again." });
  });

  it("a fresh read always beats an older send", () => {
    const page = reactionsBlock();
    const sentBlock = reactionsBlock({}, [{ mine: { id: "lets_go", text: "Let's go" } }]);
    expect(currentBlock(page, { base: page, block: sentBlock })).toBe(sentBlock);
    expect(currentBlock(reactionsBlock(), { base: page, block: sentBlock })).not.toBe(sentBlock);
    expect(currentBlock(undefined, null)).toBeUndefined();
  });
});
