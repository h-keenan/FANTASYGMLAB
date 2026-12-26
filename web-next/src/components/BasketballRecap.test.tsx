import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BasketballRecap } from "./BasketballRecap";
import { api } from "@/lib/api";
import { game, pick, week } from "@/lib/basketballFixtures";

vi.hoisted(() => {
  process.env.TZ = "America/New_York";
});
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<typeof import("@/lib/analytics")>()), trackUse: vi.fn() }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, basketball: { getWeek: vi.fn() } } };
});

const getWeek = () => (api.basketball as unknown as { getWeek: ReturnType<typeof vi.fn> }).getWeek;
const settled = (id: string, name: string, points: number, over = {}) =>
  pick(id, name, { state: "settled", can_change: false, points, game: game(`${id}-g`, "2027-01-07T11:00:00Z", { is_home: true, opponent_team_id: "CHI" }), ...over });

describe("BasketballRecap", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows nothing but the unavailable state when the flag is off", async () => {
    getWeek().mockResolvedValue({ ok: false, reason: "not_available" });
    render(<BasketballRecap />);
    expect(await screen.findByText("Basketball is not available yet")).toBeInTheDocument();
    expect(screen.queryByTestId("basketball-recap-row")).toBeNull();
  });

  it("draws the total, the average, a row per settled pick with the tags, the lesson and a Share button", async () => {
    getWeek().mockResolvedValue(
      week([
        settled("a", "Marcus Vell", 48.2),
        settled("b", "Dario Tesfaye", 25.3, { reopened: true }),
        pick("c", "Still Open"),
      ]),
    );
    render(<BasketballRecap />);
    expect(await screen.findByTestId("basketball-recap-total")).toHaveTextContent("73.5");
    expect(screen.getByText("points from 2 picks")).toBeInTheDocument();
    expect(screen.getByTestId("basketball-recap-average")).toHaveTextContent("Average pick: 36.8 points.");
    const rows = screen.getAllByTestId("basketball-recap-row");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("Best pick")).toBeInTheDocument();
    expect(within(rows[1]).getByText("Re-picked")).toBeInTheDocument();
    expect(screen.getByTestId("basketball-recap-lesson")).toHaveTextContent("One lesson");
    expect(screen.getByRole("button", { name: /Share your week/ })).toBeInTheDocument();
  });

  it("says the recap is not ready while no pick has settled", async () => {
    getWeek().mockResolvedValue(week([pick("a", "Open One")]));
    render(<BasketballRecap />);
    expect(await screen.findByText("Your recap is not ready yet")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Share your week/ })).toBeNull();
  });
});
