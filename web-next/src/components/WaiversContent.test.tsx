import type React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StatStrip, WaiversContent } from "./WaiversContent";
import { api } from "@/lib/api";
import type { DropSuggestion, NeedsModel, WaiverPlayer, WaiverPriorityAdd, WaiversResponse } from "@/lib/api";

/** The header module is collapsed by default (summary only); tests that read its body expand it first. */
function renderOpen(ui: React.ReactElement) {
  const view = render(ui);
  const toggle = screen.queryByRole("button", { name: /^Free agents:/ });
  if (toggle && toggle.getAttribute("aria-expanded") !== "true") fireEvent.click(toggle);
  // The top target's why / usage / roster move live in their own collapsed module (UI pass 5 D8).
  const detail = screen.queryByRole("button", { name: /^Why and roster move:/ });
  if (detail && detail.getAttribute("aria-expanded") !== "true") fireEvent.click(detail);
  return view;
}

function player(overrides: Partial<WaiverPlayer>): WaiverPlayer {
  return {
    player_id: "p1",
    name: "Test Free Agent",
    position: "RB",
    team: "SF",
    age: 24,
    status: "Active",
    injury_status: null,
    tier: "backup",
    opportunity_label: "Backup With Upside",
    score: 1200,
    position_rank: 3,
    overall_rank: 40,
    stale_free_agent: false,
    injury_replacement_fit: false,
    injury_replacement_note: "",
    sleeper_trending_add: false,
    sleeper_trending_add_count: null,
    sleeper_trending_add_rank: null,
    opponent: null,
    opponent_is_home: null,
    opponent_defense_tier: null,
    overall_rating: 68,
    ...overrides,
  };
}

function priorityAdd(overrides: Partial<WaiverPriorityAdd>): WaiverPriorityAdd {
  return {
    ...player({}),
    recommendation_label: "Add",
    recommendation_tone: "opportunity",
    faab: { low_bid: 8, high_bid: 14, pct_low: 8, pct_high: 14, remaining: 100, dollars_known: true, label: "$8–$14 of $100 remaining" },
    confidence_label: "High",
    confidence_reason: "Matches a real roster need on this roster.",
    ...overrides,
  };
}

const BASE_RESPONSE: WaiversResponse = {
  ok: true,
  reason: "",
  players: [player({})],
  priority_adds: [priorityAdd({})],
  needed_positions: ["RB", "QB"],
  available_count: 42,
  avg_wire_score: 650,
  injured_starters: 1,
  injury_positions: ["RB"],
  stash_candidates: [],
  watchlist_candidates: [],
  faab_targets: [],
  entitlement: { is_premium: true },
};

const DROP_EFFECT = { lineup_points_ros: 4.2, lineup_points_per_week: 0.5, this_week: 0.4, value_delta: 1263, score: 1500, weeks: 9 };

const DROP_SUGGESTION: DropSuggestion = {
  status: "ok",
  add: { player_id: "p1", name: "Test Free Agent", position: "RB" },
  roster: { active_limit: 22, active_count: 22, open_spots: 0, is_full: true, reserve_slots: 3, reserve_used: 1, taxi_slots: 0, taxi_used: 0 },
  drop_required: true,
  drop: {
    player_id: "d1", name: "Dead Weight", position: "WR", team: "NYJ", age: 31, status: "Active", injury_status: "", value: 300,
    start_share: 0, usage_flag: null, reasons: ["never starts in your best lineup", "low trade/dynasty value"], effect: DROP_EFFECT, action: "drop",
  },
  alternatives: [
    {
      player_id: "d2", name: "Bench Guy", position: "TE", team: "DEN", age: 29, status: "Active", injury_status: "", value: 500,
      start_share: 0, usage_flag: null, reasons: ["never starts in your best lineup"], effect: { ...DROP_EFFECT, lineup_points_ros: 0, value_delta: 700 }, action: "drop",
    },
  ],
  no_good_drop: false,
  why: "Add Test Free Agent, drop Dead Weight.",
};

const NEEDS_MODEL: NeedsModel = {
  model_version: "roster-value-v1",
  needed_positions: ["WR"],
  biggest_need: "WR",
  weakest_position: "WR",
  no_need: false,
  headline: "Biggest need: WR — your WR3 is 8th of 12.",
  league_size: 12,
  basis: "in_season",
  dynasty: true,
  model_status: { degraded: false, reasons: [] },
  positions: [
    {
      position: "WR", tier: "primary", score: 1.6, starters: 3,
      weakest_slot: { slot: "WR3", rank: 8, of: 12, pct: 0.64, ppg: 9.1 }, slot_ranks: [],
      upgrade: { ppw: 1.2, ros: 10.8, name: "Pat Wire", player_id: "fa", ppg: 10.3 },
      healthy_count: 4, required_depth: 5, depth_short: 1, injured_starters: [], aging_starters: [], future_gap: false,
      reasons: ["WR3 is 8th of 12 in the league"],
    },
  ],
};

