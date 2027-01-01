import { act, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetAnnouncerForTests, subscribeAnnouncer } from "@/lib/announcer";
import { SEARCH_SETTLE_MS, searchResultsMessage, useSearchAnnouncement } from "@/lib/useSearchAnnouncement";

function Probe(props: { query: string; count: number; pending?: boolean }) {
  useSearchAnnouncement(props);
  return null;
}

describe("useSearchAnnouncement", () => {
  let heard: string[];
  let off: () => void;
  beforeEach(() => {
    vi.useFakeTimers();
    resetAnnouncerForTests();
    heard = [];
    off = subscribeAnnouncer((_p, m) => heard.push(m.text));
  });
  afterEach(() => {
    off();
    vi.useRealTimers();
  });
  const settle = () =>
    act(() => {
      vi.advanceTimersByTime(SEARCH_SETTLE_MS + 10);
    });

  it("words the count", () => {
    expect(searchResultsMessage(0)).toBe("No results.");
    expect(searchResultsMessage(1)).toBe("1 result.");
    expect(searchResultsMessage(12)).toBe("12 results.");
  });

  it("stays quiet for an empty box and for a query that was there on open", () => {
    const { rerender } = render(<Probe query="" count={50} />);
    settle();
    rerender(<Probe query="" count={40} />);
    settle();
    expect(heard).toEqual([]);
    const opened = render(<Probe query="kelce" count={3} />);
    settle();
    expect(heard).toEqual([]);
    opened.unmount();
  });

  it("speaks once after typing settles, not per keystroke", () => {
    const { rerender } = render(<Probe query="" count={50} />);
    rerender(<Probe query="k" count={20} />);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    rerender(<Probe query="ke" count={4} />);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    rerender(<Probe query="kel" count={2} />);
    expect(heard).toEqual([]);
    settle();
    expect(heard).toEqual(["2 results."]);
    rerender(<Probe query="kel" count={2} />);
    settle();
    expect(heard).toEqual(["2 results."]);
  });

  it("says No results, and waits while the answer is still loading", () => {
    const { rerender } = render(<Probe query="" count={5} />);
    rerender(<Probe query="zzzz" count={0} pending />);
    settle();
    expect(heard).toEqual([]);
    rerender(<Probe query="zzzz" count={0} />);
    settle();
    expect(heard).toEqual(["No results."]);
  });
});
