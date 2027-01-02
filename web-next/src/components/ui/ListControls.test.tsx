import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { ListEmpty, ListSummary, ListToolbar, ShowMoreButton } from "@/components/ui/ListControls";
import type { FilterGroup, FilterValues } from "@/lib/filterSheet";

const GROUPS: FilterGroup[] = [
  { id: "age", label: "Age", anyValue: "", options: [{ value: "", label: "Any" }, { value: "u25", label: "Under 25" }] },
  { id: "pool", label: "Pool", anyValue: "", options: [{ value: "", label: "Any" }, { value: "fa", label: "Free agents" }] },
];
const POSITIONS = ["All", "QB", "RB"].map((p) => ({ label: p, value: p }));

function Harness() {
  const [search, setSearch] = useState("");
  const [values, setValues] = useState<FilterValues>({ age: ["u25"], pool: ["fa"] });
  const [pos, setPos] = useState("RB");
  return (
    <ListToolbar
      search={{ value: search, onChange: setSearch, label: "Search players or NFL teams" }}
      filters={{ groups: GROUPS, values, onApply: setValues }}
      position={{ options: POSITIONS, active: pos, onChange: setPos }}
    />
  );
}

describe("ListToolbar", () => {
  it("is a search pill with a round Filters button, one position control and chips for what is on", () => {
    render(<Harness />);
    const search = screen.getByRole("textbox", { name: "Search players or NFL teams" });
    expect(search).toHaveAttribute("placeholder", "Search players");
    expect(screen.getByRole("button", { name: "Filters, 2 on" })).toBeInTheDocument();
    expect(screen.getByRole("tablist", { name: "Position" })).toBeInTheDocument();
    const chips = screen.getByLabelText("Active filters");
    expect(within(chips).getByText("Under 25")).toBeInTheDocument();
    expect(within(chips).getByText("Free agents")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove Age filter: Under 25" }));
    expect(screen.getByRole("button", { name: "Filters, 1 on" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    expect(screen.queryByTestId("filter-chips")).toBeNull();
    expect(screen.getByRole("button", { name: "Filters" })).toHaveFocus();
  });

  it("leaves the Filters button out where the page has no extra filters, and never repeats the position as a chip", () => {
    render(<ListToolbar search={{ value: "", onChange: () => {} }} position={{ options: POSITIONS, active: "QB", onChange: () => {} }} />);
    expect(screen.queryByRole("button", { name: /Filters/ })).toBeNull();
    expect(screen.queryByTestId("filter-chips")).toBeNull();
  });

  it("leaves a group out of the chips when its own control shows it", () => {
    const groups: FilterGroup[] = [{ id: "position", label: "Position", anyValue: "All", options: [{ value: "All", label: "All" }, { value: "RB", label: "RB" }] }];
    render(<ListToolbar search={{ value: "", onChange: () => {} }} filters={{ groups, values: { position: ["RB"] }, onApply: () => {} }} chipExcludeGroupIds={["position"]} />);
    expect(screen.getByRole("button", { name: "Filters, 1 on" })).toBeInTheDocument();
    expect(screen.queryByTestId("filter-chips")).toBeNull();
  });
});

describe("ListSummary, ShowMoreButton and ListEmpty", () => {
  it("says the count politely with the position noun, and offers the sort on the right", () => {
    const onChange = vi.fn();
    render(<ListSummary<string> count={18} position="RB" sort={{ value: "a", options: [{ value: "a", label: "Best first" }, { value: "b", label: "Age" }, { value: "c", label: "Name" }, { value: "d", label: "Team" }, { value: "e", label: "Rank" }], onChange }} />);
    expect(screen.getByText("18 running backs")).toHaveAttribute("aria-live", "polite");
    fireEvent.change(screen.getByRole("combobox", { name: "Sort" }), { target: { value: "b" } });
    expect(onChange).toHaveBeenCalledWith("b");
  });

  it("shows no count it does not know", () => {
    render(<ListSummary<string> count={null} />);
    expect(screen.getByTestId("list-summary")).toHaveTextContent("");
  });

  it("show more carries the real number and is gone when nothing is left", () => {
    const onShowMore = vi.fn();
    const { rerender } = render(<ShowMoreButton pageSize={25} remaining={190} onShowMore={onShowMore} />);
    fireEvent.click(screen.getByRole("button", { name: "Show 25 more" }));
    expect(onShowMore).toHaveBeenCalledTimes(1);
    rerender(<ShowMoreButton pageSize={25} remaining={7} onShowMore={onShowMore} />);
    expect(screen.getByRole("button", { name: "Show 7 more" })).toBeInTheDocument();
    rerender(<ShowMoreButton pageSize={25} remaining={0} onShowMore={onShowMore} />);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says why nothing was found and its button works", () => {
    const onClearSearch = vi.fn();
    const onClearFilters = vi.fn();
    const { rerender } = render(<ListEmpty query="Rivrs" position="RB" filtersOn={2} onClearSearch={onClearSearch} onClearFilters={onClearFilters} />);
    expect(screen.getByText("No running backs named “Rivrs”")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(onClearFilters).toHaveBeenCalledTimes(1);
    rerender(<ListEmpty query="Rivrs" filtersOn={0} onClearSearch={onClearSearch} onClearFilters={onClearFilters} />);
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(onClearSearch).toHaveBeenCalledTimes(1);
    rerender(<ListEmpty query="" filtersOn={1} onClearSearch={onClearSearch} onClearFilters={onClearFilters} />);
    expect(screen.getByText("No players match these filters")).toBeInTheDocument();
  });
});
