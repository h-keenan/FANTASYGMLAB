import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SimDraftGrid } from "./SimDraftGrid";

const teams = Array.from({ length: 4 }, (_, i) => ({ team_id: String(i + 1), name: `Team ${i + 1}`, is_you: i === 2 }));
const order = [1, 2].flatMap((round) => teams.map((t, i) => ({ round, pick_no: (round - 1) * 4 + i + 1, team_id: t.team_id })));
const draft = (pickNo: number) =>
  ({ order, status: "in_progress", pick_no: pickNo, round: 1, total_picks: 8, teams, picks: [], on_the_clock: null, your_roster: [], queue: [], your_pick_numbers: [3], picks_until_you: 0 }) as never;

describe("SimDraftGrid", () => {
  it("scrolls its box to the pick on the clock when it opens and when the clock moves", () => {
    const scrollTo = vi.fn();
    Element.prototype.scrollTo = scrollTo as never;
    const rect = (left: number, top: number) => ({ left, top, right: left + 100, bottom: top + 44, width: 100, height: 44, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
    const spy = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
      return this.hasAttribute("data-clock-cell") ? rect(500, 300) : rect(10, 20);
    });
    const view = render(<SimDraftGrid draft={draft(3)} teams={4} onOpen={() => undefined} />);
    expect(screen.getByTestId("draft-grid-scroll")).toBeInTheDocument();
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo.mock.calls[0][0]).toMatchObject({ left: 500 - 10 - 40 - 56, top: 300 - 20 - 60 });
    view.rerender(<SimDraftGrid draft={draft(4)} teams={4} onOpen={() => undefined} />);
    expect(scrollTo).toHaveBeenCalledTimes(2);
    view.rerender(<SimDraftGrid draft={draft(4)} teams={4} onOpen={() => undefined} />);
    expect(scrollTo).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });
});
