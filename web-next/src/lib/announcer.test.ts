import { beforeEach, describe, expect, it, vi } from "vitest";

import { announce, resetAnnouncerForTests, subscribeAnnouncer } from "./announcer";

describe("announce", () => {
  beforeEach(() => {
    resetAnnouncerForTests();
    vi.useRealTimers();
  });

  it("speaks a message once and drops an immediate repeat", () => {
    const heard: string[] = [];
    const off = subscribeAnnouncer((_p, m) => heard.push(m.text));
    announce("Saved");
    announce("Saved");
    expect(heard).toEqual(["Saved"]);
    off();
  });

  it("speaks the same text again after the dedupe window", () => {
    vi.useFakeTimers();
    const heard: string[] = [];
    const off = subscribeAnnouncer((_p, m) => heard.push(m.text));
    announce("Saved");
    vi.advanceTimersByTime(2000);
    announce("Saved");
    expect(heard).toEqual(["Saved", "Saved"]);
    off();
  });

  it("ignores empty text and keeps priorities apart", () => {
    const heard: string[] = [];
    const off = subscribeAnnouncer((p, m) => heard.push(`${p}:${m.text}`));
    announce("   ");
    announce("Connection lost", "assertive");
    announce("Connection lost", "polite");
    expect(heard).toEqual(["assertive:Connection lost", "polite:Connection lost"]);
    off();
  });
});
