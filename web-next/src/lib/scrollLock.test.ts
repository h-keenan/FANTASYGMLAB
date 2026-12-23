import { afterEach, describe, expect, it, vi } from "vitest";

import { __resetScrollLock, isScrollLocked, lockScroll, subscribeScrollLock, unlockScroll } from "./scrollLock";

afterEach(() => {
  __resetScrollLock();
  document.body.removeAttribute("style");
  vi.restoreAllMocks();
});

describe("scroll lock", () => {
  it("pins the body at the current scroll offset and restores the exact position", () => {
    Object.defineProperty(window, "scrollY", { value: 1234, configurable: true });
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    document.body.style.overflow = "auto";
    lockScroll();
    expect(document.body.style.position).toBe("fixed");
    expect(document.body.style.top).toBe("-1234px");
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.body.hasAttribute("data-overlay-open")).toBe(true);
    unlockScroll();
    expect(document.body.style.position).toBe("");
    expect(document.body.style.top).toBe("");
    expect(document.body.style.overflow).toBe("auto");
    expect(document.body.hasAttribute("data-overlay-open")).toBe(false);
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 1234 }));
  });

  it("is reference counted: nested locks release only on the last unlock", () => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    lockScroll();
    lockScroll();
    unlockScroll();
    expect(document.body.style.position).toBe("fixed");
    unlockScroll();
    expect(document.body.style.position).toBe("");
  });
});

describe("scroll lock state", () => {
  it("reports and announces the pinned state, so a page can tell a pop-up that only takes the lock is open", () => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const seen: boolean[] = [];
    const stop = subscribeScrollLock(() => seen.push(isScrollLocked()));
    lockScroll();
    lockScroll(); // nested: no second announcement
    unlockScroll();
    expect(isScrollLocked()).toBe(true);
    unlockScroll();
    expect(isScrollLocked()).toBe(false);
    stop();
    expect(seen).toEqual([true, false]);
  });
});
