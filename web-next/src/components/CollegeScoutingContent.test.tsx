import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { CollegeScoutingContent } from "./CollegeScoutingContent";
import type { CollegeProspect, CollegeProspectsResponse } from "@/lib/api";
import { api } from "@/lib/api";

vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return {
    ...actual,
    api: {
      ...actual.api,
      addProspectToWatchlist: vi.fn().mockResolvedValue({ ok: true, reason: "" }),
      removeProspectFromWatchlist: vi.fn().mockResolvedValue({ ok: true, reason: "" }),
      submitScoutingReport: vi.fn().mockResolvedValue({ ok: true, reason: "" }),
      deleteScoutingReport: vi.fn().mockResolvedValue({ ok: true, reason: "" }),
      getCollegeProspects: vi.fn().mockResolvedValue({ ok: true, prospects: [], total: 0, total_all: 907, catalog_available: true, reason: "" }),
      getProspectProfile: vi.fn().mockResolvedValue({ ok: true, seasons: [], weekly: null, advanced: null, recruiting: null, adp: null, bio: {} }),
      getMe: vi.fn().mockResolvedValue({ user: { entitlement: "premium", profile_status: "ok" } }),
    },
  };
});

function prospect(overrides: Partial<CollegeProspect>): CollegeProspect {
  return {
    id: "pr1",
    name: "Test Prospect",
    position: "WR",
    school: "Ole Miss",
    draft_year: 2026,
    aggregate: { avg_grade: null, scout_count: 0, avg_round_projection: null },
    my_report: null,
    on_watchlist: false,
    ...overrides,
  };
}

function response(prospects: CollegeProspect[], overrides: Partial<CollegeProspectsResponse> = {}): CollegeProspectsResponse {
  return { ok: true, prospects, catalog_available: true, reason: "", ...overrides };
}