describe("WaiversContent", () => {
  it("is the wide shell, with the board in the main column and the shortlists after it in the side column", () => {
    renderOpen(<WaiversContent leagueName="L" data={BASE_RESPONSE} />);
    const main = screen.getByRole("main");
    expect(main.className).toContain("page-shell-desk");
    const desk = main.querySelector(".desk");
    expect(desk).not.toBeNull();
    expect(Array.from(desk!.children).map((el) => el.className)).toEqual(expect.arrayContaining(["desk-main", "desk-side"]));
    expect(desk!.firstElementChild?.className).toBe("desk-main");
    expect(desk!.querySelector(".desk-main [data-testid='waivers-view-select']")).not.toBeNull();
  });

  it("puts the Position snapshot in the side column with the droppable players, and under the board when it would be alone there", () => {
    const premium = { ...BASE_RESPONSE, entitlement: { ...BASE_RESPONSE.entitlement, is_premium: true } };
    const { unmount } = renderOpen(<WaiversContent leagueName="L" data={{ ...premium, droppable_players: null }} />);
    expect(screen.getByRole("main").querySelector(".desk-main #snapshot-heading")).not.toBeNull();
    expect(screen.getByRole("main").querySelector(".desk-side #snapshot-heading")).toBeNull();
    unmount();
    renderOpen(<WaiversContent leagueName="L" data={{ ...BASE_RESPONSE, entitlement: { ...BASE_RESPONSE.entitlement, is_premium: false } }} />);
    expect(screen.getByRole("main").querySelector(".desk-side #snapshot-heading")).not.toBeNull();
  });

  it("labels the page with its age when the API served last-known provider data", () => {
    const stale = new Date(Date.now() - 20 * 60_000).toISOString();
    renderOpen(<WaiversContent leagueName="L" data={{ ...BASE_RESPONSE, sleeper_data_as_of: stale }} />);
    expect(screen.getByTestId("freshness-label")).toHaveTextContent(/League data as of 2\dm ago \(may be behind\)/);
  });

  it("shows the multi-factor fit reason (handcuff / injury cover / schedule) on the top add", () => {
    const reason = "Handcuff to your Stud Back: protects a dynasty asset you could not replace from the wire; soft playoff-week matchups (AAA wk 15).";
    renderOpen(
      <WaiversContent leagueName="L" data={{ ...BASE_RESPONSE, priority_adds: [priorityAdd({ recommendation_reason: reason })] }} />,
    );
    expect(screen.getAllByTestId("waiver-fit-reason")[0]).toHaveTextContent(reason);
  });

  it("shows one bigger-upgrade chip with the lineup gain on the flagged top add, and none otherwise", () => {
    const flagged = priorityAdd({ name: "Big Upgrade", bigger_upgrade: true, lineup_ppw: 1.84 });
    const { unmount } = render(
      <WaiversContent leagueName="L" data={{ ...BASE_RESPONSE, priority_adds: [flagged] }} />,
    );
    expect(screen.getAllByText("Bigger than your need: +1.8 pts/wk")).toHaveLength(1);
    unmount();
    renderOpen(<WaiversContent leagueName="L" data={BASE_RESPONSE} />);
    expect(screen.queryByText(/Bigger than your need/)).toBeNull();
  });

  it("renders the league name, stat tiles, and the top Priority Add with FAAB range and confidence", () => {
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={BASE_RESPONSE} />);

    expect(screen.getByRole("heading", { name: "Waivers" })).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getAllByText("Test Free Agent").length).toBeGreaterThan(0);
    expect(screen.getByText("$8–$14")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Confidence: High" })).toBeInTheDocument();
  });

  it("preserves the exact waiver-claim disclosure", () => {
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={BASE_RESPONSE} />);

    expect(screen.getByText("Place claims in Sleeper. We don't submit them.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /How Priority Adds rank/i }));
    expect(
      screen.getByText(
        /FantasyDesk does not submit waiver claims for you. Place the claim in your Sleeper league once you've decided\./,
      ),
    ).toBeInTheDocument();
  });

  it("links a Sleeper league to Sleeper with ONE link in the header, and uses the league's own platform for imported leagues", () => {
    const { unmount } = renderOpen(<WaiversContent leagueId="1312141796616187904" leagueName="L" data={BASE_RESPONSE} />);
    const links = screen.getAllByRole("link").filter((link) => link.getAttribute("href")?.startsWith("https://sleeper.com/leagues/"));
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute("href", "https://sleeper.com/leagues/1312141796616187904");
    unmount();
    renderOpen(<WaiversContent leagueId="espn:42654852:2026" leagueName="L" data={BASE_RESPONSE} />);
    expect(screen.queryAllByRole("link").filter((link) => link.getAttribute("href")?.includes("sleeper.com"))).toHaveLength(0);
    expect(screen.getByText("Place claims in ESPN. We don't submit them.")).toBeInTheDocument();
    expect(screen.queryByText(/Sleeper/)).toBeNull();
  });

  it("shows the Current need framing from needed_positions", () => {
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={BASE_RESPONSE} />);

    expect(screen.getByText(/Current need: RB \/ QB\./)).toBeInTheDocument();
  });

  it("says so (never a bare 'None') when the need model failed and there is no legacy need", () => {
    const noNeed: WaiversResponse = {
      ...BASE_RESPONSE,
      needed_positions: [],
      needs_model: null,
      model_status: { degraded: true, reasons: [{ code: "need_model_failed", message: "Needs could not be fully modeled." }] },
    };
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={noNeed} />);

    expect(screen.getByTestId("needs-headline")).toHaveTextContent(/could not be fully modeled/);
    expect(screen.getByTestId("limited-data-note")).toHaveTextContent(/Limited data/);
    expect(screen.queryByText("None")).not.toBeInTheDocument();
  });

  it("surfaces the model's weakest position with the numbers behind it", () => {
    const withModel: WaiversResponse = { ...BASE_RESPONSE, needs_model: NEEDS_MODEL };
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={withModel} />);

    expect(screen.getByTestId("needs-headline")).toHaveTextContent("Biggest need: WR — your WR3 is 8th of 12.");
    fireEvent.click(screen.getByRole("button", { name: /How we read your needs/i }));
    expect(screen.getByTestId("needs-breakdown")).toHaveTextContent(/WR3 · 8th of 12/);
    expect(screen.getByTestId("needs-breakdown")).toHaveTextContent(/Pat Wire \+1\.2 pts\/wk/);
  });

  it("says 'Covered' only when the model says no position needs help", () => {
    const covered: WaiversResponse = {
      ...BASE_RESPONSE,
      needs_model: { ...NEEDS_MODEL, biggest_need: null, no_need: true, needed_positions: [], headline: "No urgent need — your weakest spot is TE1 (3rd of 12)." },
    };
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={covered} />);

    expect(screen.getAllByTestId("expand-value").map((el) => el.textContent)).toContain("Covered");
    expect(screen.getByTestId("needs-headline")).toHaveTextContent(/^No urgent need/);
  });

  it("shows 'Add X, drop Y' with the reasons, net effect and an alternative on the top card", () => {
    const data: WaiversResponse = {
      ...BASE_RESPONSE,
      priority_adds: [priorityAdd({ drop_suggestion: DROP_SUGGESTION })],
    };
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={data} />);

    const box = screen.getByTestId("suggested-drop");
    expect(box).toHaveTextContent("Add Test Free Agent, drop Dead Weight");
    // jsdom has no layout, so the full name shows; overflow-driven shortening is covered in PlayerName.test.tsx.
    expect(screen.getByTestId("swap-add")).toHaveTextContent("Test Free Agent");
    expect(screen.getByTestId("swap-add").querySelector('[title="Test Free Agent"]')).not.toBeNull();
    expect(screen.getByTestId("swap-drop")).toHaveTextContent("Dead Weight");
    expect(screen.getByTestId("swap-reasons")).toHaveTextContent("never starts in your best lineup");
    expect(screen.getByTestId("swap-effect")).toHaveTextContent("+4 pts / 9 wks");
    expect(screen.getByTestId("swap-effect")).toHaveTextContent("Value +1,263");
    expect(screen.getByTestId("swap-effect")).toHaveAttribute("aria-label", expect.stringContaining("+4 lineup pts over 9 weeks"));
    expect(screen.getByTestId("swap-alternatives")).toHaveTextContent("Bench Guy");
    fireEvent.click(screen.getByRole("button", { name: /Why this cut/ }));
    expect(screen.getByTestId("swap-why")).toHaveTextContent("+4 lineup pts over 9 weeks");
    fireEvent.click(screen.getByRole("button", { name: /Cut Bench Guy instead/ }));
    expect(screen.getByTestId("swap-drop")).toHaveTextContent("Bench Guy");
    expect(screen.getByTestId("swap-alternatives")).toHaveTextContent("Dead Weight");
  });

  it("shows a repeated cut once as a group note, not on every row; details one tap away", () => {
    const data: WaiversResponse = {
      ...BASE_RESPONSE,
      priority_adds: [
        priorityAdd({ drop_suggestion: DROP_SUGGESTION }),
        priorityAdd({ player_id: "p2", name: "Second Add", drop_suggestion: { ...DROP_SUGGESTION, add: { ...DROP_SUGGESTION.add, name: "Second Add" } } }),
        priorityAdd({ player_id: "p3", name: "Third Add", drop_suggestion: { ...DROP_SUGGESTION, add: { ...DROP_SUGGESTION.add, name: "Third Add" } } }),
      ],
    };
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={data} />);

    // Two rows share the cut: one group note, no per-row copy while collapsed.
    const note = screen.getByTestId("shared-drop-note");
    expect(note).toHaveTextContent("Drop");
    expect(note).toHaveTextContent("Dead Weight");
    expect(note).toHaveTextContent("for 2 adds");
    expect(screen.queryByTestId("suggested-drop-compact")).not.toBeInTheDocument();
    expect(screen.queryByTestId("shared-drop-details")).not.toBeInTheDocument();
    fireEvent.click(within(note).getByRole("button", { name: /Why/ }));
    expect(screen.getByTestId("shared-drop-details")).toHaveTextContent("never starts in your best lineup");

    // The row is one tap target with no chevron; expanding reveals value, why and its own roster move.
    const rows = screen.getAllByTestId("waiver-rec-row");
    expect(screen.queryByTestId("waiver-rec-details")).not.toBeInTheDocument();
    fireEvent.click(within(rows[0]).getByRole("button", { name: /show details/ }));
    const details = screen.getByTestId("waiver-rec-details");
    expect(details).toHaveTextContent("Value");
    // The group's cut is said once above the list; the expanded row does not repeat it.
    expect(within(details).queryByTestId("suggested-drop-compact")).not.toBeInTheDocument();
  });

  it("every row shows its own add -> drop pair, so a row whose cut differs names that cut", () => {
    const other = { ...DROP_SUGGESTION.drop!, player_id: "d9", name: "Other Cut" };
    const data: WaiversResponse = {
      ...BASE_RESPONSE,
      priority_adds: [
        priorityAdd({ drop_suggestion: DROP_SUGGESTION }),
        priorityAdd({ player_id: "p2", name: "Second Add", drop_suggestion: DROP_SUGGESTION }),
        priorityAdd({ player_id: "p3", name: "Third Add", drop_suggestion: DROP_SUGGESTION }),
        priorityAdd({ player_id: "p4", name: "Fourth Add", drop_suggestion: { ...DROP_SUGGESTION, drop: other } }),
      ],
    };
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={data} />);
    const rows = screen.getAllByTestId("waiver-rec-row");
    fireEvent.click(within(rows[0]).getByTestId("waiver-rec-toggle"));
    expect(within(screen.getByRole("dialog")).getByTestId("add-drop-pair")).toHaveTextContent("Dead Weight");
    fireEvent.click(within(rows[2]).getByTestId("waiver-rec-toggle"));
    expect(within(screen.getAllByRole("dialog").at(-1)!).getByTestId("add-drop-pair")).toHaveTextContent("Drop Other Cut");
  });

  it("lists the same cut the cards name, with the adds it is the cut for", () => {
    const data: WaiversResponse = {
      ...BASE_RESPONSE,
      priority_adds: [priorityAdd({ drop_suggestion: DROP_SUGGESTION })],
      droppable_players: {
        players: [{ ...DROP_SUGGESTION.drop!, named_for: ["Test Free Agent"] }],
        total: 1, protected_count: 3, candidates_checked: 5, locked_count: 0,
      },
    };
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={data} />);

    const section = screen.getByTestId("droppable-players");
    expect(section).toHaveTextContent("Dead Weight");
    expect(section).toHaveTextContent("The cut when you add Test Free Agent");
    expect(section).not.toHaveTextContent(/Nobody on your roster is a free cut/);
  });

  it("says 'No good drop' honestly and names the cheapest cut", () => {
    const data: WaiversResponse = {
      ...BASE_RESPONSE,
      priority_adds: [
        priorityAdd({
          drop_suggestion: { ...DROP_SUGGESTION, drop: null, alternatives: [], no_good_drop: true, cheapest: DROP_SUGGESTION.drop, why: "No good drop for Test Free Agent." },
        }),
      ],
    };
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={data} />);

    const box = screen.getByTestId("suggested-drop");
    expect(box).toHaveTextContent("No good drop");
    expect(box).toHaveTextContent("Cheapest cut: Dead Weight");
  });

  it("lists 'Players you could drop' and the Pro count for Free", () => {
    const data: WaiversResponse = {
      ...BASE_RESPONSE,
      droppable_players: { players: [DROP_SUGGESTION.drop!], total: 3, protected_count: 12, candidates_checked: 8, locked_count: 2 },
    };
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={data} />);

    const section = screen.getByTestId("droppable-players");
    expect(section).toHaveTextContent("Dead Weight");
    expect(section).toHaveTextContent("+2 more with Pro");
  });

  it("shows the Pro upsell instead of the secondary board when not premium", () => {
    const free: WaiversResponse = { ...BASE_RESPONSE, entitlement: { is_premium: false } };
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={free} />);

    expect(screen.getByText("Full waiver board and FAAB shortlist")).toBeInTheDocument();
  });

  it("shows the secondary board for Pro users when candidates exist", () => {
    const premium: WaiversResponse = {
      ...BASE_RESPONSE,
      stash_candidates: [player({ player_id: "stash1", name: "Stash Target" })],
    };
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={premium} />);

    expect(screen.getByText("Top Stash Candidates")).toBeInTheDocument();
    expect(screen.getByText("Stash Target")).toBeInTheDocument();
  });

  it("shows the roster-not-ready message instead of the board when `reason` is set", () => {
    const notReady: WaiversResponse = { ...BASE_RESPONSE, reason: "empty_roster", players: [], priority_adds: [] };
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={notReady} />);

    expect(screen.getByText(/there's nothing to weigh adds against yet/)).toBeInTheDocument();
  });

  it("shows the no-priority-adds fallback when the board is empty for a real reason-less roster", () => {
    const empty: WaiversResponse = { ...BASE_RESPONSE, priority_adds: [] };
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={empty} />);

    expect(screen.getByText(/No waiver option clearly helps/)).toBeInTheDocument();
  });

  // coridian_, 2026-10-18: "our backend can read current ffa balance!"
  // — Sleeper's real waiver_budget/waiver_budget_used was already
  // computed server-side but never surfaced as its own field.
  it("shows a Your FAAB tile when the backend reports a remaining balance", () => {
    const withFaab: WaiversResponse = { ...BASE_RESPONSE, faab_remaining: 94, faab_initial: 100 };
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={withFaab} />);

    expect(screen.getAllByText("FAAB").length).toBeGreaterThan(0);
    expect(screen.getAllByText("$94").length).toBeGreaterThan(0);
  });

  it("shows the bid's why line on the top waiver target", () => {
    const withWhy: WaiversResponse = {
      ...BASE_RESPONSE,
      priority_adds: [
        priorityAdd({
          faab: {
            low_bid: 12,
            high_bid: 18,
            pct_low: 12,
            pct_high: 18,
            remaining: 100,
            dollars_known: true,
            label: "$12–$18 of $100 remaining",
            applicable: true,
            why: "3 teams need a RB and 2 of them have more FAAB than you.",
          },
        }),
      ],
    };
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={withWhy} />);
    expect(screen.getByText("$12–$18")).toBeInTheDocument();
    expect(screen.getByText("3 teams need a RB and 2 of them have more FAAB than you.")).toBeInTheDocument();
  });

  it("shows the display-only usage flag chip and explanation on the top waiver target, and nothing when absent", () => {
    const flagged: WaiversResponse = {
      ...BASE_RESPONSE,
      priority_adds: [
        priorityAdd({
          usage_flag: {
            key: "role_expanding",
            label: "Role expanding",
            tone: "positive",
            explanation: "His role is growing: snap share is 70% over the last 4 games vs 53% before (+17 pts).",
          },
          usage_flag_status: "ok",
        }),
      ],
    };
    const { unmount } = renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={flagged} />);
    expect(screen.getByTestId("waiver-usage-flag")).toHaveTextContent("Role expanding");
    expect(screen.getByText(/snap share is 70% over the last 4 games/)).toBeInTheDocument();
    unmount();
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={BASE_RESPONSE} />);
    expect(screen.queryByTestId("waiver-usage-flag")).not.toBeInTheDocument();
  });

  it("never shows dollar bids in a non-FAAB league and handles a missing bid", () => {
    const rolling: WaiversResponse = {
      ...BASE_RESPONSE,
      waiver_mode: "rolling",
      faab_enabled: false,
      faab_remaining: null,
      priority_adds: [
        priorityAdd({
          faab: {
            low_bid: 0,
            high_bid: 0,
            pct_low: 0,
            pct_high: 0,
            remaining: null,
            dollars_known: false,
            label: "Rolling waivers — no FAAB bid",
            applicable: false,
            waiver_mode: "rolling",
            why: "Worth your waiver priority: he would start for you.",
          },
        }),
        priorityAdd({ player_id: "p2", name: "No Bid Player", faab: null }),
      ],
    };
    const { container } = renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={rolling} />);
    expect(screen.getAllByText("Waiver claim").length).toBe(2);
    expect(screen.getByText("Rolling")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\$\d/);
    expect(container.textContent).not.toMatch(/0–0%/);
  });

  it("omits the FAAB balance when the backend has no balance to report", () => {
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={BASE_RESPONSE} />);

    expect(screen.queryByText("$94")).not.toBeInTheDocument();
  });

  // Recommendation-compliance audit, Check 3 — CTA reachability: a GM Plan/
  // Dashboard waiver tile's CTA now carries ?playerId=, and this page must
  // actually surface/highlight that specific player, not just avoid
  // crashing when the param is present.
  describe("highlightPlayerId (GM Plan deep link)", () => {
    const withStash: WaiversResponse = {
      ...BASE_RESPONSE,
      stash_candidates: [player({ player_id: "stash1", name: "Stash Target" })],
    };

    it("marks no row as highlighted without a highlightPlayerId (current/before behavior)", () => {
      const { container } = renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={withStash} />);
      expect(container.querySelector('[data-highlighted="true"]')).toBeNull();
    });

    it("highlights the specific free agent a GM Plan tile named, even outside Priority Adds", () => {
      const { container } = render(
        <WaiversContent leagueName="Dynasty Overlords" data={withStash} highlightPlayerId="stash1" />,
      );
      const highlighted = container.querySelector('[data-highlighted="true"]');
      expect(highlighted).not.toBeNull();
      expect(highlighted?.textContent).toContain("Stash Target");
    });

    it("highlights the Priority Add primary card when it is the named player", () => {
      const { container } = render(
        <WaiversContent leagueName="Dynasty Overlords" data={BASE_RESPONSE} highlightPlayerId="p1" />,
      );
      const highlighted = container.querySelector('[data-highlighted="true"]');
      expect(highlighted).not.toBeNull();
      expect(highlighted?.textContent).toContain("T. Free Agent");
    });

    it("surfaces a named free agent even when it would otherwise be cut from the visible preview list", () => {
      const manyAgents = Array.from({ length: 65 }, (_, i) => player({ player_id: `fa${i}`, name: `Agent ${i}` }));
      const targeted = player({ player_id: "deep1", name: "Deep Cut" });
      const withDeepTarget: WaiversResponse = { ...BASE_RESPONSE, players: [...manyAgents, targeted] };

      renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={withDeepTarget} highlightPlayerId="deep1" />);

      expect(screen.getByText("Deep Cut")).toBeInTheDocument();
    });

    it("falls back gracefully (no crash, no highlight) when the playerId matches nothing on the board", () => {
      const { container } = render(
        <WaiversContent leagueName="Dynasty Overlords" data={BASE_RESPONSE} highlightPlayerId="does-not-exist" />,
      );
      expect(container.querySelector('[data-highlighted="true"]')).toBeNull();
      expect(screen.getAllByText("Test Free Agent").length).toBeGreaterThan(0);
    });
  });

  it("has one control row (view selector + filters) and no second tab row", () => {
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={BASE_RESPONSE} />);
    expect(screen.queryAllByRole("tablist")).toHaveLength(1); // the page's own view tabs are the one tab row
    const row = screen.getByTestId("waiver-controls");
    expect(within(row).getByRole("tablist", { name: "View" })).toBeInTheDocument();
  });

  it("Explore tab shows the searchable free-agent list", () => {
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={BASE_RESPONSE} />);
    expect(screen.queryByPlaceholderText("Search free agents")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Explore" }));
    expect(screen.getByPlaceholderText("Search free agents")).toBeInTheDocument();
  });

  it("Watchlist tab lists Watchlist that are free agents", async () => {
    const spy = vi.spyOn(api, "getGmTargets").mockResolvedValue({
      ok: true,
      targets: [{ player_id: "fa1", source_surface: "x", created_at: null, untouchable: false }],
    } as Awaited<ReturnType<typeof api.getGmTargets>>);
    const data: WaiversResponse = {
      ...BASE_RESPONSE,
      players: [player({ player_id: "fa1", name: "Target Guy" }), player({ player_id: "fa2", name: "Other Guy" })],
    };
    renderOpen(<WaiversContent leagueName="Dynasty Overlords" data={data} leagueId="L1" />);
    fireEvent.click(screen.getByRole("tab", { name: "Watchlist" }));
    expect(await screen.findByText("Target Guy")).toBeInTheDocument();
    expect(screen.queryByText("Other Guy")).not.toBeInTheDocument();
    spy.mockRestore();
  });

  describe("Watchlist players who are not on the loaded wire", () => {
    const target = (player_id: string) => ({ player_id, source_surface: "x", created_at: null, untouchable: false });
    const open = (ids: string[], data = BASE_RESPONSE) => {
      vi.spyOn(api, "getGmTargets").mockResolvedValue({ ok: true, targets: ids.map(target) } as Awaited<ReturnType<typeof api.getGmTargets>>);
      renderOpen(<WaiversContent leagueName="L" data={data} leagueId="L1" lens="Dynasty" />);
      fireEvent.click(screen.getByRole("tab", { name: "Watchlist" }));
    };
    afterEach(() => vi.restoreAllMocks());

    it("shows a watched defender in an IDP league", async () => {
      open(["dl9"], { ...BASE_RESPONSE, idp_players: [player({ player_id: "dl9", name: "Free Edge", position: "DL" })] });
      expect(await screen.findByText("Free Edge")).toBeInTheDocument();
    });

    it("looks up one below the loaded list, and leaves out one who is on a team", async () => {
      vi.spyOn(api, "getLeaguePlayersByIds").mockResolvedValue({ players: [player({ player_id: "deep", name: "Deep Guy" }), player({ player_id: "owned", name: "Owned Guy" })] } as never);
      vi.spyOn(api, "getLeagueRosters").mockResolvedValue({ rosters: [{ players: ["owned"] }] } as never);
      open(["deep", "owned"]);
      expect(await screen.findByText("Deep Guy")).toBeInTheDocument();
      expect(screen.queryByText("Owned Guy")).toBeNull();
    });

    it("a failed lookup offers Try again and never says none are free agents", async () => {
      const lookup = vi.spyOn(api, "getLeaguePlayersByIds").mockRejectedValueOnce(new Error("x")).mockResolvedValue({ players: [player({ player_id: "deep", name: "Deep Guy" })] } as never);
      vi.spyOn(api, "getLeagueRosters").mockResolvedValue({ rosters: [] } as never);
      open(["deep"]);
      const strip = await screen.findByTestId("watchlist-check-failed");
      expect(screen.queryByText(/None of your Watchlist players/)).toBeNull();
      fireEvent.click(within(strip).getByRole("button"));
      expect(await screen.findByText("Deep Guy")).toBeInTheDocument();
      expect(lookup).toHaveBeenCalledTimes(2);
    });
  });

  it("Explore lists free-agent defenders under DL/LB/DB only in IDP leagues", () => {
    const idp = [player({ player_id: "dl9", name: "Free Edge", position: "DL", score: 640, overall_rating: null })];
    const { unmount } = renderOpen(<WaiversContent leagueName="IDP" data={{ ...BASE_RESPONSE, idp_players: idp }} />);
    fireEvent.click(screen.getByRole("tab", { name: "Explore" }));
    expect(screen.queryByText("Free Edge")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "DL" }));
    expect(screen.getByText("Free Edge")).toBeInTheDocument();
    unmount();

    renderOpen(<WaiversContent leagueName="Std" data={BASE_RESPONSE} />);
    fireEvent.click(screen.getByRole("tab", { name: "Explore" }));
    expect(screen.queryByRole("button", { name: "DL" })).not.toBeInTheDocument();
  });

  it("filters Explore with the shared 44px position Chip row (Any selected by default) and keeps search", () => {
    renderOpen(<WaiversContent leagueName="L" data={BASE_RESPONSE} />);
    fireEvent.click(screen.getByRole("tab", { name: "Explore" }));
    const group = screen.getByRole("group", { name: "Position" });
    const chips = within(group).getAllByTestId("waiver-position-chip");
    expect(chips.map((c) => c.textContent)).toEqual(["Any", "QB", "RB", "WR", "TE", "K"]);
    expect(within(group).getByRole("button", { name: "Any" })).toHaveAttribute("aria-pressed", "true");
    for (const chip of chips) expect(chip).toHaveClass("kit-chip");
    fireEvent.click(within(group).getByRole("button", { name: "RB" }));
    expect(within(group).getByRole("button", { name: "RB" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByPlaceholderText("Search free agents")).toBeInTheDocument();
  });
});

