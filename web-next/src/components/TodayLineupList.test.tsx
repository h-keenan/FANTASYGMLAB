import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { TodayLineupList } from "./TodayLineupList";
import type { DayLineupRow } from "@/lib/todayDay";

const openPlayer = vi.fn();
vi.mock("@/context/PlayerQuickViewContext", () => ({ usePlayerQuickView: () => ({ openPlayer }) }));

const row = (over: Partial<DayLineupRow>): DayLineupRow =>
  ({ key: "k", playerId: "p1", name: "Sam Starter", position: "WR", team: "KC", slot: "WR1", injury: null, sub: "Sun 1:00", value: "12.3", valueKind: "projected", ...over }) as DayLineupRow;

describe("TodayLineupList", () => {
  it("a lineup row is one focusable button that opens the player; a slot with no player is plain text", () => {
    render(<TodayLineupList rows={[row({}), row({ key: "k2", playerId: null, name: "Open slot" })]} />);
    const open = screen.getByRole("button", { name: "Open Sam Starter" });
    fireEvent.click(open);
    expect(openPlayer).toHaveBeenCalledWith(expect.objectContaining({ player_id: "p1", name: "Sam Starter" }));
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
});
