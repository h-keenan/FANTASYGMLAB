import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ConfirmInPlace } from "./ConfirmInPlace";
import { Sheet } from "./Sheet";

const PROMPT = "Delete this league? 2 people are in it and will lose their place.";

function Subject({ onConfirm, errorText }: { onConfirm: () => void | boolean | Promise<void | boolean>; errorText?: string }) {
  return <ConfirmInPlace variant="button" mode="sheet" label="Delete league" prompt={PROMPT} confirmLabel="Delete league" keepLabel="Keep it" errorText={errorText} onConfirm={onConfirm} testId="del" />;
}

afterEach(() => vi.useRealTimers());

describe("ConfirmInPlace sheet mode", () => {
  it("opens a bottom pop-up: the question is the title, the consequence is the sentence, and nothing has run", () => {
    const onConfirm = vi.fn();
    render(<Subject onConfirm={onConfirm} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Delete league" }));
    const dialog = screen.getByRole("dialog", { name: "Delete this league?" });
    expect(dialog).toHaveTextContent("2 people are in it and will lose their place.");
    expect(within(dialog).getByRole("heading", { name: "Delete this league?" })).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("puts focus on the safe button, and Keep it cancels and hands focus back to the opener", async () => {
    const onConfirm = vi.fn();
    render(<Subject onConfirm={onConfirm} />);
    const opener = screen.getByRole("button", { name: "Delete league" });
    opener.focus();
    fireEvent.click(opener);
    const keep = screen.getByRole("button", { name: "Keep it" });
    expect(keep).toHaveFocus();
    fireEvent.click(keep);
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Delete league" })).toHaveFocus();
  });

  it("Escape cancels, the backdrop cancels, and neither acts", async () => {
    const onConfirm = vi.fn();
    render(<Subject onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete league" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Delete league" }));
    const backdrop = screen.getByRole("dialog").parentElement!;
    fireEvent.mouseDown(backdrop);
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("a double tap confirms once, and the destructive button shows the busy state until it settles", async () => {
    let resolve!: () => void;
    const onConfirm = vi.fn(() => new Promise<void>((r) => (resolve = r)));
    render(<Subject onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete league" }));
    const dialog = screen.getByRole("dialog");
    const destroy = within(dialog).getByRole("button", { name: "Delete league" });
    await act(async () => {
      fireEvent.click(destroy);
      fireEvent.click(destroy);
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByRole("button", { name: "Delete league" })).toHaveAttribute("aria-busy", "true");
    expect(within(dialog).getByRole("button", { name: "Keep it" })).toBeDisabled();
    await act(async () => resolve());
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("an error keeps the pop-up open with the words and Try again, and Try again runs it again", async () => {
    const onConfirm = vi.fn().mockRejectedValueOnce(new Error("no")).mockResolvedValueOnce(undefined);
    render(<Subject onConfirm={onConfirm} errorText="Could not delete it. Try again." />);
    fireEvent.click(screen.getByRole("button", { name: "Delete league" }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete league" }));
    });
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("alert")).toHaveTextContent("Could not delete it. Try again.");
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Try again" }));
    });
    expect(onConfirm).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("returning false is an error too, and does not close", async () => {
    render(<Subject onConfirm={() => false} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete league" }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Delete league" }));
    });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("never reverts on a timer: the sentence stays while it is being read", () => {
    vi.useFakeTimers();
    render(<Subject onConfirm={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete league" }));
    act(() => {
      vi.advanceTimersByTime(60000);
    });
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("works from inside another Sheet: the newer pop-up shows, Back returns, and the first keeps its state", async () => {
    function Host() {
      const [open, setOpen] = useState(true);
      return (
        <Sheet open={open} onClose={() => setOpen(false)} title="Person card">
          <input aria-label="note" defaultValue="keep me" />
          <ConfirmInPlace variant="row" mode="sheet" label="Block" prompt="Block this person? They cannot message you." confirmLabel="Block" keepLabel="Keep it" onConfirm={vi.fn()} testId="blk" />
        </Sheet>
      );
    }
    render(<Host />);
    fireEvent.click(screen.getByRole("button", { name: "Block" }));
    const ask = screen.getByTestId("blk-sheet");
    expect(within(ask).getByRole("button", { name: "Back to Person card" })).toBeInTheDocument();
    expect(within(ask).getByRole("button", { name: "Keep it" })).toHaveFocus();
    fireEvent.click(within(ask).getByRole("button", { name: "Keep it" }));
    await vi.waitFor(() => expect(screen.queryByTestId("blk-sheet")).toBeNull());
    expect((screen.getByLabelText("note") as HTMLInputElement).value).toBe("keep me");
  });
});
