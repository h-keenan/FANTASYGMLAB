import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { DraftSignalRow } from "@/lib/draftSignals";
import { DraftCenterContent } from "./DraftCenterContent";
import type { DraftCenterResponse, DraftPickAsset, DraftPosture } from "@/lib/api";

/** Posture, pick values and the signal sections are CompactModules; open the collapsed ones to assert on their bodies. */
function expandAll() {
  for (const b of document.querySelectorAll('button[aria-expanded="false"][aria-label$=". Expand"]')) fireEvent.click(b);
}

function posture(overrides: Partial<DraftPosture>): DraftPosture {
  return {
    label: "Pick-Rich Rebuilder",
    note: "Rebuild path already has strong pick insulation.",
    tone: "opportunity",
    draft_capital_rank: 1,
    draft_capital_rank_tied: false,
    draft_capital: 42,
    future_draft_capital_rank: 2,
    future_draft_capital_rank_tied: false,
    future_draft_capital: 30,
    strategy_display: "Rebuild",
    power_rank: 8,
    power_rank_tied: false,
    franchise_rank: 3,
    franchise_rank_tied: false,
    first_rounders: 3,
    pick_count: 7,
    ...overrides,
  };
}

function pick(overrides: Partial<DraftPickAsset>): DraftPickAsset {
  return {
    pick_id: "2027:1:1",
    label: "2027 1st",
    score: 4200,
    season: 2027,
    round: 1,
    original_roster_id: "1",
    owner_roster_id: "1",
    original_team_name: "Dynasty Overlords",
    owner_team_name: "Dynasty Overlords",
    pick_tier: "Pro",
    projected_pick_range: "Picks 1-4",
    projection_confidence: 0.72,
    ...overrides,
  };
}

const BASE_RESPONSE: DraftCenterResponse = {
  ok: true,
  reason: "",
  posture: posture({}),
  posture_reason: "",
  decision_cards: [
    { label: "Best Pick Buyers", title: "Teams most likely to buy picks", tone: "power", items: ["Team A has the leverage."] },
  ],
  partner_cards: [
    { label: "Pick-Rich Teams", title: "Teams with surplus capital", tone: "franchise", items: ["Team B can move a first."] },
  ],
};

const PICKS: DraftPickAsset[] = [
  pick({ pick_id: "2027:1:1", owner_roster_id: "1", owner_team_name: "Dynasty Overlords" }),
  pick({ pick_id: "2027:1:2", owner_roster_id: "2", owner_team_name: "Rival Squad", original_roster_id: "2", label: "2027 1st (Rival)" }),
];

