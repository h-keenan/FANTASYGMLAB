import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SimBackupLine, SimRecapSubNote, SimSubLine } from "./SimAutosubParts";

const KELLER = { id: "k", name: "Austin Keller Jr.", pos: "WR" };

describe("SimSubLine", () => {
  it("shows the green sub line with a small avatar and a spoken label that names the starter", () => {
    render(<SimSubLine starterName="Malik Ross" line={{ kind: "sub", text: "Sub: A. Keller Jr.", player: KELLER }} />);
    const note = screen.getByRole("note", { name: "Malik Ross is not expected to play. Sub: A. Keller Jr." });
    expect(note).toHaveAttribute("data-kind", "sub");
    expect(note.style.color).toBe("var(--color-success)");
    expect(note).toHaveTextContent("Sub: A. Keller Jr.");
  });
  it("says No sub available with no avatar and no green", () => {
    render(<SimSubLine starterName="Malik Ross" line={{ kind: "no_sub", text: "No sub available", player: null }} />);
    const note = screen.getByTestId("autosub-line");
    expect(note).toHaveTextContent("No sub available");
    expect(note.style.color).toBe("var(--color-text-secondary)");
  });
  it("names a chosen backup", () => {
    render(<SimSubLine starterName="Derrick Moss" line={{ kind: "backup", text: "Backup: E. Stone", player: { id: "s", name: "Elijah Stone", pos: "WR" } }} />);
    expect(screen.getByRole("note", { name: "Derrick Moss has a chosen backup. Backup: E. Stone" })).toBeInTheDocument();
  });
});

describe("SimBackupLine", () => {
  it("shows the chosen name and one Change link that opens the picker", () => {
    const onChange = vi.fn();
    render(<SimBackupLine slot={{ backup: { id: "s", name: "Elijah Stone", pos: "WR" } }} starterName="Derrick Moss" onChange={onChange} />);
    expect(screen.getByTestId("backup-text")).toHaveTextContent("Elijah Stone");
    fireEvent.click(screen.getByRole("button", { name: "Change backup for Derrick Moss" }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });
  it("says Auto with the sub's name, or just Auto", () => {
    const { rerender } = render(<SimBackupLine slot={{ sub: { player: KELLER, reason: "out", note: "Out (ankle)" } }} starterName="Malik Ross" onChange={vi.fn()} />);
    expect(screen.getByTestId("backup-text")).toHaveTextContent("Auto: Austin Keller Jr.");
    rerender(<SimBackupLine slot={{}} starterName="Malik Ross" onChange={vi.fn()} />);
    expect(screen.getByTestId("backup-text")).toHaveTextContent("Auto");
    expect(screen.getByTestId("backup-text")).not.toHaveTextContent("Auto:");
  });
  it("has no Change link once the lineup is locked", () => {
    render(<SimBackupLine slot={{}} starterName="Malik Ross" locked onChange={vi.fn()} />);
    expect(screen.queryByTestId("backup-change")).toBeNull();
  });
});

describe("SimRecapSubNote", () => {
  it("a sub row gets a green Sub tag and 'In for M. Ross, out (ankle)'", () => {
    render(<SimRecapSubNote row={{ sub_for: { name: "Malik Ross" }, sub_reason: "out", sub_note: "Out (ankle)", player: KELLER }} />);
    expect(screen.getByText("Sub")).toBeInTheDocument();
    expect(screen.getByTestId("recap-sub-note")).toHaveTextContent("In for M. Ross, out (ankle)");
  });
  it("a no_sub row says so without a tag", () => {
    render(<SimRecapSubNote row={{ no_sub: true }} />);
    expect(screen.getByTestId("recap-sub-note")).toHaveTextContent("No sub available");
    expect(screen.queryByText("Sub")).toBeNull();
  });
  it("an ordinary row and an old recap render nothing at all", () => {
    const { container } = render(<SimRecapSubNote row={{}} />);
    expect(container).toBeEmptyDOMElement();
  });
});
