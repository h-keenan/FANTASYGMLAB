import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Toast } from "@/components/ui/Toast";
import { UndoToast } from "@/components/ui/UndoToast";

describe("Toast tone", () => {
  it("success shows a check", () => {
    render(<Toast message="Player added" tone="success" />);
    const icon = screen.getByTestId("toast-icon");
    expect(icon).toHaveAttribute("data-tone", "success");
    expect(icon.querySelector("svg[data-icon='check']")).not.toBeNull();
  });

  it("an error keeps its own glyph and is never shown with a check", () => {
    render(<Toast message="Could not add" tone="error" />);
    const icon = screen.getByTestId("toast-icon");
    expect(icon).toHaveAttribute("data-tone", "error");
    expect(icon.querySelector("svg[data-icon='check']")).toBeNull();
    expect(icon.querySelector("svg[data-icon='info']")).not.toBeNull();
  });

  it("a plain note has no icon", () => {
    render(<Toast message="Saved for later" />);
    expect(screen.queryByTestId("toast-icon")).toBeNull();
  });

  it("the Undo toast leads with a check and keeps Undo as its action", () => {
    render(<UndoToast message="Player added" onUndo={vi.fn()} onDone={vi.fn()} />);
    expect(screen.getByTestId("toast-icon").querySelector("svg[data-icon='check']")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
  });
});
