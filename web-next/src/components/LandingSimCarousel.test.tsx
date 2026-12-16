import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LandingSimCarousel } from "@/components/LandingSimCarousel";
import { LANDING_SCREEN_SLIDES } from "@/lib/landingContent";

describe("LandingSimCarousel", () => {
  it("renders one figure and one dot per slide with accessibility labels", () => {
    render(<LandingSimCarousel slides={LANDING_SCREEN_SLIDES} label="FantasyDesk screens" />);
    const region = screen.getByRole("region", { name: "FantasyDesk screens" });
    expect(within(region).getAllByRole("figure")).toHaveLength(LANDING_SCREEN_SLIDES.length);
    expect(screen.getAllByTestId("carousel-dot")).toHaveLength(LANDING_SCREEN_SLIDES.length);
    expect(screen.getByRole("button", { name: "Previous screen" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Next screen" })).toBeTruthy();
  });
});

describe("LandingSimCarousel auto-rotate", () => {
  const slides = LANDING_SCREEN_SLIDES;
  let scrollTo: ReturnType<typeof vi.fn>;
  let visibleCb: ((e: unknown[]) => void) | null;
  const origOffset = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetLeft");

  const lefts = () => scrollTo.mock.calls.map((c) => (c[0] as { left: number }).left);

  function mount() {
    const view = render(<LandingSimCarousel slides={slides} label="Rotating" />);
    return { view, region: screen.getByRole("region", { name: "Rotating" }) };
  }

  beforeEach(() => {
    vi.useFakeTimers();
    scrollTo = vi.fn();
    visibleCb = null;
    Object.defineProperty(HTMLElement.prototype, "offsetLeft", {
      configurable: true,
      get() {
        return Number(this.dataset?.index ?? 0) * 300;
      },
    });
    HTMLElement.prototype.scrollTo = scrollTo as unknown as typeof HTMLElement.prototype.scrollTo;
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(cb: (e: unknown[]) => void, opts?: { root?: unknown }) {
          if (!opts?.root) visibleCb = cb;
        }
        observe(el: Element) {
          visibleCb?.([{ target: el, isIntersecting: true, intersectionRatio: 1 }]);
        }
        disconnect() {}
        unobserve() {}
      },
    );
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} }));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    if (origOffset) Object.defineProperty(HTMLElement.prototype, "offsetLeft", origOffset);
    // @ts-expect-error test cleanup
    delete HTMLElement.prototype.scrollTo;
  });

  it("advances one slide after the interval and loops back to the first", () => {
    mount();
    act(() => void vi.advanceTimersByTime(4999));
    expect(scrollTo).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(lefts()).toEqual([300]);
    act(() => void vi.advanceTimersByTime(5000 * (slides.length - 1)));
    expect(lefts().at(-1)).toBe(0);
    expect(scrollTo).toHaveBeenCalledTimes(slides.length);
  });

  it("pauses on pointer press and resumes about 8s after release", () => {
    const { region } = mount();
    fireEvent.pointerDown(region);
    act(() => void vi.advanceTimersByTime(30000));
    expect(scrollTo).not.toHaveBeenCalled();
    fireEvent.pointerUp(window);
    act(() => void vi.advanceTimersByTime(7999));
    expect(scrollTo).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(1));
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it("pauses while focus is inside and resumes after blur", () => {
    const { region } = mount();
    fireEvent.focus(region);
    act(() => void vi.advanceTimersByTime(20000));
    expect(scrollTo).not.toHaveBeenCalled();
    fireEvent.blur(region);
    act(() => void vi.advanceTimersByTime(8000));
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it("does nothing under prefers-reduced-motion", () => {
    vi.stubGlobal("matchMedia", (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} }));
    mount();
    act(() => void vi.advanceTimersByTime(60000));
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it("clears its timer on unmount", () => {
    const { view } = mount();
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
    act(() => void vi.advanceTimersByTime(60000));
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
