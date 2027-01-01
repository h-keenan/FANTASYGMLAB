import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { HeroCard } from "./HeroCard";
import { PhotoRow } from "./PhotoRow";
import { SegmentedControl } from "./SegmentedControl";
import { Tag } from "./Tag";
import { LargeTitle, SectionTitle } from "./TitleKit";

describe("batch-1 primitives", () => {
  it("Tag maps red-ish tones to amber", () => {
    render(<Tag label="Roster full" tone="danger" />);
    const tag = screen.getByTestId("tag");
    expect(tag).toHaveTextContent("Roster full");
    expect(tag.getAttribute("style")).toContain("--color-warning");
    expect(tag.getAttribute("style")).not.toContain("danger");
  });

  it("titles render sentence-case headings with no caps class", () => {
    render(
      <>
        <LargeTitle>My leagues</LargeTitle>
        <SectionTitle right={<span>2 more</span>}>All leagues</SectionTitle>
      </>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "My leagues" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "All leagues" }).className).not.toMatch(/uppercase/);
    expect(screen.getByText("2 more")).toBeInTheDocument();
  });

  it("PhotoRow shows long sub text in full, never clamped", () => {
    const long = "WR · TM · Best WR on the wire, fills a need at WR3 and is only #99 at the position, with a steady weekly role.";
    render(<PhotoRow title="A. Receiver" sub={long} subSecondary="Second line" trailingTag={{ label: "Top add", tone: "positive" }} />);
    const row = screen.getByTestId("photo-row");
    expect(row).toHaveTextContent(long);
    expect(row).toHaveTextContent("Second line");
    expect(row.innerHTML).not.toMatch(/line-clamp|truncate|text-ellipsis/);
    expect(screen.getByTestId("tag")).toHaveTextContent("Top add");
  });

  it("PhotoRow draws money green and other values white", () => {
    const { rerender } = render(<PhotoRow title="T. Runner" trailingValue="+150" trailingLabel="value edge" />);
    expect(screen.getByText("+150").getAttribute("style")).toContain("--color-text-primary");
    rerender(<PhotoRow title="T. Runner" trailingValue="$62" trailingMoney />);
    expect(screen.getByText("$62").getAttribute("style")).toContain("--color-success");
  });

  it("HeroCard shows stats, children and one primary action", () => {
    const onPrimary = vi.fn();
    render(
      <HeroCard kicker="Continue in" title="Your league" stats={[{ value: "4-2", label: "Record" }, { value: "$62", label: "FAAB left", money: true }]} primaryLabel="Open league" onPrimary={onPrimary}>
        <span>child</span>
      </HeroCard>,
    );
    expect(screen.getByTestId("hero-card")).toHaveTextContent("Your league");
    expect(screen.getByText("$62").getAttribute("style")).toContain("--color-success");
    expect(screen.getByText("child")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("hero-card-action"));
    expect(onPrimary).toHaveBeenCalledTimes(1);
  });

  it("SegmentedControl selects on click and arrow keys, and the pill respects reduced motion", () => {
    const onChange = vi.fn();
    render(<SegmentedControl options={[{ key: "a", label: "Leagues" }, { key: "b", label: "Exposure" }]} active="a" onChange={onChange} />);
    expect(screen.getByRole("tab", { name: "Leagues" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("tab", { name: "Exposure" }));
    expect(onChange).toHaveBeenLastCalledWith("b");
    fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("b");
    const pill = screen.getByTestId("segmented-control").querySelector("span[aria-hidden]") as HTMLElement;
    expect(pill.className).toContain("motion-reduce:transition-none");
  });

  it("SegmentedControl sizes to its labels: equal columns that grow to the longest label, and no label wraps", () => {
    render(<SegmentedControl options={[{ key: "a", label: "Last season" }, { key: "b", label: "This season" }]} active="a" onChange={() => {}} />);
    const track = screen.getByRole("tablist");
    expect(track.className).toContain("auto-cols-fr");
    expect(track.className).not.toMatch(/\bw-\d|\bflex\b/);
    for (const tab of screen.getAllByRole("tab")) expect(tab.className).toContain("whitespace-nowrap");
  });
});
