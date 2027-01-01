import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CaveatChip } from "./CaveatChip";

describe("CaveatChip", () => {
  it("marks the caveat with an amber dot and reads in the secondary text colour (amber text was low contrast on a pale card)", () => {
    render(<CaveatChip label="Win % assumes 2 projected starters" />);
    expect(screen.getByTestId("caveat-chip-dot")).toHaveStyle({ background: "var(--color-warning)" });
    const pill = screen.getByText("Win % assumes 2 projected starters");
    expect(pill).toHaveStyle({ color: "var(--color-text-secondary)" });
  });

  it("opens the note when it has one", () => {
    render(<CaveatChip label="Caveat" note="Because two starters are missing." />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByTestId("caveat-chip-note")).toHaveTextContent("Because two starters are missing.");
  });
});
