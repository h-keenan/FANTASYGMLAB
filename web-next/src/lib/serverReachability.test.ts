import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  isServerUnreachable,
  recordServerOutcome,
  resetServerReachabilityForTests,
  subscribeServerReachability,
  UNREACHABLE_AFTER_FAILURES,
} from "./serverReachability";
import { OFFLINE_BANNER_RETRY_LABEL, UNREACHABLE_AUTO_NOTE, UNREACHABLE_BODY, UNREACHABLE_STILL_DOWN, UNREACHABLE_TITLE } from "./badDayCopy";

describe("serverReachability", () => {
  beforeEach(() => resetServerReachabilityForTests());

  it("needs several failures in a row before it says unreachable", () => {
    for (let i = 0; i < UNREACHABLE_AFTER_FAILURES - 1; i++) recordServerOutcome(false);
    expect(isServerUnreachable()).toBe(false);
    recordServerOutcome(false);
    expect(isServerUnreachable()).toBe(true);
  });

  it("any answer resets the count, so scattered failures never add up", () => {
    recordServerOutcome(false);
    recordServerOutcome(false);
    recordServerOutcome(true);
    recordServerOutcome(false);
    recordServerOutcome(false);
    expect(isServerUnreachable()).toBe(false);
  });

  it("notifies only when the state flips, and recovers on one answer", () => {
    const notify = vi.fn();
    subscribeServerReachability(notify);
    for (let i = 0; i < UNREACHABLE_AFTER_FAILURES + 2; i++) recordServerOutcome(false);
    expect(notify).toHaveBeenCalledTimes(1);
    recordServerOutcome(true);
    expect(isServerUnreachable()).toBe(false);
    expect(notify).toHaveBeenCalledTimes(2);
  });
});

describe("unreachable copy", () => {
  it("is plain: no em-dashes, no jargon, no blame", () => {
    const all = [UNREACHABLE_TITLE, UNREACHABLE_BODY, UNREACHABLE_STILL_DOWN, UNREACHABLE_AUTO_NOTE, OFFLINE_BANNER_RETRY_LABEL].join(" ");
    expect(all).not.toMatch(/[—–]/);
    expect(all).not.toMatch(/\b(error|exception|timeout|502|530|tunnel|cloudflare|server error|your fault)\b/i);
  });
});
