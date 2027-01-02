// Twin file: web-next/src/lib/sampleMatchup.ts and mobile/src/lib/sampleMatchup.ts stay identical.
//
// The sample league's Matchup and Waivers views, in the REAL API shapes (MatchupResponse, WaiversResponse), so the real
// Matchup and Waivers components draw them unchanged. Every name and number comes from lib/sampleLeague.ts (the one source
// the Today, Roster, Top moves and Trade views read too). Pure and synchronous: no fetch, no storage, no analytics.

import { formatMoney, formatMoneyRange } from "./money.ts";
import type {
  DropPlayer,
  DropSuggestion,
  DroppablePlayers,
  MatchupRealStarter,
  MatchupResponse,
  MatchupSide,
  MatchupStarter,
  MatchupSuggestedMove,
  RosterState,
  WaiverFaabGuidance,
  WaiverPlayer,
  WaiverPriorityAdd,
  WaiversResponse,
} from "./api";
import {
  SAMPLE_BENCH_MOVER,
  SAMPLE_GAMES,
  SAMPLE_MATCHUP,
  SAMPLE_MY_LINEUP,
  SAMPLE_OPPONENT_LINEUP,
  SAMPLE_OPPONENT_NAME,
  SAMPLE_ROSTER,
  SAMPLE_SWAP,
  SAMPLE_TEAM_NAME,
  SAMPLE_WAIVER_ADDS,
  SAMPLE_WAIVER_STATS,
  sampleSuggestedLineup,
  sampleSwapGain,
  type SampleMatchupPlayer,
  type SampleWaiverAdd,
} from "./sampleLeague.ts";

/** Made-up ids ("s1", "o1", "w1") never match a photo or a player page: the avatar draws initials and no request is made. The opponent's ratings are made up; yours are the roster values. */
const OVERALL_RATING: Record<string, number> = { o1: 71, o2: 66, o3: 69, o4: 58, o5: 52, o6: 55 };

function rosterPlayer(id: string) {
  return SAMPLE_ROSTER.find((p) => p.id === id) as (typeof SAMPLE_ROSTER)[number];
}

function ratingOf(player: SampleMatchupPlayer): number {
  return OVERALL_RATING[player.id] ?? rosterPlayer(player.id).value;
}

function ageOf(player: SampleMatchupPlayer): number {
  const roster = SAMPLE_ROSTER.find((p) => p.id === player.id);
  return roster ? roster.age : 24 + (player.name.length % 5);
}

function projection(player: SampleMatchupPlayer) {
  return {
    status: "ok" as const,
    point_estimate: player.projection,
    mean_estimate: player.projection,
    low: Math.round((player.projection * 0.6) * 10) / 10,
    high: Math.round((player.projection * 1.5) * 10) / 10,
    confidence: "medium" as const,
    opponent: null,
  };
}

function gameFields(player: SampleMatchupPlayer) {
  const live = SAMPLE_GAMES[player.team].live;
  return {
    actual_points: player.points,
    game_started: live,
    game_status: live ? ("in_progress" as const) : ("scheduled" as const),
    game_clock_label: live ? "Q4 2:11" : null,
  };
}

function identity(player: SampleMatchupPlayer) {
  return {
    player_id: player.id,
    name: player.name,
    position: player.position,
    team: player.team,
    age: ageOf(player),
    status: "Active",
    injury_status: player.injury,
    injury_label: player.injury ?? "",
    tier: "starter",
    score: ratingOf(player) * 20,
    opportunity_label: null,
    overall_rating: ratingOf(player),
  };
}

function starter(player: SampleMatchupPlayer): MatchupStarter {
  return {
    ...identity(player),
    ruled_out: false,
    slot: player.slot,
    suggested_starter: true,
    roster_slot: "starter",
    why: "Sample reasoning: made-up player.",
    projection: projection(player),
    ...gameFields(player),
  };
}

function realStarter(player: SampleMatchupPlayer): MatchupRealStarter {
  return {
    ...identity(player),
    slot: player.slot,
    projection: projection(player),
    ...gameFields(player),
  };
}

