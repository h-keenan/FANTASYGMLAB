import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SimStandingsList } from "@/components/SimGameLeague";
import { SimTeamOpenContext } from "@/components/SimGameParts";
import type { SimStandingRow } from "@/lib/simGame";

const row = (rank: number, id: string, over: Partial<SimStandingRow> = {}): SimStandingRow => ({ rank, team_id: id, name: `Team ${id}`, is_you: false, wins: 3, losses: 2, ties: 0, pf: 500, pa: 480, streak: "W1", ...over });

describe("League standings on the kit", () => {
  it("is one kit row per team; the whole row opens the team and the cut line sits under the last playoff team", () => {
    const open = vi.fn();
    render(
      <SimTeamOpenContext.Provider value={open}>
        <SimStandingsList rows={[row(1, "a"), row(2, "me", { is_you: true }), row(3, "c")]} playoffTeams={2} />
      </SimTeamOpenContext.Provider>,
    );
    const rows = screen.getAllByTestId("league-standing-row");
    expect(rows).toHaveLength(3);
    expect(rows[1].getAttribute("style")).toContain("dashed");
    expect(rows[2].getAttribute("style") ?? "").not.toContain("dashed");
    fireEvent.click(screen.getByRole("button", { name: /Team me \(you\), rank 2/ }));
    expect(open).toHaveBeenCalledWith("me");
    expect(rows[0]).toHaveTextContent("500.0 PF");
  });
});
