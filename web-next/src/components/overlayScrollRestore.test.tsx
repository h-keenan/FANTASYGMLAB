// Every way of closing a pop-up (swipe, X, backdrop, Esc, browser back) must land the page on the exact scroll offset it
// had before the pop-up opened. Real overlay stack + history + runtime + scroll lock; only the browser's scroll is faked
// (a pinned body reads scrollY 0, like iOS, and a history traversal may "restore" a stale 0).
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OverlayRuntime } from "@/components/OverlayRuntime";
import { __resetScrollLock } from "@/lib/scrollLock";
import { overlayStack } from "@/lib/overlayStack";
import { useOverlay } from "@/lib/useOverlay";
import { useSheetDragDismiss } from "@/lib/useSheetDragDismiss";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));

const START = 1234;
let scrollY = START;

function Page() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>open</button>
      <OverlayRuntime />
      {open ? <Sheet onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function Sheet({ onClose }: { onClose: () => void }) {
  const { sheetRef } = useSheetDragDismiss<HTMLDivElement>({ onDismiss: onClose });
  const overlay = useOverlay({ title: "Player", onClose });
  return (
    <div data-testid="backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) overlay.closeAll(); }}>
      <div ref={sheetRef} data-testid="sheet" role="dialog" onKeyDown={(e) => { if (e.key === "Escape") overlay.back(); }}>
        <button onClick={overlay.closeAll}>close</button>
        <p data-testid="content">content</p>
      </div>
    </div>
  );
}

async function openSheet() {
  render(<Page />);
  fireEvent.click(screen.getByText("open"));
  await act(async () => { await Promise.resolve(); });
  // The page under the pop-up has not moved: nothing has to be put back later.
  expect(scrollY).toBe(START);
  expect(document.body.style.position).toBe("");
  expect(document.documentElement.style.overflow).toBe("hidden");
}

async function settle() {
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
  scrollY = START;
  Object.defineProperty(window, "scrollY", { configurable: true, get: () => scrollY });
  vi.spyOn(window, "scrollTo").mockImplementation(((arg: ScrollToOptions) => { scrollY = arg.top ?? 0; }) as typeof window.scrollTo);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  __resetScrollLock();
  overlayStack.closeAll();
  document.body.removeAttribute("style");
});

describe("scroll position survives every close path", () => {
  it("X button", async () => {
    await openSheet();
    fireEvent.click(screen.getByText("close"));
    await settle();
    expect(scrollY).toBe(START);
    expect(document.documentElement.style.overflow).toBe("");
  });

  it("backdrop", async () => {
    await openSheet();
    fireEvent.mouseDown(screen.getByTestId("backdrop"));
    await settle();
    expect(scrollY).toBe(START);
  });

  it("Escape", async () => {
    await openSheet();
    fireEvent.keyDown(screen.getByTestId("sheet"), { key: "Escape" });
    await settle();
    expect(scrollY).toBe(START);
  });

  it("swipe down (dismiss runs from the slide-out timer)", async () => {
    await openSheet();
    const content = screen.getByTestId("content");
    fireEvent.touchStart(content, { touches: [{ clientX: 100, clientY: 100 }] });
    for (const y of [130, 200, 320, 420]) fireEvent.touchMove(content, { touches: [{ clientX: 100, clientY: y }] });
    fireEvent.touchEnd(content, { touches: [] });
    await settle();
    expect(screen.queryByTestId("sheet")).toBeNull();
    expect(scrollY).toBe(START);
    expect(document.documentElement.style.overflow).toBe("");
  });

  it("browser back (popstate)", async () => {
    await openSheet();
    await act(async () => { await vi.advanceTimersByTimeAsync(10); });
    act(() => { window.dispatchEvent(new PopStateEvent("popstate")); });
    await settle();
    expect(screen.queryByTestId("sheet")).toBeNull();
    expect(scrollY).toBe(START);
  });

  it("no close path ever asks the page to scroll: there is no moment at the top to get stuck in", async () => {
    for (const close of [
      () => fireEvent.click(screen.getByText("close")),
      () => fireEvent.keyDown(screen.getByTestId("sheet"), { key: "Escape" }),
      () => act(() => { window.dispatchEvent(new PopStateEvent("popstate")); }),
    ]) {
      await openSheet();
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
      close();
      window.dispatchEvent(new Event("touchstart")); // a tap right after the close used to end the old "hold"
      await settle();
      cleanup();
    }
    expect(window.scrollTo).not.toHaveBeenCalled();
    expect(scrollY).toBe(START);
  });

  it("the browser is told not to restore scroll for the entries it pushed (root cause of the jump to the top), and gets its setting back", async () => {
    let value: ScrollRestoration = "auto";
    Object.defineProperty(window.history, "scrollRestoration", { configurable: true, get: () => value, set: (v: ScrollRestoration) => { value = v; } });
    try {
      await openSheet();
      await act(async () => { await vi.advanceTimersByTimeAsync(10); });
      expect(value).toBe("manual");
      act(() => { window.dispatchEvent(new PopStateEvent("popstate")); });
      expect(value).toBe("manual"); // not inside the popstate: the browser may still be about to restore
      await settle();
      expect(value).toBe("auto");
      expect(scrollY).toBe(START);
    } finally {
      delete (window.history as unknown as { scrollRestoration?: unknown }).scrollRestoration;
    }
  });
});
