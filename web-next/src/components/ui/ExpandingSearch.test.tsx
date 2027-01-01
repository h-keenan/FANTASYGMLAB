import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";

import { ExpandingSearch } from "@/components/ui/ExpandingSearch";

function Harness() {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  return <ExpandingSearch value={value} onChange={setValue} open={open} onOpenChange={setOpen} />;
}

describe("ExpandingSearch focus", () => {
  it("puts focus in the field when opened and back on the search button when closed", () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId("search-open"));
    expect(screen.getByRole("textbox", { name: "Search" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByTestId("search-open")).toHaveFocus();
  });

  it("Escape closes it the same way", () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId("search-open"));
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Search" }), { key: "Escape" });
    expect(screen.queryByTestId("search-expanded")).toBeNull();
    expect(screen.getByTestId("search-open")).toHaveFocus();
  });
});