function side(rosterId: string, teamName: string, wins: number, losses: number, actual: SampleMatchupPlayer[], suggested: SampleMatchupPlayer[]): MatchupSide {
  return {
    roster_id: rosterId,
    team_name: teamName,
    owner_name: null,
    avatar_url: null,
    wins,
    losses,
    ties: 0,
    starters: suggested.map(starter),
    season_value_total: 0,
    starters_basis: "suggested_optimal_lineup",
    lineup_basis: "weekly_projection",
    real_starters: actual.map(realStarter),
    real_points: SAMPLE_MATCHUP[rosterId === "sample-me" ? "myLive" : "opponentLive"],
    has_live_data: true,
    real_starters_basis: "sleeper_actual_lineup",
    real_empty_slots: [],
  };
}

function swapMove(): MatchupSuggestedMove {
  const sit = SAMPLE_MY_LINEUP.find((p) => p.id === SAMPLE_SWAP.sitId) as SampleMatchupPlayer;
  const movePlayer = (p: SampleMatchupPlayer) => ({
    player_id: p.id,
    name: p.name,
    position: p.position,
    team: p.team,
    tier: "starter",
    slot: SAMPLE_SWAP.slot,
    points: p.projection,
    projection_status: "ok" as const,
    injury_label: p.injury ?? "",
  });
  const rangeRow = (p: SampleMatchupPlayer) => ({ name: p.name, projected: p.projection, low: Math.round(p.projection * 0.6 * 10) / 10, high: Math.round(p.projection * 1.5 * 10) / 10 });
  return {
    slot: SAMPLE_SWAP.slot,
    start: movePlayer(SAMPLE_BENCH_MOVER),
    over: movePlayer(sit),
    over_reason: null,
    gain: sampleSwapGain(),
    locked: false,
    range: {
      start: rangeRow(SAMPLE_BENCH_MOVER),
      over: rangeRow(sit),
      stance: { kind: "favorite", win_pct: SAMPLE_MATCHUP.winPercent },
      lean: { kind: "ceiling", favors: "start", why: "Taylor Exampleton has the higher ceiling and the higher projection, and his game has not started." },
    },
  };
}

/** The sample Matchup payload: you against Example Eagles, Sunday afternoon, one game live and one still to come. */
export function sampleMatchupResponse(): MatchupResponse {
  const mine = side("sample-me", SAMPLE_TEAM_NAME, 4, 2, SAMPLE_MY_LINEUP, sampleSuggestedLineup());
  const opponent = side("sample-opp", SAMPLE_OPPONENT_NAME, SAMPLE_MATCHUP.opponent.wins, SAMPLE_MATCHUP.opponent.losses, SAMPLE_OPPONENT_LINEUP, SAMPLE_OPPONENT_LINEUP);
  return {
    ok: true,
    week: SAMPLE_MATCHUP.week,
    my_team: mine,
    opponent,
    comparison: {
      my_season_value: 0,
      opponent_season_value: 0,
      margin: 0,
      edge: "you",
      headline: "Sample head-to-head",
      basis: "season_value",
      basis_label: "Made-up sample numbers.",
    },
    real_comparison: {
      my_points: SAMPLE_MATCHUP.myLive,
      opponent_points: SAMPLE_MATCHUP.opponentLive,
      margin: Math.round((SAMPLE_MATCHUP.myLive - SAMPLE_MATCHUP.opponentLive) * 10) / 10,
      edge: "you",
      basis: "sleeper_actual_lineup",
      basis_label: "Made-up sample numbers.",
    },
    win_probability: {
      available: true,
      probability: SAMPLE_MATCHUP.winPercent / 100,
      my_projected_total: SAMPLE_MATCHUP.myTotal,
      opponent_projected_total: SAMPLE_MATCHUP.opponentTotal,
      coverage: { my: 1, opponent: 1 },
    },
    game_state: "live",
    suggested_moves: [swapMove()],
    basis: "season_value",
    basis_label: "Projected points",
    reason: "",
    live: true,
  };
}

// ---------------------------------------------------------------------------
// Waivers
// ---------------------------------------------------------------------------

/** The sample roster is eight players and the roster limit is eight, so every add needs a cut (and the page says so). */
const ROSTER_STATE: RosterState = { active_limit: 8, active_count: SAMPLE_ROSTER.length, open_spots: 0, is_full: true, reserve_slots: 0, reserve_used: 0, taxi_slots: 0, taxi_used: 0 };

function dropPlayer(id: string, namedFor: string[]): DropPlayer {
  const p = rosterPlayer(id);
  return {
    player_id: p.id,
    name: p.name,
    position: p.position,
    team: "",
    age: p.age,
    status: "Active",
    injury_status: "",
    value: p.value,
    start_share: 0,
    usage_flag: null,
    reasons: [p.note, `${rosterPlayer("s1").name} is healthy, so he has not been needed`],
    effect: { lineup_points_ros: 0, lineup_points_per_week: 0, this_week: 0, value_delta: 0, score: 0, weeks: 9 },
    action: "drop",
    why: `${p.name} never starts on this roster, so cutting him costs no lineup points.`,
    named_for: namedFor,
  };
}

