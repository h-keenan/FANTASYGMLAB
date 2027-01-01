import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ValueTable } from "./ValueTable";
import type { PublicPlayer } from "@/lib/seo/publicValues";

const player = { player_id: "1", name: "Test Player", position: "QB", team: "BUF", age: 30, score: 9000, trend: "Stable" } as unknown as PublicPlayer;

describe("ValueTable", () => {
  it("shows the trend as one glyph with an accessible label, not words that wrap the row", () => {
    const { container } = render(<ValueTable rows={[{ rank: 1, player, slug: null }]} valueHeader="Value" caption="x" />);
    expect(container.textContent).not.toContain("trend stable");
    expect(screen.getByRole("img", { name: "Workload trend: stable" }).textContent).toBe("→");
  });

  const many = Array.from({ length: 30 }, (_, i) => ({ rank: i + 1, player: { ...player, player_id: String(i + 1), name: `Player ${i + 1}` } as PublicPlayer, slug: `player-${i + 1}` }));

  it("folds rows past initialRows behind Show all players, with every row still in the HTML and reachable by #p-<slug>", () => {
    const { container } = render(<ValueTable rows={many} valueHeader="Value" caption="x" initialRows={25} />);
    const more = screen.getByTestId("value-table-more");
    expect(more.tagName).toBe("DETAILS");
    expect(more).not.toHaveAttribute("open");
    expect(more).toHaveTextContent("Show all players (5 more)");
    expect(container.querySelectorAll("tbody tr")).toHaveLength(30);
    expect(more.querySelectorAll("tbody tr")).toHaveLength(5);
    expect(container.querySelector("#p-player-30")).not.toBeNull();
    expect(container.querySelector('a[href="/dynasty-players/player-30"]')).not.toBeNull();
  });

  it("does not fold a table that fits", () => {
    render(<ValueTable rows={many.slice(0, 10)} valueHeader="Value" caption="x" initialRows={25} />);
    expect(screen.queryByTestId("value-table-more")).toBeNull();
  });
});
