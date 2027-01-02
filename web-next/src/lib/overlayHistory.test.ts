import { afterEach, describe, expect, it, vi } from "vitest";

import { installOverlayHistory, markOverlayNavigating } from "./overlayHistory";
import { createOverlayStack } from "./overlayStack";

const flush = () => new Promise<void>((resolve) => queueMicrotask(resolve));

describe("overlay history integration", () => {
  let dispose: (() => void) | null = null;
  afterEach(() => {
    dispose?.();
    dispose = null;
    vi.restoreAllMocks();
  });

  function setup() {
    const stack = createOverlayStack();
    const handle = installOverlayHistory(stack, window);
    dispose = handle.dispose;
    return { stack, handle };
  }

  it("pushes one history entry per open overlay, keeping the page's own history state", async () => {
    const push = vi.spyOn(window.history, "pushState");
    window.history.replaceState({ __NA: true }, "");
    const { stack } = setup();
    stack.open({ id: "a", kind: "sheet", title: "A", dismiss: () => {} });
    stack.open({ id: "b", kind: "sheet", title: "B", dismiss: () => {} });
    await flush();
    expect(push).toHaveBeenCalledTimes(2);
    expect(push.mock.calls[1][0]).toMatchObject({ __NA: true, fgOverlay: 2 });
  });

  it("the browser/phone back button dismisses only the newest overlay", async () => {
    const closed: string[] = [];
    const { stack } = setup();
    stack.open({ id: "a", kind: "sheet", title: "A", dismiss: () => closed.push("a") });
    stack.open({ id: "b", kind: "sheet", title: "B", dismiss: () => closed.push("b") });
    await flush();
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(closed).toEqual(["b"]);
  });

  it("closing in code pops its history entries once per batch and swallows the resulting popstate", async () => {
    const go = vi.spyOn(window.history, "go").mockImplementation(() => {});
    const closed: string[] = [];
    const { stack } = setup();
    stack.open({ id: "a", kind: "sheet", title: "A", dismiss: () => closed.push("a") });
    stack.open({ id: "b", kind: "sheet", title: "B", dismiss: () => closed.push("b") });
    await flush();
    stack.close("b");
    stack.close("a"); // the X: both close in one commit
    await flush();
    expect(go).toHaveBeenCalledTimes(1);
    expect(go).toHaveBeenCalledWith(-2);
    window.dispatchEvent(new PopStateEvent("popstate")); // the traversal we caused
    expect(closed).toEqual([]); // swallowed: nothing is dismissed twice
  });

  it("reset forgets our entries without touching history (route change)", async () => {
    const go = vi.spyOn(window.history, "go").mockImplementation(() => {});
    const { stack, handle } = setup();
    stack.open({ id: "a", kind: "sheet", title: "A", dismiss: () => {} });
    await flush();
    handle.reset();
    stack.close("a");
    await flush();
    expect(go).not.toHaveBeenCalled();
  });

  it("markOverlayNavigating (a button row that calls router.push, e.g. the league switcher) keeps close from walking history back", async () => {
    const go = vi.spyOn(window.history, "go").mockImplementation(() => {});
    const { stack } = setup();
    stack.open({ id: "a", kind: "sheet", title: "A", dismiss: () => {} });
    await flush();
    markOverlayNavigating();
    stack.close("a");
    await flush();
    expect(go).not.toHaveBeenCalled();
  });

  it("closing a pop-up for an in-app link tap does not walk history back over the navigation", async () => {
    const go = vi.spyOn(window.history, "go").mockImplementation(() => {});
    const { stack } = setup();
    stack.open({ id: "a", kind: "sheet", title: "A", dismiss: () => {} });
    await flush();
    const link = document.createElement("a");
    link.href = "/gm-game";
    document.body.appendChild(link);
    link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    stack.close("a"); // the row's onClose
    await flush();
    expect(go).not.toHaveBeenCalled();
    link.remove();
  });

  it("an external or new-tab link does not suppress Back", async () => {
    const go = vi.spyOn(window.history, "go").mockImplementation(() => {});
    const { stack } = setup();
    stack.open({ id: "a", kind: "sheet", title: "A", dismiss: () => {} });
    await flush();
    const link = document.createElement("a");
    link.href = "https://example.com/x";
    document.body.appendChild(link);
    link.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
    stack.close("a");
    await flush();
    expect(go).toHaveBeenCalledWith(-1);
    link.remove();
  });

  it("markNavigating covers programmatic router.push", async () => {
    const go = vi.spyOn(window.history, "go").mockImplementation(() => {});
    const { stack, handle } = setup();
    stack.open({ id: "a", kind: "sheet", title: "A", dismiss: () => {} });
    await flush();
    handle.markNavigating();
    stack.close("a");
    await flush();
    expect(go).not.toHaveBeenCalled();
  });

  describe("scroll restoration (the page must not jump to the top when a pop-up closes)", () => {
    // jsdom has no scrollRestoration of its own; give history one so we can observe the setting.
    function fakeRestoration(initial: ScrollRestoration) {
      let value: ScrollRestoration = initial;
      Object.defineProperty(window.history, "scrollRestoration", { configurable: true, get: () => value, set: (v: ScrollRestoration) => { value = v; } });
      return () => value;
    }
    afterEach(() => {
      delete (window.history as unknown as { scrollRestoration?: unknown }).scrollRestoration;
    });

    it("is manual while a pop-up is open, and for a moment after: the browser may restore late", async () => {
      const read = fakeRestoration("auto");
      vi.spyOn(window.history, "go").mockImplementation(() => {});
      const { stack } = setup();
      stack.open({ id: "a", kind: "sheet", title: "A", dismiss: () => {} });
      await flush();
      expect(read()).toBe("manual");
      stack.close("a");
      await flush();
      expect(read()).toBe("manual"); // still manual until the traversal we caused has happened
      window.dispatchEvent(new PopStateEvent("popstate"));
      expect(read()).toBe("manual"); // not inside the popstate itself
      await vi.waitFor(() => expect(read()).toBe("auto"), { timeout: 3000 });
    });

    it("stays manual until the LAST of several nested pop-ups is gone", async () => {
      const read = fakeRestoration("auto");
      vi.spyOn(window.history, "go").mockImplementation(() => {});
      const { stack } = setup();
      stack.open({ id: "a", kind: "sheet", title: "A", dismiss: () => {} });
      stack.open({ id: "b", kind: "sheet", title: "B", dismiss: () => {} });
      await flush();
      window.dispatchEvent(new PopStateEvent("popstate")); // phone Back closes B only
      expect(read()).toBe("manual");
      window.dispatchEvent(new PopStateEvent("popstate")); // then A
      await vi.waitFor(() => expect(read()).toBe("auto"), { timeout: 3000 });
    });

    it("gives back the page's own setting (not always auto)", async () => {
      const read = fakeRestoration("manual");
      const { stack } = setup();
      stack.open({ id: "a", kind: "sheet", title: "A", dismiss: () => {} });
      await flush();
      window.dispatchEvent(new PopStateEvent("popstate"));
      expect(read()).toBe("manual");
    });

    it("is released on a route change (reset) and on dispose", async () => {
      const read = fakeRestoration("auto");
      const { stack, handle } = setup();
      stack.open({ id: "a", kind: "sheet", title: "A", dismiss: () => {} });
      await flush();
      expect(read()).toBe("manual");
      handle.reset();
      expect(read()).toBe("auto");
      stack.open({ id: "b", kind: "sheet", title: "B", dismiss: () => {} });
      await flush();
      expect(read()).toBe("manual");
      handle.dispose();
      dispose = null;
      expect(read()).toBe("auto");
    });

    it("is released when the pop-up closes for a navigation (no history walk back)", async () => {
      const read = fakeRestoration("auto");
      const { stack, handle } = setup();
      stack.open({ id: "a", kind: "sheet", title: "A", dismiss: () => {} });
      await flush();
      handle.markNavigating();
      stack.close("a");
      await flush();
      expect(read()).toBe("auto");
    });
  });
});
