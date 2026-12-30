import { afterEach, describe, expect, it, vi } from "vitest";

import { INVITE_COPIED_NOTE, inviteShareNote, shareInvite } from "./shareInvite";

describe("shareInvite", () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, "share");
    vi.restoreAllMocks();
  });

  it("opens the phone's share sheet when the browser has one", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    expect(await shareInvite("Join my league")).toBe("shared");
    expect(share).toHaveBeenCalledWith({ text: "Join my league" });
  });

  it("closing the share sheet is not a failure", async () => {
    Object.defineProperty(navigator, "share", { value: vi.fn().mockRejectedValue(new DOMException("closed", "AbortError")), configurable: true });
    expect(await shareInvite("x")).toBe("cancelled");
  });

  it("copies when there is no share sheet, and says failed when copying is refused", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    expect(await shareInvite("copy me")).toBe("copied");
    expect(writeText).toHaveBeenCalledWith("copy me");
    writeText.mockRejectedValueOnce(new Error("denied"));
    expect(await shareInvite("copy me")).toBe("failed");
  });

  it("says so when the link was only copied or could not be shared, and stays quiet otherwise", () => {
    expect(inviteShareNote("copied", "no")).toBe(INVITE_COPIED_NOTE);
    expect(inviteShareNote("failed", "no")).toBe("no");
    expect(inviteShareNote("shared", "no")).toBeNull();
    expect(inviteShareNote("cancelled", "no")).toBeNull();
  });
});
