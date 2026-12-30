import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { RecapWeekView } from "./RecapWeekView";
import type { RecapResponse } from "@/lib/api";
import { api } from "@/lib/api";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, getLeagueRecap: vi.fn(), getLeagueTeamProfiles: vi.fn().mockResolvedValue({ ok: true, profiles: {} }) } };
});

const recapFor = (week: number): RecapResponse => ({
  ok: true,
  reason: "",
  max_completed_week: 5,
  my_roster_id: "1",
  recap: { recap_id: `r${week}`, league_id: "l", season: "2026", week, headline: `Week ${week} headline`, incomplete: false, empty_reason: "", stories: [] },
});
const get = api.getLeagueRecap as unknown as ReturnType<typeof vi.fn>;

describe("RecapWeekView week change", () => {
  beforeEach(() => vi.clearAllMocks());

  it("a week that fails to load (late) leaves the picker and the body on the week shown, with a Retry that works", async () => {
    let fail: (e: Error) => void = () => {};
    get.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    render(<RecapWeekView leagueId="l" leagueName="L" initial={recapFor(5)} onOpenHistory={() => undefined} />);
    expect(screen.getByText("Week 5 recap")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Recap week" }), { target: { value: "3" } });
    // While the answer is on its way the picker already names the week being loaded.
    expect(screen.getByRole("combobox", { name: "Recap week" })).toHaveValue("3");
    fail(new Error("offline"));
    expect(await screen.findByTestId("recap-week-failed")).toHaveTextContent("Couldn't load week 3. Showing week 5.");
    expect(screen.getByRole("combobox", { name: "Recap week" })).toHaveValue("5");
    expect(screen.getByText("Week 5 recap")).toBeInTheDocument();
    get.mockResolvedValueOnce(recapFor(3));
    fireEvent.click(screen.getByTestId("recap-week-failed-retry"));
    await waitFor(() => expect(screen.getByText("Week 3 recap")).toBeInTheDocument());
    expect(screen.queryByTestId("recap-week-failed")).toBeNull();
    expect(screen.getByRole("combobox", { name: "Recap week" })).toHaveValue("3");
  });

  it("an answer for some other week is a failed read, never shown under the picked week", async () => {
    get.mockResolvedValueOnce(recapFor(4));
    render(<RecapWeekView leagueId="l" leagueName="L" initial={recapFor(5)} onOpenHistory={() => undefined} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Recap week" }), { target: { value: "3" } });
    expect(await screen.findByTestId("recap-week-failed")).toBeInTheDocument();
    expect(screen.getByText("Week 5 recap")).toBeInTheDocument();
  });
});
