import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UndoToast, useUndoableRemoval } from "@/components/ui/UndoToast";
import { resetAnnouncerForTests } from "@/lib/announcer";

describe("UndoToast", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetAnnouncerForTests();
  });
  afterEach(() => vi.useRealTimers());

  it("commits when the time is up", () => {
    const onDone = vi.fn();
    render(<UndoToast message="Removed Sam" onUndo={vi.fn()} onDone={onDone} durationMs={6000} />);
    act(() => {
      vi.advanceTimersByTime(5900);
    });
    expect(onDone).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("pauses while the button has focus and resumes after", () => {
    const onDone = vi.fn();
    render(<UndoToast message="Removed Sam" onUndo={vi.fn()} onDone={onDone} durationMs={6000} />);
    const undo = screen.getByRole("button", { name: "Undo" });
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    fireEvent.focus(undo);
    act(() => {
      vi.advanceTimersByTime(60000);
    });
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.blur(undo);
    act(() => {
      vi.advanceTimersByTime(2900);
    });
    expect(onDone).not.toHaveBeenCalled(); // never shorter than 3 s after a hold
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("pauses while hovered", () => {
    const onDone = vi.fn();
    const { container } = render(<UndoToast message="Removed Sam" onUndo={vi.fn()} onDone={onDone} durationMs={6000} />);
    const toast = container.firstElementChild as HTMLElement;
    fireEvent.pointerEnter(toast);
    act(() => {
      vi.advanceTimersByTime(20000);
    });
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.pointerLeave(toast);
    act(() => {
      vi.advanceTimersByTime(3100);
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("Control+Z undoes outside a field and is left alone inside one", () => {
    const onUndo = vi.fn();
    render(
      <>
        <input aria-label="note" />
        <UndoToast message="Removed Sam" onUndo={onUndo} onDone={vi.fn()} />
      </>,
    );
    fireEvent.keyDown(screen.getByLabelText("note"), { key: "z", ctrlKey: true });
    expect(onUndo).not.toHaveBeenCalled();
    fireEvent.keyDown(document.body, { key: "z", metaKey: true });
    expect(onUndo).toHaveBeenCalledTimes(1);
  });
});

function Harness({ commit, restore }: { commit: (s: string) => void; restore: (s: string) => void }) {
  const { schedule, toast } = useUndoableRemoval<string>({ message: (s) => `Removed ${s}`, commit, restore, durationMs: 6000 });
  return (
    <>
      <button type="button" onClick={() => schedule("Sam")}>
        remove
      </button>
      {toast}
    </>
  );
}

describe("useUndoableRemoval keeps its promise while paused", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("leaving the page commits a paused removal", () => {
    const commit = vi.fn();
    const { unmount } = render(<Harness commit={commit} restore={vi.fn()} />);
    fireEvent.click(screen.getByText("remove"));
    fireEvent.focus(screen.getByRole("button", { name: "Undo" }));
    act(() => {
      vi.advanceTimersByTime(30000);
    });
    expect(commit).not.toHaveBeenCalled();
    unmount();
    expect(commit).toHaveBeenCalledWith("Sam");
  });
});