describe("WaiversContent row sheet", () => {
  const rows = () => [priorityAdd({ name: "Top Add" }), priorityAdd({ player_id: "p2", name: "Second Add", drop_suggestion: DROP_SUGGESTION })];

  it("shows each row as one kit ListRow with a short name, the green suggested bid and no card nested inside it", () => {
    renderOpen(<WaiversContent leagueName="L" data={{ ...BASE_RESPONSE, priority_adds: rows() }} />);
    const row = screen.getByTestId("waiver-rec-row");
    const toggle = within(row).getByTestId("waiver-rec-toggle");
    expect(toggle).toHaveClass("kit-row");
    expect(toggle).toHaveTextContent("S. Add");
    expect(toggle).toHaveTextContent("suggested");
    expect(row.querySelector('.kit-row-value[data-tone="money"]')).not.toBeNull();
    expect(row.querySelector(".glass-surface")).toBeNull();
    // Details are not on the face.
    expect(screen.queryByTestId("waiver-rec-details")).not.toBeInTheDocument();
  });

  it("opens the existing Sheet for why / drop candidate, with exactly one primary action", () => {
    renderOpen(<WaiversContent leagueName="L" data={{ ...BASE_RESPONSE, priority_adds: rows() }} />);
    fireEvent.click(screen.getByTestId("waiver-rec-toggle"));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByTestId("waiver-rec-details")).toBeInTheDocument();
    expect(within(dialog).getByTestId("add-drop-pair")).toBeInTheDocument();
    // A row that is not a free agent has one action: the primary "Player details" (no second filled button).
    expect(within(dialog).getAllByText("Player details")).toHaveLength(1);
    expect(within(dialog).queryByTestId("waiver-add-now")).toBeNull();
  });

  it("uses no em-dash in the row or sheet copy", () => {
    renderOpen(<WaiversContent leagueName="L" data={{ ...BASE_RESPONSE, priority_adds: rows() }} />);
    fireEvent.click(screen.getByTestId("waiver-rec-toggle"));
    expect(screen.getByRole("dialog").textContent).not.toContain("\u2014");
    expect(screen.getByTestId("waiver-rec-toggle").textContent).not.toContain("\u2014");
  });
});

