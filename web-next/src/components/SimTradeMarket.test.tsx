import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { SimTradeMarket } from "./SimTradeMarket";
import type { SimCtx } from "./SimGameParts";
import { SOLO_CAPS } from "@/lib/simSource";
import { api } from "@/lib/api";
import type { SimLeagueRosterTeam } from "@/lib/simGame";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, getSimBlock: vi.fn() } };
});
const mocked = api as unknown as Record<string, ReturnType<typeof vi.fn>>;

const ctx = { gameId: "g1", caps: SOLO_CAPS, tick: 0, game: { settings: { block_v: 1 } }, openTeam: vi.fn() } as unknown as SimCtx;
const teams = [{ team_id: "7", name: "Rival Rovers", is_you: false, needs: ["QB"], surplus: [], players: [], positions: [], strengths: [], top_assets: [] }] as unknown as SimLeagueRosterTeam[];

describe("Who is shopping", () => {
  beforeEach(() => vi.clearAllMocks());

  it("a failed block read says so quietly, keeps the roster chips, and Try again reads it again", async () => {
    mocked.getSimBlock.mockRejectedValueOnce(new Error("down")).mockResolvedValue({ ok: true, reason: "", enabled: true, mine: [], league: [{ team_id: "7", name: "Rival Rovers", stance: "balanced", looking_for: "RB", needs: ["QB"], items: [] }] });
    render(<SimTradeMarket ctx={ctx} teams={teams} onOffer={vi.fn()} />);
    expect(await screen.findByTestId("sim-block-read-failed")).toBeInTheDocument();
    expect(screen.getByText("Needs QB")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("sim-block-read-failed-retry"));
    expect(await screen.findByText("Needs RB")).toBeInTheDocument();
    expect(screen.queryByTestId("sim-block-read-failed")).toBeNull();
  });
});
