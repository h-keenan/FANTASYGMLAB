import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { SimHomeResponse } from "@/lib/simGame";
import { SOLO_CAPS } from "@/lib/simSource";

const apiMock = vi.hoisted(() => ({ getSimHome: vi.fn(), getSimLeague: vi.fn(), getSimGamePlayers: vi.fn() }));
vi.mock("@/lib/api", () => ({ api: apiMock }));
vi.mock("@/components/SimGameParts", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/components/SimGameParts")>()), useSimWide: () => true }));
vi.mock("@/components/SimRealism", () => ({ SimRealismBanner: () => <p data-testid="realism-banner" /> }));

import { SimHomeTab } from "./SimGameHome";

const HOME = {
  ok: true, reason: "", week: 4, phase: "regular_season", matchup: null,
  checklist: [],
  inbox: { count: 1, open: true, items: [] },
  standings: { rows: [{ rank: 1, team_id: "7", name: "Rivals", is_you: false, wins: 2, losses: 1, ties: 0, pf: 340, pa: 300, streak: "W2" }], cut_line: null },
  league: { recent: [], spotlight: null },
  achievements: { items: [], counts: {} },
} as unknown as SimHomeResponse;

function ctxFor(kind: "solo" | "league") {
  return {
    gameId: kind === "league" ? "league:L1" : "g1",
    game: { id: "g1", status: "in_season", week: 4, phase: "regular_season", settings: { start_year: 2027 }, you: { team_id: "3", name: "My Team" } },
    caps: { ...SOLO_CAPS, kind },
    tick: 0, notify: vi.fn(), bump: vi.fn(), openPlayer: vi.fn(), openTeam: vi.fn(), openPick: vi.fn(), call: vi.fn(), setGame: vi.fn(), reloadGame: vi.fn(), preview: null,
  } as never;
}

beforeEach(() => {
  apiMock.getSimHome.mockResolvedValue(HOME);
  apiMock.getSimLeague.mockResolvedValue({ ok: true, reason: "", teams: [], standings: [] });
  apiMock.getSimGamePlayers.mockResolvedValue({ queued_claims: [] });
});

describe("the solo Home inside a shared league", () => {
  it("is one column from 1440px and leaves out what a league has no use for", async () => {
    render(<SimHomeTab ctx={ctxFor("league")} setClaims={vi.fn()} onTab={vi.fn()} />);
    const page = await screen.findByTestId("sim-home");
    expect(page.className).toContain("lg:max-[1439px]:grid-cols-2");
    expect(page.className).not.toMatch(/lg:grid( |$)/);
    expect(screen.queryByTestId("realism-banner")).toBeNull();
    expect(screen.queryByText("Open Trades")).toBeNull();
    expect(screen.queryByText("Full standings")).toBeNull();
  });

  it("keeps its two columns and every card in the solo game", async () => {
    render(<SimHomeTab ctx={ctxFor("solo")} setClaims={vi.fn()} onTab={vi.fn()} />);
    const page = await screen.findByTestId("sim-home");
    expect(page.className).toMatch(/lg:grid-cols-2/);
    expect(screen.getByTestId("realism-banner")).toBeInTheDocument();
  });
});
