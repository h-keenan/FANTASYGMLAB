import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PickRow } from "@/components/PickRow";
import { InjuryTimingNote } from "@/components/ui/InjuryTimingNote";
import { LineupModelSurface } from "@/components/ui/LineupModelSurface";
import { NeedsRoomsModule } from "@/components/ui/NeedsRoomsModule";

const LINE = { player_id: "p1", estimated_weeks_out: 6, estimated_weeks_low: 4, estimated_weeks_high: 8, season_ending: false, listed_value: 1100, healthy_value: 1450, availability_cost: 350 };

describe("InjuryTimingNote", () => {
  it("shows the OUT chip and a down Delta, with the healthy value one tap away", () => {
    render(<InjuryTimingNote line={LINE} />);
    expect(screen.getByTestId("injury-weeks")).toHaveTextContent("OUT ~4-8 wk");
    expect(screen.getByTestId("injury-cost")).toHaveAttribute("data-delta", "down");
    expect(screen.getByTestId("injury-cost")).toHaveTextContent("−350");
    expect(screen.queryByTestId("injury-healthy-note")).toBeNull();
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByTestId("injury-healthy-note")).toHaveTextContent("1,450 if healthy");
  });
  it("hides when the server sent no timing and no cost", () => {
    const { container } = render(<InjuryTimingNote line={{ player_id: "x" }} />);
    expect(container).toBeEmptyDOMElement();
  });
  it("shows only the chip when nothing was priced", () => {
    render(<InjuryTimingNote line={{ ...LINE, availability_cost: 0, healthy_value: 1100 }} />);
    expect(screen.getByTestId("injury-weeks")).toBeInTheDocument();
    expect(screen.queryByTestId("injury-cost")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("LineupModelSurface", () => {
  const model = {
    points: { per_week_delta: -1.2 },
    worst_position: "TE",
    pickup: { name: "Free Agent", points_recovered_ros: 3.1 },
    win_now_delta: 120,
    future_delta: -80,
  };
  it("renders weakest spot, per-week change, pickup and the win-now / future split", () => {
    render(<LineupModelSurface model={model} />);
    expect(screen.getByTestId("lineup-worst")).toHaveTextContent("Weakest spot after: TE");
    expect(screen.getByTestId("lineup-per-week")).toHaveAttribute("data-delta", "down");
    expect(screen.getByTestId("lineup-pickup")).toHaveTextContent("Waiver pickup Free Agent recovers");
    expect(screen.getByTestId("lineup-pickup-delta")).toHaveAttribute("data-delta", "up");
    expect(screen.getByTestId("lineup-split-now")).toHaveAttribute("data-delta", "up");
    expect(screen.getByTestId("lineup-split-future")).toHaveAttribute("data-delta", "down");
  });
  it("hides every piece the server left null", () => {
    const { container } = render(<LineupModelSurface model={{ worst_position: null, pickup: null, points: {}, win_now_delta: 0, future_delta: 0 }} />);
    expect(container).toBeEmptyDOMElement();
    render(<LineupModelSurface model={{ worst_position: "RB" }} />);
    expect(screen.getByTestId("lineup-worst")).toBeInTheDocument();
    expect(screen.queryByTestId("lineup-pickup")).toBeNull();
    expect(screen.queryByTestId("lineup-split")).toBeNull();
  });
});

describe("PickRow valuation", () => {
  const pick = { score: 1240, base_score: 1500, future_discount: 0.83, class_strength_multiplier: 1.05, early_probability: 0.5, mid_probability: 0.3, late_probability: 0.2, projected_slot_percentile: 0.72, projection_confidence: 0.62 };
  it("taps open the three-segment bar, slot percentile and the value formula", () => {
    render(<PickRow round={1} label="2027 Round 1" value={1240} valuation={pick} />);
    expect(screen.queryByTestId("pick-valuation")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /show valuation/i }));
    expect(screen.getByTestId("pick-buckets").children).toHaveLength(3);
    expect(screen.getByTestId("pick-slot")).toHaveTextContent("Slot percentile 72");
    expect(screen.getByTestId("pick-formula")).toHaveTextContent("Value 1,240 = base 1,500 × 0.83 future discount × 1.05 class strength");
  });
  it("is a plain row (no button) with no valuation fields", () => {
    render(<PickRow round={1} label="2027 Round 1" value={1240} valuation={{ score: 1240 }} />);
    expect(screen.queryByRole("button")).toBeNull();
    render(<PickRow round={2} label="Round 2" />);
    expect(screen.queryByTestId("pick-row-expandable")).toBeNull();
  });
});

describe("NeedsRoomsModule", () => {
  const model = {
    weakest_position: "WR",
    no_need: false,
    positions: [
      {
        position: "WR",
        weakest_slot: { slot: "WR2", rank: 9, of: 12, pct: 0.73 },
        slot_ranks: [{ slot: "WR1", rank: 3, of: 12 }, { slot: "WR2", rank: 9, of: 12 }],
        depth_short: 1,
        aging_starters: ["Old Guy"],
        future_gap: true,
      },
    ],
  };
  it("shows two chips on the row and the rest plus slot ranks on tap", () => {
    render(<NeedsRoomsModule model={model} />);
    fireEvent.click(screen.getByRole("button", { name: /Roster needs/i }));
    const row = screen.getByTestId("needs-room-WR");
    expect(row.querySelectorAll("[data-testid='surface-chip']")).toHaveLength(2);
    expect(screen.queryByTestId("needs-slot-line")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /WR need details/i }));
    expect(screen.getByTestId("needs-slot-line")).toHaveTextContent("WR1 ranks 3rd of 12");
  });
  it("renders nothing without a model", () => {
    const { container } = render(<NeedsRoomsModule model={null} />);
    expect(container).toBeEmptyDOMElement();
  });
  it("headlines no_need", () => {
    render(<NeedsRoomsModule model={{ no_need: true, positions: [] }} />);
    expect(screen.getByRole("button", { name: /No glaring needs/i })).toBeInTheDocument();
  });
});
