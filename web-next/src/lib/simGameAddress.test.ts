import { describe, expect, it } from "vitest";

import { addressHistoryState, simGameAddressStep } from "./simGameAddress";

const base = { prevOpen: "", open: "", address: "https://x.test/gm-game", pushedByUs: false, overlayEntries: false };

describe("simGameAddressStep", () => {
  it("opening a game from the hub pushes one entry carrying the id", () => {
    expect(simGameAddressStep({ ...base, open: "g1" })).toEqual({ kind: "push", url: "/gm-game?game=g1" });
  });
  it("a game already in the address changes nothing", () => {
    expect(simGameAddressStep({ ...base, open: "g1", address: "https://x.test/gm-game?game=g1" })).toEqual({ kind: "none" });
  });
  it("a quickstart or a pop-up's history entries rewrite in place instead of pushing", () => {
    expect(simGameAddressStep({ ...base, open: "g1", address: "https://x.test/gm-game?quickstart=1" })).toEqual({ kind: "replace", url: "/gm-game?game=g1", clearsPushed: true });
    expect(simGameAddressStep({ ...base, open: "g1", overlayEntries: true })).toMatchObject({ kind: "replace" });
  });
  it("another game replaces the id in place and keeps whether we pushed", () => {
    expect(simGameAddressStep({ ...base, prevOpen: "g1", open: "g2", address: "https://x.test/gm-game?game=g1", pushedByUs: true })).toEqual({ kind: "replace", url: "/gm-game?game=g2", clearsPushed: false });
  });
  it("leaving with the page's buttons pops the entry we pushed, or clears the id of a link that arrived with it", () => {
    const at = "https://x.test/gm-game?game=g1";
    expect(simGameAddressStep({ ...base, prevOpen: "g1", address: at, pushedByUs: true })).toEqual({ kind: "back" });
    expect(simGameAddressStep({ ...base, prevOpen: "g1", address: at })).toEqual({ kind: "replace", url: "/gm-game", clearsPushed: true });
  });
  it("a browser Back that already cleared the address is left alone (no loop)", () => {
    expect(simGameAddressStep({ ...base, prevOpen: "g1", pushedByUs: true })).toEqual({ kind: "none" });
  });
  it("keeps other parameters", () => {
    expect(simGameAddressStep({ ...base, open: "g1", address: "https://x.test/gm-game?ref=a" })).toEqual({ kind: "push", url: "/gm-game?ref=a&game=g1" });
  });
});

describe("addressHistoryState", () => {
  it("drops Next's own keys, so Next applies the new address, and keeps the pop-ups' marker", () => {
    expect(addressHistoryState({ __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: [] } })).toBeNull();
    expect(addressHistoryState({ __NA: true, fgOverlay: 2 })).toEqual({ fgOverlay: 2 });
    expect(addressHistoryState(null)).toBeNull();
  });
});
