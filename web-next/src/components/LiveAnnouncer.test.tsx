import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LiveAnnouncer } from "@/components/LiveAnnouncer";
import { Toast } from "@/components/ui/Toast";
import { announce, resetAnnouncerForTests } from "@/lib/announcer";
import { useAnnounceChange } from "@/lib/useAnnounceChange";

function Probe({ text }: { text: string }) {
  useAnnounceChange(text);
  return null;
}

describe("LiveAnnouncer", () => {
  beforeEach(() => {
    resetAnnouncerForTests();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("is mounted empty and speaks a message into the polite region", () => {
    render(<LiveAnnouncer />);
    expect(screen.getByTestId("announcer-polite")).toHaveTextContent("");
    act(() => {
      announce("Hello there");
      vi.advanceTimersByTime(100);
    });
    expect(screen.getByTestId("announcer-polite")).toHaveTextContent("Hello there");
    expect(screen.getByTestId("announcer-assertive")).toHaveTextContent("");
  });

  it("speaks a toast that mounts already filled, once, even when it re-renders", () => {
    render(<LiveAnnouncer />);
    const { rerender } = render(<Toast message="Lineup saved" />);
    rerender(<Toast message="Lineup saved" />);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.getByTestId("announcer-polite")).toHaveTextContent("Lineup saved");
    // the toast node itself is not a second live region
    expect(screen.getByTestId("notice-toast")).not.toHaveAttribute("aria-live");
  });

  it("speaks an error toast assertively", () => {
    render(<LiveAnnouncer />);
    render(<Toast message="Could not save" tone="error" />);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.getByTestId("announcer-assertive")).toHaveTextContent("Could not save");
  });

  it("reads two different lines that land together as one, so the first is not lost", () => {
    render(<LiveAnnouncer />);
    act(() => {
      announce("Lineup saved");
      vi.advanceTimersByTime(20);
      announce("You are on the clock.");
      vi.advanceTimersByTime(100);
    });
    expect(screen.getByTestId("announcer-polite")).toHaveTextContent("Lineup saved. You are on the clock.");
    act(() => {
      vi.advanceTimersByTime(2000);
      announce("Pick made");
      vi.advanceTimersByTime(100);
    });
    expect(screen.getByTestId("announcer-polite").textContent).toBe("Pick made");
  });

  it("useAnnounceChange skips old content on first render and speaks only changes", () => {
    render(<LiveAnnouncer />);
    const { rerender } = render(<Probe text="Already here" />);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.getByTestId("announcer-polite")).toHaveTextContent("");
    rerender(<Probe text="Already here" />);
    rerender(<Probe text="New result" />);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(screen.getByTestId("announcer-polite")).toHaveTextContent("New result");
  });
});