describe("DraftCenterContent", () => {
  it("Free callers keep the top-prospects module free (its link opens Players > Prospects); every other Draft section stays Pro", () => {
    const locked: DraftCenterResponse = { ...BASE_RESPONSE, posture: null, decision_cards: [], partner_cards: [], is_premium: false };
    const openProspects = vi.fn();
    render(
      <DraftCenterContent leagueName="Test League" data={locked} picks={PICKS} myRosterId="1" initialTab="picks" proLock={{ upsell: null }} onOpenProspects={openProspects} />,
    );
    // One page, no tab row: Prospects is not a Draft tab any more.
    expect(screen.queryByRole("tab", { name: "Prospects" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Picks" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Live room" })).toBeNull();
    // A stale ?tab=picks lands on Overview: the free module plus the Pro upsell, no stance, signals or pick values.
    expect(screen.getByTestId("top-prospects-at-pick")).toBeInTheDocument();
    expect(screen.getByText("Know where you stand on draft capital")).toBeInTheDocument();
    expect(screen.queryByText("Your draft stance")).toBeNull();
    expect(screen.queryByText("2027 1st")).toBeNull();
    fireEvent.click(within(screen.getByTestId("top-prospects-at-pick")).getAllByRole("button").at(-1) as HTMLElement);
    expect(openProspects).toHaveBeenCalledTimes(1);
  });

  it("renders posture tiles, pick values, and both card sections", () => {
    render(
      <DraftCenterContent leagueName="Test League" data={BASE_RESPONSE} picks={PICKS} myRosterId="1" onOpenProspects={() => {}} />,
    );
    expandAll();

    // Scouting moved to Players > Prospects; the live room tab shows only while a draft is live.
    expect(screen.queryByRole("tab", { name: "Scouting" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Live room" })).toBeNull();
    expect(screen.getAllByText("Pick-Rich Rebuilder")[0]).toBeInTheDocument();
    expect(screen.getByText("#1")).toBeInTheDocument(); // Draft Capital rank tile
    expect(screen.getAllByText("Best Pick Buyers")[0]).toBeInTheDocument();
    expect(screen.getAllByText("Pick-Rich Teams")[0]).toBeInTheDocument();
    // Picks live on their own tab, grouped by year then round.
    fireEvent.click(screen.getByRole("tab", { name: "Picks" }));
    // My Picks is the default scope when a roster id is resolved.
    expect(screen.getByText("1st round")).toBeInTheDocument();
    expect(screen.getByText("2027 1st")).toBeInTheDocument();
    expect(screen.queryByText("2027 1st (Rival)")).not.toBeInTheDocument();
  });

  it("posture tiles link to the rankings and plan that explain them when the league is known", () => {
    render(<DraftCenterContent leagueId="L1" leagueName="Test League" data={BASE_RESPONSE} picks={PICKS} myRosterId="1" onOpenProspects={() => {}} />);
    expandAll();
    expect(screen.getByRole("link", { name: /Draft Capital.*open the Draft Capital rankings/ })).toHaveAttribute("href", "/league-rankings/L1?name=Test%20League#board-draft_capital");
    expect(screen.getByRole("link", { name: /Strategy.*open your GM Plan/ })).toHaveAttribute("href", "/gm-plan/L1?name=Test%20League");
  });

  it("switches to League scope and shows every pick, with owner context", () => {
    render(
      <DraftCenterContent onOpenProspects={() => {}} leagueName="Test League" data={BASE_RESPONSE} picks={PICKS} myRosterId="1" initialTab="picks" />,
    );
    expandAll();

    fireEvent.click(screen.getByText("League"));

    expect(screen.getByText("2027 1st")).toBeInTheDocument();
    expect(screen.getByText("2027 1st (Rival)")).toBeInTheDocument();
    expect(screen.getByText(/Rival Squad/)).toBeInTheDocument();
  });

  it("when finding your team failed, My Picks says so with Retry instead of quietly showing the whole league", () => {
    const retry = vi.fn();
    render(<DraftCenterContent onOpenProspects={() => {}} leagueName="Test League" data={BASE_RESPONSE} picks={PICKS} myRosterId="" rosterFailed onRetryRoster={retry} initialTab="picks" />);
    expandAll();
    expect(screen.getByTestId("picks-roster-failed")).toBeInTheDocument();
    expect(screen.queryByText("2027 1st (Rival)")).toBeNull();
    fireEvent.click(screen.getByTestId("picks-roster-failed-retry"));
    expect(retry).toHaveBeenCalled();
    // The League view is still one tap away.
    fireEvent.click(screen.getByText("League"));
    expect(screen.getByText("2027 1st (Rival)")).toBeInTheDocument();
  });

  it("never says there are no picks while they are loading or when the read failed", () => {
    const { rerender } = render(<DraftCenterContent onOpenProspects={() => {}} leagueName="Test League" data={BASE_RESPONSE} picks={null} myRosterId="1" initialTab="picks" />);
    expandAll();
    expect(screen.queryByText(/No draft pick assets|don't hold any tracked picks/)).toBeNull();
    rerender(<DraftCenterContent onOpenProspects={() => {}} leagueName="Test League" data={BASE_RESPONSE} picks={null} picksFailed onRetryPicks={() => undefined} myRosterId="1" initialTab="picks" />);
    expandAll();
    expect(screen.getByTestId("picks-load-failed")).toBeInTheDocument();
    expect(screen.queryByText(/No draft pick assets|don't hold any tracked picks/)).toBeNull();
  });

  it("hides the My Picks/League toggle when no roster id resolves, defaulting to league scope", () => {
    render(<DraftCenterContent onOpenProspects={() => {}} leagueName="Test League" data={BASE_RESPONSE} picks={PICKS} myRosterId="" initialTab="picks" />);
    expandAll();

    expect(screen.queryByText("My Picks")).not.toBeInTheDocument();
    expect(screen.getByText("2027 1st (Rival)")).toBeInTheDocument();
  });

  it("shows the posture_reason message when posture is null", () => {
    render(
      <DraftCenterContent
        onOpenProspects={() => {}}
        leagueName="Test League"
        data={{ ...BASE_RESPONSE, posture: null, posture_reason: "not_a_member_of_league" }}
        picks={[]}
        myRosterId=""
      />,
    );
    expandAll();

    expect(screen.getAllByText(/don't appear to have a roster/)[0]).toBeInTheDocument();
  });

  describe("structured signal rows (card schema 2)", () => {
    function signalRow(n: number, over: Partial<DraftSignalRow> = {}): DraftSignalRow {
      return {
        team_id: String(n),
        team_name: `Team ${n}`,
        avatar_url: null,
        strategy: "retool",
        strategy_display: "Retool",
        draft_rank: 10,
        draft_rank_tied: false,
        future_rank: 10,
        future_rank_tied: false,
        firsts: 0,
        reason_code: "too_few_picks",
        reason_short: "Too few picks for a retool",
        reason_long: "Draft rank #10 leaves too little flexibility for a retool build.",
        evidence: [{ key: "draft_rank", label: "Draft capital rank", value: "#10" }],
        ...over,
      };
    }
    const schema2 = (rows: DraftSignalRow[]): DraftCenterResponse => ({
      ...BASE_RESPONSE,
      decision_cards: [
        { label: "Best Pick Buyers", title: "Teams most likely to buy picks", tone: "power", schema: 2, items: rows.slice(0, 3).map((r) => `${r.team_name} | Retool | Draft #10 | Future #10 | long`), rows },
      ],
    });

    it("renders fields, not the joined string: one Picks pill, a chip, a short reason", () => {
      render(<DraftCenterContent onOpenProspects={() => {}} leagueName="L" data={schema2([signalRow(1)])} picks={PICKS} myRosterId="9" />);
      expandAll();
      expect(screen.getByText("Picks #10")).toBeInTheDocument();
      expect(screen.queryByText(/Draft #10/)).toBeNull();
      expect(screen.getByText("Retool")).toBeInTheDocument();
      expect(screen.getByText("Too few picks for a retool")).toBeInTheDocument();
      expect(document.body.textContent).not.toContain(" | ");
    });

    it("shows the top 3 and expands the rest in place with See all (n)", () => {
      render(<DraftCenterContent onOpenProspects={() => {}} leagueName="L" data={schema2([1, 2, 3, 4, 5].map((n) => signalRow(n)))} picks={PICKS} myRosterId="9" />);
      expandAll();
      expect(screen.getByText("Team 3")).toBeInTheDocument();
      expect(screen.queryByText("Team 4")).toBeNull();
      const more = screen.getByRole("button", { name: "See all (5)" });
      expect(more).toHaveAttribute("aria-expanded", "false");
      fireEvent.click(more);
      expect(screen.getByText("Team 5")).toBeInTheDocument();
    });

    it("opens a detail sheet with the full sentence and evidence on tap", () => {
      render(<DraftCenterContent onOpenProspects={() => {}} leagueName="L" data={schema2([signalRow(1)])} picks={PICKS} myRosterId="9" />);
      expandAll();
      fireEvent.click(screen.getByRole("button", { name: /Team 1 Picks #10/ }));
      const dialog = screen.getByRole("dialog", { name: "Team 1" });
      expect(dialog).toHaveTextContent("leaves too little flexibility for a retool build");
      expect(dialog).toHaveTextContent("Draft capital rank");
    });

    it("outlines the signed-in user's own team", () => {
      render(<DraftCenterContent onOpenProspects={() => {}} leagueName="L" data={schema2([signalRow(1), signalRow(2)])} picks={PICKS} myRosterId="2" />);
      expandAll();
      expect(screen.getByRole("button", { name: /Team 2 / }).className).toContain("ui-srow-me");
      expect(screen.getByRole("button", { name: /Team 1 / }).className).not.toContain("ui-srow-me");
    });

    it("still renders legacy strings for a response without rows", () => {
      render(<DraftCenterContent leagueName="L" data={BASE_RESPONSE} picks={PICKS} myRosterId="1" onOpenProspects={() => {}} />);
      expandAll();
      expect(screen.getByText("Team A has the leverage.")).toBeInTheDocument();
    });
  });
});
