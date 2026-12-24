import { afterEach, describe, expect, it, vi } from "vitest";

import { __resetScrollLock, isScrollLocked, lockScroll, retargetLockedScroll, subscribeScrollLock, unlockScroll } from "./scrollLock";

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

  it("retargets the offset it will restore when the page under the pop-up changed", () => {
    Object.defineProperty(window, "scrollY", { value: 640, configurable: true });
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    lockScroll();
    expect(retargetLockedScroll(0)).toBe(true);
    expect(document.body.style.top).toBe("0px");
    unlockScroll();
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 0 }));
  });

  it("retargeting with nothing locked does nothing", () => {
    expect(retargetLockedScroll(0)).toBe(false);
  });

  it("puts the page back the moment a late browser restore drifts it (scroll event, before the next paint)", () => {
    let y = 640;
    Object.defineProperty(window, "scrollY", { get: () => y, configurable: true });
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(((arg: ScrollToOptions) => { y = arg.top ?? 0; }) as typeof window.scrollTo);
    lockScroll();
    unlockScroll();
    scrollTo.mockClear();
    y = 0;
    window.dispatchEvent(new Event("scroll"));
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 640 }));
    expect(y).toBe(640);
    window.dispatchEvent(new Event("touchstart"));
    y = 100;
    window.dispatchEvent(new Event("scroll"));
    expect(y).toBe(100);
  });
});