describe("CollegeScoutingContent", () => {
  beforeEach(() => {
    vi.mocked(api.getCollegeProspects).mockReset();
    vi.mocked(api.getCollegeProspects).mockResolvedValue({ ok: true, prospects: [], total: 0, total_all: 907, catalog_available: true, reason: "" });
  });

  it("renders a prospect's identity, class, position stats and the projected score", () => {
    const data = response(
      [
        prospect({
          name: "Joe Calloway",
          position: "QB",
          school: "Ohio State",
          draft_year: 2027,
          class_year: 3,
          last_season: { season: 2026, passing: { yds: 3412, td: 28, pct: 67.1 } },
          projected_rating: { value: 82, projected: true, label: "Projected", basis: "college_production", confidence: "medium", components: {}, formula_version: 1 },
          aggregate: { avg_grade: 4.2, scout_count: 5, avg_round_projection: 1.4 },
        }),
      ],
      { total: 1, total_all: 907 },
    );
    render(<CollegeScoutingContent data={data} />);

    expect(screen.getByRole("heading", { name: "College Scouting" })).toBeInTheDocument();
    // "J. Surname", never an ellipsis.
    expect(screen.getByText("J. Calloway")).toBeInTheDocument();
    expect(screen.getByText("Ohio State · Jr, 2027")).toBeInTheDocument();
    const columns = screen.getByTestId("prospect-stat-columns");
    expect(columns).toHaveTextContent("3,412");
    expect(columns).toHaveTextContent("Pass yds");
    expect(columns).toHaveTextContent("28");
    expect(columns).toHaveTextContent("67.1");
    expect(screen.getByTestId("prospect-projected-rating")).toHaveTextContent("82");
    expect(screen.getByTestId("prospect-projected-rating")).toHaveTextContent("Projected");
    expect(screen.getByTestId("prospect-projected-rating")).toHaveTextContent("medium confidence");
    expect(screen.getByText("Scouted by 5")).toBeInTheDocument();
    expect(screen.getByTestId("prospect-showing")).toHaveTextContent("Showing 1 of 1 · sorted by Projected score");
  });

  it("shows no 'Scouted by' tag and an honest no-stats row for a prospect with no reports and no stats", () => {
    render(<CollegeScoutingContent data={response([prospect({})])} />);

    expect(screen.queryByText(/Scouted by/)).not.toBeInTheDocument();
    // Nobody has stats: one note for the list, nothing repeated on the card.
    expect(screen.getByTestId("prospect-no-stats-note")).toHaveTextContent("No stats yet. Stats appear after a prospect's first season.");
    expect(screen.queryByTestId("prospect-no-stats")).not.toBeInTheDocument();
    expect(screen.queryByTestId("prospect-projected-rating")).not.toBeInTheDocument();
  });

  it("keeps the per-card no-stats line when only some prospects have no stats", () => {
    const withStats = prospect({ id: "pr5", name: "Has Stats", last_season: { season: 2025, games: 12, passing_yards: 3000 } as never, projected_rating: { value: 81, confidence: "medium" } as never });
    render(<CollegeScoutingContent data={response([prospect({}), withStats])} />);
    expect(screen.queryByTestId("prospect-no-stats-note")).not.toBeInTheDocument();
    expect(screen.getAllByTestId("prospect-no-stats")).toHaveLength(1);
  });

  it("asks the server to search, filter by position and sort, and shows the new total", async () => {
    vi.mocked(api.getCollegeProspects).mockResolvedValue({ ok: true, prospects: [prospect({ id: "pr2", name: "Dee Okafor", position: "WR" })], total: 1, total_all: 907, catalog_available: true, reason: "" });
    render(<CollegeScoutingContent data={response([prospect({}), prospect({ id: "pr9", name: "Other One" })], { total: 907, total_all: 907 })} />);

    fireEvent.change(screen.getByLabelText("Search prospects by name or school"), { target: { value: "okafor" } });
    await waitFor(() => expect(api.getCollegeProspects).toHaveBeenCalledWith(expect.objectContaining({ q: "okafor", position: "All", sort: "projected" })));
    expect(await screen.findByText("D. Okafor")).toBeInTheDocument();
    expect(screen.getByTestId("prospect-showing")).toHaveTextContent("Showing 1 of 1");

    // One Filters button (position and sort live in its sheet), committed with Apply.
    fireEvent.click(screen.getByRole("button", { name: /Filters/ }));
    fireEvent.click(await screen.findByRole("radio", { name: "WR" }));
    fireEvent.click(screen.getByRole("radio", { name: "Touchdowns" }));
    fireEvent.click(screen.getByRole("button", { name: /Show|Apply/ }));
    await waitFor(() => expect(api.getCollegeProspects).toHaveBeenCalledWith(expect.objectContaining({ position: "WR", sort: "td" })));
  });

  it("keeps the first screen short: one search and Filters row, the explainer closed until asked for, and no WR/TE chips cut off", () => {
    render(<CollegeScoutingContent data={response([prospect({})])} />);
    expect(screen.queryByTestId("prospect-explainer")).not.toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "WR" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "What is the projected score?" }));
    expect(screen.getByTestId("prospect-explainer")).toBeInTheDocument();
  });

  it("offers Show more while the server has more rows than are loaded", async () => {
    vi.mocked(api.getCollegeProspects).mockResolvedValue({ ok: true, prospects: [prospect({ id: "pr2", name: "Next Page" })], total: 2, total_all: 2, catalog_available: true, reason: "" });
    render(<CollegeScoutingContent data={response([prospect({})], { total: 2, total_all: 2 })} />);

    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    await waitFor(() => expect(api.getCollegeProspects).toHaveBeenCalledWith(expect.objectContaining({ offset: 1 })));
    expect(await screen.findByText("N. Page")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Show more" })).not.toBeInTheDocument();
  });

  it("keeps the loaded rows when Show more fails and asks for the same page again", async () => {
    vi.mocked(api.getCollegeProspects)
      .mockRejectedValueOnce(new Error("blip"))
      .mockResolvedValue({ ok: true, prospects: [prospect({ id: "pr2", name: "Next Page" })], total: 2, total_all: 2, catalog_available: true, reason: "" });
    render(<CollegeScoutingContent data={response([prospect({})], { total: 2, total_all: 2 })} />);

    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByText("Couldn't load more prospects.")).toBeInTheDocument();
    expect(screen.getByText("T. Prospect")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(await screen.findByText("N. Page")).toBeInTheDocument();
    expect(api.getCollegeProspects).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 1 }));
  });

  it("says why a follow was put back, and sends one write at a time", async () => {
    let finish: (value: { ok: boolean; reason: string }) => void = () => {};
    vi.mocked(api.addProspectToWatchlist).mockReset();
    vi.mocked(api.addProspectToWatchlist).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    render(<CollegeScoutingContent data={response([prospect({})])} />);

    const star = screen.getByRole("button", { name: /^Follow / });
    fireEvent.click(star);
    fireEvent.click(screen.getByRole("button", { name: /^Follow /, pressed: true }));
    expect(api.addProspectToWatchlist).toHaveBeenCalledTimes(1);
    expect(api.removeProspectFromWatchlist).not.toHaveBeenCalled();

    finish({ ok: false, reason: "premium_required" });
    expect(await screen.findByText("Following prospects is part of Pro.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Follow /, pressed: false })).toBeInTheDocument();
  });

  it("pauses following and grading, and says so, when the person's own lists could not be read", async () => {
    vi.mocked(api.getCollegeProspects).mockResolvedValue({ ok: true, prospects: [prospect({})], total: 1, total_all: 1, catalog_available: true, reason: "" });
    render(<CollegeScoutingContent data={response([prospect({})], { own_lists_available: false })} />);

    expect(screen.getByText(/Couldn't read your followed prospects and grades/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Follow / })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    await waitFor(() => expect(screen.queryByText(/Couldn't read your followed prospects and grades/)).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: /^Follow /, pressed: false })).toBeInTheDocument();
  });

  it("hides Follow and Following for a free viewer: the list is free, following is Pro", () => {
    render(<CollegeScoutingContent data={response([prospect({})], { is_premium: false })} />);

    expect(screen.queryByRole("button", { name: /^Follow / })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Filters/ }));
    expect(screen.queryByRole("radio", { name: "Following" })).not.toBeInTheDocument();
    expect(screen.getByText("Test Prospect".replace("Test", "T."))).toBeInTheDocument();
  });

  it("shows the caller's own grade when they've already scouted this prospect", () => {
    const data = response([
      prospect({ my_report: { grade: 4, round_projection: 2, note: "Good hands" } }),
    ]);
    render(<CollegeScoutingContent data={data} />);

    expect(screen.getByText("Your grade: 4/5")).toBeInTheDocument();
  });

  it("shows the empty catalog state when there are no prospects but the catalog is reachable", () => {
    render(<CollegeScoutingContent data={response([])} />);

    expect(screen.getByText("No prospects yet")).toBeInTheDocument();
    expect(screen.getByText("Check back soon: the prospect pool is still growing.")).toBeInTheDocument();
  });

  it("shows the unreachable-catalog state when catalog_available is false", () => {
    render(<CollegeScoutingContent data={response([], { catalog_available: false })} />);

    expect(screen.getByText("College Scouting isn't available right now")).toBeInTheDocument();
  });

  it("filters to Following through the server and shows its own empty state", async () => {
    const data = response([prospect({ name: "Not Followed", on_watchlist: false })]);
    render(<CollegeScoutingContent data={data} />);

    // Following is a group in the Filters sheet, counted on the button.
    fireEvent.click(screen.getByRole("button", { name: /Filters/ }));
    fireEvent.click(await screen.findByRole("radio", { name: "Following" }));
    fireEvent.click(screen.getByRole("button", { name: /Show|Apply/ }));

    await waitFor(() => expect(api.getCollegeProspects).toHaveBeenCalledWith(expect.objectContaining({ watchlist: true })));
    expect(await screen.findByText("No prospects followed yet")).toBeInTheDocument();
    expect(screen.queryByText("N. Followed")).not.toBeInTheDocument();
  });

  it("calls addProspectToWatchlist and marks the star as followed when it is pressed", () => {
    const data = response([prospect({ name: "Follow Me", on_watchlist: false })]);
    render(<CollegeScoutingContent data={data} />);

    fireEvent.click(screen.getByRole("button", { name: /^Follow / }));

    expect(api.addProspectToWatchlist).toHaveBeenCalledWith("pr1");
    expect(screen.getByRole("button", { name: /^Follow /, pressed: true })).toBeInTheDocument();
  });

  it("submits a grade through the expanded form and shows the saved confirmation", async () => {
    const data = response([prospect({ name: "Grade Me" })]);
    render(<CollegeScoutingContent data={data} />);

    fireEvent.click(screen.getByRole("button", { name: "Scout Grade Me" }));
    await screen.findByTestId("prospect-report-form");
    fireEvent.click(screen.getByRole("tab", { name: "4" }));
    fireEvent.click(screen.getByRole("button", { name: "Submit grade" }));

    expect(api.submitScoutingReport).toHaveBeenCalledWith("pr1", {
      grade: 4,
      round_projection: null,
      note: "",
      anonymous: true,
    });
    expect(await screen.findByText("Saved: thanks for scouting.")).toBeInTheDocument();
  });

  it("warns instead of saving when Submit is pressed with no grade chosen", async () => {
    const data = response([prospect({ name: "No Grade Yet" })]);
    render(<CollegeScoutingContent data={data} />);

    fireEvent.click(screen.getByRole("button", { name: "Scout No Grade Yet" }));
    await screen.findByTestId("prospect-report-form");
    const submit = screen.getByRole("button", { name: "Submit grade" });
    expect(submit).toBeDisabled();
    expect(api.submitScoutingReport).not.toHaveBeenCalled();
  });

  it("calls deleteScoutingReport when Remove my report is pressed", async () => {
    const data = response([
      prospect({ name: "Remove Me", my_report: { grade: 3, round_projection: null, note: "" } }),
    ]);
    render(<CollegeScoutingContent data={data} />);

    fireEvent.click(screen.getByRole("button", { name: "Edit your grade: Remove Me" }));
    await screen.findByTestId("prospect-report-form");
    fireEvent.click(screen.getByRole("button", { name: "Remove my report" }));
    expect(api.deleteScoutingReport).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove" }));

    expect(api.deleteScoutingReport).toHaveBeenCalledWith("pr1");
  });

  it("opens the shared player sheet with Overview, Stats and Profile tabs when a prospect is tapped", async () => {
    render(<CollegeScoutingContent data={response([prospect({ name: "Sheet Me", position: "QB", school: "Texas", draft_year: 2027 })])} />);

    fireEvent.click(screen.getByRole("button", { name: "Scout Sheet Me" }));

    const dialog = await screen.findByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(await screen.findByRole("tab", { name: "Overview" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Stats" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Profile" })).toBeInTheDocument();
    // No ADP in the off-season: say so, never a number.
    expect(screen.getByText("Opens in rookie draft season")).toBeInTheDocument();
  });

  it("hands a drafted, mapped prospect off to the normal NFL player card instead of the college sheet", () => {
    render(<CollegeScoutingContent data={response([prospect({ name: "Now A Pro", sleeper_player_id: "12345" })])} />);

    fireEvent.click(screen.getByRole("button", { name: "Scout Now A Pro" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
