import { describe, expect, it, vi } from "vitest";

import { accountEpoch, registerAccountCacheReset, resetAccountCaches, subscribeAccountEpoch } from "./accountCaches";
import { homeOffers, publishHomeOffers } from "./simSignals";
import { saveSimSetupDraft, takeSimSetupDraft } from "./simSetupDraft";
import { simNoticeStore } from "./simMoments";

describe("account caches", () => {
  it("every reset runs, a throwing one does not stop the rest, and the epoch moves and is announced", () => {
    const ran = vi.fn();
    const heard = vi.fn();
    const off = [registerAccountCacheReset(() => { throw new Error("x"); }), registerAccountCacheReset(ran), subscribeAccountEpoch(heard)];
    const before = accountEpoch();
    resetAccountCaches();
    expect(ran).toHaveBeenCalledTimes(1);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(accountEpoch()).toBe(before + 1);
    off.forEach((f) => f());
  });

  it("the Sim signals, a held setup and the banner queue are emptied for the next account", () => {
    publishHomeOffers({ L1: 1 });
    saveSimSetupDraft({ a: 1 });
    simNoticeStore.push({ title: "Claim won", line: "x" } as never);
    resetAccountCaches();
    expect(homeOffers()).toEqual({});
    expect(takeSimSetupDraft()).toBeNull();
    expect(simNoticeStore.get()).toEqual([]);
  });
});