describe("Waiver StatStrip count-up", () => {
  it("renders an amount tile through TickNumber and leaves plain tiles as text", () => {
    render(
      <StatStrip
        items={[
          { label: "Available", value: "12" },
          { label: "FAAB", value: "$94", amount: 94 },
        ]}
      />,
    );
    expect(screen.getByTestId("faab-tick").textContent).toBe("$94");
    expect(screen.getByText("12")).toBeTruthy();
    expect(screen.queryAllByTestId("faab-tick")).toHaveLength(1);
  });

  it("shows the dash for an unknown balance and no tick when amount is omitted", () => {
    const { rerender } = render(<StatStrip items={[{ label: "FAAB", value: "—", amount: null }]} />);
    expect(screen.getByTestId("faab-tick").textContent).toBe("—");
    rerender(<StatStrip items={[{ label: "Waivers", value: "Rolling" }]} />);
    expect(screen.queryByTestId("faab-tick")).toBeNull();
  });
});

describe("WaiversContent acquisition states", () => {
  const withAdd = (add: WaiverPriorityAdd) => (
    <WaiversContent leagueName="L" leagueId="L123" data={{ ...BASE_RESPONSE, priority_adds: [add] }} />
  );

  it("a free agent steal shows the steal label, the chip, no bid and an Add now link to Sleeper", () => {
    renderOpen(withAdd(priorityAdd({ acquisition: "free_agent_now", acquisition_reason: "Instant add.", steal_available: true })));
    expect(screen.getByText("Steal available now")).toBeTruthy();
    expect(screen.getAllByText("Free agent · add now").length).toBeGreaterThan(0);
    expect(screen.getByTestId("waiver-add-now")).toHaveAttribute("href", "https://sleeper.com/leagues/L123");
    expect(screen.getByText("No bid")).toBeTruthy();
  });

  it("an on-waivers add keeps the Review add action and the bid, with no Add now", () => {
    renderOpen(withAdd(priorityAdd({ acquisition: "on_waivers", acquisition_reason: "Dropped." })));
    expect(screen.queryByTestId("waiver-add-now")).toBeNull();
    expect(screen.queryByText("Free agent · add now")).toBeNull();
    expect(screen.queryByText("Steal available now")).toBeNull();
    expect(screen.getByRole("button", { name: "Review add" })).toBeTruthy();
  });

  it("unknown status has no Add now either", () => {
    renderOpen(withAdd(priorityAdd({ acquisition: "unknown", acquisition_reason: "Daily waivers." })));
    expect(screen.queryByTestId("waiver-add-now")).toBeNull();
  });
});

