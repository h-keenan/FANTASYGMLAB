import { afterEach, describe, expect, it, vi } from "vitest";

import { __resetScrollLock, isScrollLocked, lockScroll, retargetLockedScroll, subscribeScrollLock, unlockScroll } from "./scrollLock";

afterEach(() => {
  __resetScrollLock();
  document.body.replaceChildren();
  document.body.removeAttribute("style");
  vi.restoreAllMocks();
});

describe("scroll lock", () => {
  it("never moves the page: scrollY keeps its value while locked, the body is not pinned, and there is nothing to restore", () => {
    Object.defineProperty(window, "scrollY", { value: 1234, configurable: true });
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    lockScroll();
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(document.body.style.position).toBe("");
    expect(document.body.style.top).toBe("");
    expect(document.body.style.overflow).toBe(""); // a scrolling <body> would break every sticky header
    expect(document.body.hasAttribute("data-overlay-open")).toBe(true);
    unlockScroll();
    expect(document.documentElement.style.overflow).toBe("");
    expect(document.body.hasAttribute("data-overlay-open")).toBe(false);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("is reference counted: nested locks release only on the last unlock", () => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    lockScroll();
    lockScroll();
    unlockScroll();
    expect(document.documentElement.style.overflow).toBe("hidden");
    unlockScroll();
    expect(document.documentElement.style.overflow).toBe("");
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
    unlockScroll();
    expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ top: 0 }));
  });

  it("retargeting with nothing locked does nothing", () => {
    expect(retargetLockedScroll(0)).toBe(false);
  });

  it("puts back a nudge iOS gave the page while a search field had the keyboard", () => {
    let y = 640;
    Object.defineProperty(window, "scrollY", { get: () => y, configurable: true });
    vi.spyOn(window, "scrollTo").mockImplementation(((arg: ScrollToOptions) => { y = arg.top ?? 0; }) as typeof window.scrollTo);
    lockScroll();
    y = 700;
    unlockScroll();
    expect(y).toBe(640);
  });
});

describe("touches while locked", () => {
  function scroller(style: string, sizes: { h?: number; ch?: number; w?: number; cw?: number; top?: number }) {
    const el = document.createElement("div");
    el.setAttribute("style", style);
    const child = document.createElement("p");
    el.append(child);
    document.body.append(el);
    for (const [k, v] of Object.entries({ scrollHeight: sizes.h ?? 0, clientHeight: sizes.ch ?? 0, scrollWidth: sizes.w ?? 0, clientWidth: sizes.cw ?? 0 })) Object.defineProperty(el, k, { value: v });
    el.scrollTop = sizes.top ?? 0;
    return child;
  }
  const drag = (target: Element, dx: number, dy: number, fingers = 1) => {
    const t = (x: number, y: number) => Array.from({ length: fingers }, () => ({ clientX: x, clientY: y }));
    const send = (type: string, x: number, y: number) => {
      const e = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(e, { touches: t(x, y) });
      target.dispatchEvent(e);
      return e.defaultPrevented;
    };
    send("touchstart", 100, 100);
    return send("touchmove", 100 + dx, 100 + dy);
  };

  it("cancels a drag that has nothing of its own to scroll, so iOS cannot pan the page behind", () => {
    const plain = scroller("", {});
    expect(drag(plain, 0, -20)).toBe(false); // nothing open: the page scrolls
    lockScroll();
    expect(drag(plain, 0, -20)).toBe(true);
    unlockScroll();
    expect(drag(plain, 0, -20)).toBe(false);
  });

  it("leaves a list inside the pop-up alone, except past its end", () => {
    lockScroll();
    const atTop = scroller("overflow-y: auto", { h: 900, ch: 400, top: 0 });
    expect(drag(atTop, 1, -3)).toBe(false); // finger up: there is more below
    expect(drag(atTop, 1, 3)).toBe(true); // already at the top
    const middle = scroller("overflow-y: auto", { h: 900, ch: 400, top: 200 });
    expect(drag(middle, 0, 3)).toBe(false);
    expect(drag(middle, 2, 0)).toBe(false); // a first sideways pixel of a scroll
    const row = scroller("overflow-x: auto", { w: 900, cw: 300 });
    expect(drag(row, -5, 1)).toBe(false);
  });

  it("leaves sliders, text fields and two-finger zoom alone", () => {
    lockScroll();
    const input = document.createElement("input");
    document.body.append(input);
    expect(drag(input, 5, 0)).toBe(false);
    expect(drag(scroller("", {}), 0, 9, 2)).toBe(false);
  });
});
