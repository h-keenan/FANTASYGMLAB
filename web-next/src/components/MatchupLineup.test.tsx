import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CompactSlotRow } from "./MatchupLineup";
import type { SlotComparison } from "@/lib/lineupSlots";
import { playerCardFromStarter, type PlayerCardSource } from "@/lib/playerCard";

const source: PlayerCardSource = {
  player_id: "9",
  name: "D. Samuel Sr.",
  position: "WR",
  team: "MIN",
  tier: "Core Starter",
  overall_rating: 80,
  game_status: "in_progress",
  game_started: true,
  actual_points: 5.7,
  projected_final: 11.2,
  game_progress: 0.4,
  game_opponent: "DET",
  game_is_home: true,
  projection: { status: "ok", point_estimate: 11.2, opponent: "DET" },
};

function trailingSlot(status: "in_progress" | "final"): SlotComparison {
  return {
    key: "WR-0",
    index: 0,
    slot: "WR",
    label: "WR1",
    leader: "opponent",
    margin: 4,
    mine: { kind: "player", card: playerCardFromStarter({ ...source, game_status: status }), source: {} },
    opponent: { kind: "none" },
  } as unknown as SlotComparison;
}

describe("CompactSlotRow live points", () => {
  // The row's design: the higher side is primary text, the lower side muted, live or not (lib/versusRow.ts versusLead).
  it("draws a trailing live player's real points big, muted, with the projected final in the small line", () => {
    render(<CompactSlotRow slot={trailingSlot("in_progress")} pulses={new Map()} open={false} onToggle={() => {}} />);
    expect((screen.getByText("5.7").closest("[data-testid='versus-score']") as HTMLElement).style.color).toBe("var(--color-text-muted)");
    expect(screen.getByTestId("compact-proj-final")).toHaveTextContent("proj 11.2");
  });

  it("draws a trailing player whose game is final muted too", () => {
    render(<CompactSlotRow slot={trailingSlot("final")} pulses={new Map()} open={false} onToggle={() => {}} />);
    expect((screen.getByText("5.7").closest("[data-testid='versus-score']") as HTMLElement).style.color).toBe("var(--color-text-muted)");
  });

  it("has no placeholder dash line, no Even word and no Close mark unless the row decides the matchup", () => {
    render(<CompactSlotRow slot={trailingSlot("final")} pulses={new Map()} open={false} onToggle={() => {}} />);
    expect(screen.queryByText("Even")).toBeNull();
    expect(screen.queryByTestId("slot-close")).toBeNull();
    expect(screen.queryByText("\u2014")).toBeNull();
  });

  it("marks only the deciding rows Close", () => {
    render(<CompactSlotRow slot={{ ...trailingSlot("final"), decides: true }} pulses={new Map()} open={false} onToggle={() => {}} />);
    expect(screen.getByTestId("slot-close")).toHaveTextContent("Close");
  });
});