describe("WaiversContent surfaced computed fields", () => {
  const CONTEXT = {
    handcuff_of: "Bijan Robinson",
    injury_cover_for: "Colston Loveland",
    fills_need: true,
    schedule_note: "Bye wk 9",
  };

  it("shows at most two context chips on the face row and the rest in the expansion", () => {
    const rows = [priorityAdd({ name: "Top Add" }), priorityAdd({ player_id: "p2", name: "Second Add", ...CONTEXT })];
    renderOpen(<WaiversContent leagueName="L" data={{ ...BASE_RESPONSE, priority_adds: rows }} />);
    const row = screen.getByTestId("waiver-rec-row");
    expect(within(row).queryByTestId("waiver-context-chips")).toBeNull();
    fireEvent.click(within(row).getByRole("button", { name: /show details/ }));
    const all = within(screen.getByRole("dialog")).getByTestId("waiver-context-chips");
    expect(within(all).getAllByTestId("surface-chip").map((c) => c.textContent)).toEqual(["Handcuff: Robinson", "Covers: Loveland", "Fills RB need", "Bye wk 9"]);
    // Nothing is said twice: the bare "Injury cover" reason chip gives way to "Covers: Loveland".
    expect(screen.queryByText("Injury cover")).toBeNull();
  });

  it("hides every context chip when the fields are null or empty", () => {
    const rows = [priorityAdd({}), priorityAdd({ player_id: "p2", name: "Second Add", handcuff_of: "", injury_cover_for: "", schedule_note: "", fills_need: false })];
    renderOpen(<WaiversContent leagueName="L" data={{ ...BASE_RESPONSE, priority_adds: rows }} />);
    expect(screen.queryByTestId("waiver-context-chips")).toBeNull();
    expect(screen.queryByTestId("waiver-context-more")).toBeNull();
  });

  it("says when waivers clear for a player on waivers, and never for a free agent", () => {
    const until = "2026-12-09T08:00:00Z";
    const rows = [priorityAdd({}), priorityAdd({ player_id: "p2", name: "Second Add", acquisition: "on_waivers", acquisition_until: until }), priorityAdd({ player_id: "p3", name: "Third Add", acquisition: "free_agent_now", acquisition_until: until })];
    renderOpen(<WaiversContent leagueName="L" data={{ ...BASE_RESPONSE, priority_adds: rows }} />);
    const toggles = screen.getAllByTestId("waiver-rec-toggle");
    fireEvent.click(toggles[0]);
    expect(within(screen.getByRole("dialog")).getAllByText("Waivers clear Wed")).toHaveLength(1);
  });

  it("shows open roster spots or 'Roster full' in the Waivers header, and nothing when the limit is unknown", () => {
    const room = (open_spots: number | null, is_full: boolean, active_limit: number | null) => ({ active_limit, active_count: 20, open_spots, is_full, reserve_slots: 0, reserve_used: 0, taxi_slots: 0, taxi_used: 0 });
    const { unmount } = render(<WaiversContent leagueName="L" data={{ ...BASE_RESPONSE, roster_state: room(2, false, 22) }} />);
    expect(screen.getByRole("button", { name: /^Free agents:.*2 open spots/ })).toBeInTheDocument();
    unmount();
    const full = render(<WaiversContent leagueName="L" data={{ ...BASE_RESPONSE, roster_state: room(0, true, 22) }} />);
    expect(screen.getByRole("button", { name: /^Free agents:.*Roster full/ })).toBeInTheDocument();
    full.unmount();
    render(<WaiversContent leagueName="L" data={{ ...BASE_RESPONSE, roster_state: room(null, false, null) }} />);
    expect(screen.getByRole("button", { name: /^Free agents:/ }).getAttribute("aria-label") ?? screen.getByRole("button", { name: /^Free agents:/ }).textContent).not.toMatch(/open spot|Roster full/);
  });

  it("widens the bid range and explains it when data_confidence is low, and leaves it alone otherwise", () => {
    const faab = { low_bid: 8, high_bid: 14, pct_low: 8, pct_high: 14, remaining: 100, dollars_known: true, label: "x" };
    const low = render(<WaiversContent leagueName="L" data={{ ...BASE_RESPONSE, priority_adds: [priorityAdd({ faab: { ...faab, data_confidence: "low" } })] }} />);
    expect(screen.getAllByText("$6–$18").length).toBeGreaterThan(0);
    low.unmount();
    const lowOpen = renderOpen(<WaiversContent leagueName="L" data={{ ...BASE_RESPONSE, priority_adds: [priorityAdd({ faab: { ...faab, data_confidence: "low" } })] }} />);
    expect(screen.getByTestId("faab-low-confidence")).toHaveTextContent(/Low confidence/);
    lowOpen.unmount();
    renderOpen(<WaiversContent leagueName="L" data={{ ...BASE_RESPONSE, priority_adds: [priorityAdd({ faab: { ...faab, data_confidence: "high" } })] }} />);
    expect(screen.queryByTestId("faab-low-confidence")).toBeNull();
    expect(screen.getAllByText("$8–$14").length).toBeGreaterThan(0);
  });

  it("shows the drop's lineup cost per week as a Delta and how often he starts, hiding both when missing", () => {
    const withCost = { ...DROP_SUGGESTION, drop: { ...DROP_SUGGESTION.drop!, start_share: 0.12, effect: { ...DROP_EFFECT, lineup_points_per_week: -0.8 } } };
    const { unmount } = renderOpen(<WaiversContent leagueName="L" data={{ ...BASE_RESPONSE, priority_adds: [priorityAdd({ drop_suggestion: withCost })] }} />);
    expect(screen.getByTestId("swap-per-week")).toHaveAttribute("data-delta", "down");
    expect(screen.getByTestId("swap-per-week")).toHaveTextContent("0.8 pts/wk");
    expect(screen.getByTestId("swap-start-share")).toHaveTextContent("Starts 12% of weeks");
    unmount();
    const bare = { ...DROP_SUGGESTION, drop: { ...DROP_SUGGESTION.drop!, start_share: undefined as unknown as number, effect: { ...DROP_EFFECT, lineup_points_per_week: undefined as unknown as number } } };
    renderOpen(<WaiversContent leagueName="L" data={{ ...BASE_RESPONSE, priority_adds: [priorityAdd({ drop_suggestion: bare })] }} />);
    expect(screen.queryByTestId("swap-per-week")).toBeNull();
    expect(screen.queryByTestId("swap-start-share")).toBeNull();
  });

  it("shows the top three more-on-the-wire adds with a See all row that expands the rest in place", () => {
    const rows = ["p1", "p2", "p3", "p4", "p5", "p6"].map((id) => priorityAdd({ player_id: id, name: `Add ${id}` }));
    renderOpen(<WaiversContent leagueName="L" data={{ ...BASE_RESPONSE, priority_adds: rows }} />);
    // Without a board the top Priority Add is the hero; the other five are the list.
    expect(screen.getAllByTestId("waiver-rec-row").length).toBe(3);
    const expand = screen.getByTestId("more-adds-expand");
    expect(expand).toHaveTextContent("See all 5 adds on the wire");
    expect(expand).toHaveTextContent("2 more");
    fireEvent.click(expand);
    expect(screen.getAllByTestId("waiver-rec-row").length).toBe(5);
    expect(screen.getByTestId("more-adds-expand")).toHaveTextContent("Show fewer");
  });

  describe("free-agent search beyond the loaded list", () => {
    const deep = {
      player_id: "deep9",
      name: "Deep Cut",
      position: "WR",
      team: "DEN",
      age: 25,
      status: "Active",
      injury_status: null,
      tier: "backup",
      opportunity_label: null,
      score: 120,
      position_rank: null,
      overall_rank: null,
      rank_unavailable_reason: null,
    };
    const rankings = (players: unknown[]) => ({ ok: true, reason: "", players }) as never;
    const openExplore = (props: Partial<React.ComponentProps<typeof WaiversContent>> = {}, data: WaiversResponse = BASE_RESPONSE) => {
      renderOpen(<WaiversContent leagueName="L" leagueId="L9" lens="Non-Dynasty" data={data} {...props} />);
      fireEvent.click(screen.getByRole("tab", { name: "Explore" }));
    };

    it("asks the server for free agents only, under the league's lens, and shows a deeper match", async () => {
      const spy = vi.spyOn(api, "searchLeaguePlayers").mockResolvedValue(rankings([deep]));
      openExplore();
      fireEvent.change(screen.getByPlaceholderText("Search free agents"), { target: { value: "Deep" } });
      expect(await screen.findByText("Deep Cut")).toBeInTheDocument();
      expect(spy).toHaveBeenCalledWith("L9", "Deep", "Non-Dynasty", undefined, true);
      spy.mockRestore();
    });

    it("never adds a player already on the user's roster as a free agent", async () => {
      const spy = vi.spyOn(api, "searchLeaguePlayers").mockResolvedValue(rankings([deep]));
      const data = { ...BASE_RESPONSE, droppable_players: { players: [{ ...DROP_SUGGESTION.drop, player_id: "deep9" }], total: 1, protected_count: 0, candidates_checked: 1, locked_count: 0 } } as unknown as WaiversResponse;
      openExplore({}, data);
      fireEvent.change(screen.getByPlaceholderText("Search free agents"), { target: { value: "Deep" } });
      await waitFor(() => expect(spy).toHaveBeenCalled());
      await screen.findByText("No free agents match.");
      expect(screen.queryByText("Deep Cut")).not.toBeInTheDocument();
      spy.mockRestore();
    });

    it("says it is searching, and that a search failed, instead of saying no players match", async () => {
      let reject: (e: Error) => void = () => {};
      const spy = vi.spyOn(api, "searchLeaguePlayers").mockImplementation(() => new Promise((_, r) => { reject = r; }));
      openExplore();
      fireEvent.change(screen.getByPlaceholderText("Search free agents"), { target: { value: "Zzzz" } });
      expect(await screen.findByRole("status", { name: "Loading matching free agents" })).toBeInTheDocument();
      expect(screen.queryByText("No free agents match.")).not.toBeInTheDocument();
      await waitFor(() => expect(spy).toHaveBeenCalled());
      reject(new Error("offline"));
      expect(await screen.findByTestId("waiver-search-failed")).toBeInTheDocument();
      expect(screen.queryByText("No free agents match.")).not.toBeInTheDocument();
      spy.mockRestore();
    });

    it("draws a long wire a page at a time", () => {
      const many = Array.from({ length: 130 }, (_, i) => player({ player_id: `fa${i}`, name: `Free Agent ${i}`, score: 1000 - i }));
      openExplore({}, { ...BASE_RESPONSE, players: many });
      expect(screen.getByText("Showing 60 of 130 available players.")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Show more" }));
      expect(screen.getByText("Showing 120 of 130 available players.")).toBeInTheDocument();
    });
  });
});