function faab(add: SampleWaiverAdd): WaiverFaabGuidance {
  return {
    low_bid: add.bidLow,
    high_bid: add.bidHigh,
    pct_low: add.bidLow,
    pct_high: add.bidHigh,
    remaining: SAMPLE_WAIVER_STATS.faabRemaining,
    dollars_known: true,
    label: `${formatMoneyRange(add.bidLow, add.bidHigh)} of ${formatMoney(SAMPLE_WAIVER_STATS.faabRemaining)} remaining`,
    applicable: true,
  };
}

function waiverPlayer(add: SampleWaiverAdd, rank: number): WaiverPlayer {
  return {
    player_id: add.id,
    name: add.name,
    position: add.position,
    team: add.team,
    age: add.age,
    status: "Active",
    injury_status: null,
    tier: "backup",
    opportunity_label: add.opportunity,
    score: add.rating * 20,
    position_rank: rank,
    overall_rank: 40 + rank * 12,
    stale_free_agent: false,
    injury_replacement_fit: false,
    injury_replacement_note: "",
    sleeper_trending_add: false,
    sleeper_trending_add_count: null,
    sleeper_trending_add_rank: null,
    opponent: null,
    opponent_is_home: null,
    opponent_defense_tier: null,
    overall_rating: add.rating,
    acquisition: "on_waivers",
    fills_need: add.position === "RB",
    recommendable: true,
  };
}

function priorityAdd(add: SampleWaiverAdd, rank: number): WaiverPriorityAdd {
  const drop = dropPlayer(add.dropId, SAMPLE_WAIVER_ADDS.map((a) => a.name));
  const suggestion: DropSuggestion = {
    status: "ok",
    add: { player_id: add.id, name: add.name, position: add.position },
    roster: ROSTER_STATE,
    drop_required: true,
    drop,
    alternatives: [],
    no_good_drop: false,
    why: drop.why ?? "",
  };
  const covers = add.coversId ? rosterPlayer(add.coversId).name : "";
  return {
    ...waiverPlayer(add, rank),
    recommendation_label: add.tag,
    recommendation_tone: add.tag === "Add" ? "opportunity" : "information",
    faab: faab(add),
    confidence_label: add.tag === "Add" ? "High" : "Medium",
    confidence_reason: add.reason,
    recommendation_reason: add.reason,
    handcuff_of: add.position === "RB" ? covers : "",
    injury_cover_for: "",
    drop_suggestion: suggestion,
  };
}

/** The sample Waivers payload: three made-up free agents, each with the one cut on the sample roster. */
export function sampleWaiversResponse(): WaiversResponse {
  const adds = SAMPLE_WAIVER_ADDS.map((add, index) => priorityAdd(add, index + 1));
  const droppable: DroppablePlayers = {
    players: [dropPlayer(SAMPLE_WAIVER_ADDS[0].dropId, SAMPLE_WAIVER_ADDS.map((a) => a.name))],
    total: 1,
    protected_count: SAMPLE_ROSTER.length - 1,
    candidates_checked: SAMPLE_ROSTER.length,
    locked_count: 0,
    roster: ROSTER_STATE,
  };
  return {
    ok: true,
    players: SAMPLE_WAIVER_ADDS.map((add, index) => waiverPlayer(add, index + 1)),
    priority_adds: adds,
    needed_positions: [...SAMPLE_WAIVER_STATS.neededPositions],
    available_count: SAMPLE_WAIVER_STATS.available,
    faab_remaining: SAMPLE_WAIVER_STATS.faabRemaining,
    faab_initial: SAMPLE_WAIVER_STATS.faabInitial,
    faab_enabled: true,
    stash_candidates: [],
    watchlist_candidates: [],
    faab_targets: [],
    entitlement: { is_premium: true },
    roster_state: ROSTER_STATE,
    droppable_players: droppable,
    reason: "",
  };
}

/** "$87", the FAAB the sample team has left, built here so the sample screens do not format money themselves. */
export function sampleFaabLabel(): string {
  return formatMoney(SAMPLE_WAIVER_STATS.faabRemaining);
}
