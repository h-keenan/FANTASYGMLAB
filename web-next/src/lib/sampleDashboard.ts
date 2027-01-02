import type { BriefingItem, DashboardResponse, LeagueTeamRankingsResponse, TeamRanking } from "@/lib/api";
import {
  SAMPLE_DASHBOARD_ITEMS,
  SAMPLE_DASHBOARD_WEEK,
  SAMPLE_GAME_PLAN,
  SAMPLE_PULSE_TEAMS,
  SAMPLE_DAY,
  SAMPLE_ROSTER,
  SAMPLE_TEAM_NAME,
  SAMPLE_TODAY,
  SAMPLE_TRADE,
  SAMPLE_SNAPSHOT,
  SAMPLE_THIS_WEEK_ROWS,
} from "@/lib/sampleLeague";

import type { DecisionSwap } from "@/lib/decisionQueue";
import { buildTeamStatusMatchup, type TeamStatusMatchup, type TeamStatusStanding } from "@/lib/teamStatus";
import type { TodayTradeIdea } from "@/lib/todayView";
import type { DayGame, DayLineupRow } from "@/lib/todayDay";
import { shortPlayerName } from "@/lib/playerNameDisplay";
import { buildTodayOverview, type OverviewNewsItem, type TodayOverview } from "@/lib/todayOverview";
/**
 * Maps the static fictional sample data (lib/sampleLeague.ts) onto the real
 * Dashboard API shapes, so the real DashboardContent modules render it
 * unchanged. Pure and synchronous: no fetch, no storage, no analytics.
 * Mobile twin: mobile/src/lib/sampleDashboard.ts.
 */

/** Stand-in league id. Never sent anywhere: links are blocked in sample mode. */
export const SAMPLE_DASHBOARD_LEAGUE_ID = "sample";

export function sampleBriefingItems(): BriefingItem[] {
  return SAMPLE_DASHBOARD_ITEMS.map((item, index) => ({
    category: item.category,
    headline: item.headline,
    reason: item.reason,
    supporting_context: null,
    destination: item.destination,
    route_player_id: "",
    route_player_name: "",
    route_player_position: "",
    route_player_team: "",
    route_player_tier: "",
    route_player_score: null,
    route_player_injury_status: "",
    mentioned_players: [],
    recommendation_narrative: null,
    presentation: null,
    recommendation_id: `sample-${index}`,
    tier_label: item.tier_label,
  }));
}

export function sampleDashboardResponse(): DashboardResponse {
  const items = sampleBriefingItems();
  return {
    ok: true,
    this_week: {
      mode: "in_season",
      week: SAMPLE_DASHBOARD_WEEK,
      next_action: null,
      rows: SAMPLE_THIS_WEEK_ROWS.map((row) => ({ ...row, player_id: "" })),
    },
    items,
    quiet: false,
    quiet_reason: "",
    team_snapshot: {
      wins: SAMPLE_SNAPSHOT.wins,
      losses: SAMPLE_SNAPSHOT.losses,
      ties: 0,
      health_flag: "Stable",
      key_injuries_summary: "",
      top_injury_impact_summary: "",
      top_injury_impact_players: [],
      injured_starters: SAMPLE_SNAPSHOT.injuredStarters,
      average_age: SAMPLE_SNAPSHOT.averageAge,
      power_rank: SAMPLE_SNAPSHOT.powerRank,
      power_rank_tied: false,
      franchise_rank: SAMPLE_SNAPSHOT.franchiseRank,
      franchise_rank_tied: false,
      starter_rank: SAMPLE_SNAPSHOT.starterRank,
      starter_rank_tied: false,
      bench_rank: SAMPLE_SNAPSHOT.benchRank,
      bench_rank_tied: false,
    } as DashboardResponse["team_snapshot"],
    reason: "",
    // Free-limit / upsell copy is real-account state, so the sample shows none.
    entitlement: { is_premium: true, visible_count: items.length, hidden_count: 0 },
  };
}

export function sampleTeamRankings(): Promise<LeagueTeamRankingsResponse> {
  const teams = SAMPLE_PULSE_TEAMS.map(
    (team, index) =>
      ({
        roster_id: `sample-${index}`,
        team_name: team.team_name,
        avatar_url: null,
        transaction_activity_count: team.transaction_activity_count,
        current_streak: team.current_streak,
      }) as unknown as TeamRanking,
  );
  return Promise.resolve({
    ok: true,
    teams,
    reason: "",
    standings_available: false,
    standings_message: "",
    season: "",
    week_label: "",
    playoff_teams: null,
  });
}

// ---------------------------------------------------------------------------
// Sample Today bento model
// ---------------------------------------------------------------------------

function samplePlayer(id: string) {
  const p = SAMPLE_ROSTER.find((r) => r.id === id) as (typeof SAMPLE_ROSTER)[number];
  return { id: p.id, name: p.name, position: p.position, team: null, tier: null, injuryStatus: null, note: null, stat: null };
}

export interface SampleTodayModel {
  line: TeamStatusMatchup;
  overview: TodayOverview;
  move: { text: string; swap: DecisionSwap };
  /** The sample game day: the games strip and the lineup list, all made up (lib/sampleLeague.ts SAMPLE_DAY). */
  day: { games: DayGame[]; lineup: DayLineupRow[] };
}

/** The sample's score strip and lineup rows, in the same shapes the live matchup read produces (lib/todayDay.ts). */
export function sampleDay(): { games: DayGame[]; lineup: DayLineupRow[] } {
  const games: DayGame[] = SAMPLE_DAY.games.map((g) => ({ key: g.key, away: { ...g.away }, home: { ...g.home }, status: g.status, state: g.state, fictional: true }));
  const lineup: DayLineupRow[] = SAMPLE_DAY.lineup.map((row) => {
    const p = SAMPLE_ROSTER.find((r) => r.id === row.id) as (typeof SAMPLE_ROSTER)[number];
    return { key: `sample-${row.id}`, playerId: null, name: shortPlayerName(p.name), position: p.position, team: null, slot: row.slot, sub: row.game, value: row.value, valueKind: row.kind, injury: row.injury };
  });
  return { games, lineup };
}

/**
 * The sample league's Today, through the real models: the matchup hero's line, the best-move line and the six bento tiles
 * (lineup faces, playoffs ring, a waiver add with its drop, a trade with face stacks, a news item, next week). Pure.
 */
export function sampleTodayModel(nowMs: number = Date.now()): SampleTodayModel {
  const t = SAMPLE_TODAY;
  const line = buildTeamStatusMatchup({
    week: SAMPLE_DASHBOARD_WEEK,
    my_team: { roster_id: "sample-me", team_name: SAMPLE_TEAM_NAME, avatar_url: null, wins: SAMPLE_SNAPSHOT.wins, losses: SAMPLE_SNAPSHOT.losses, ties: 0 },
    opponent: { team_name: t.opponent.name, owner_name: null, avatar_url: null, wins: 3, losses: 3, ties: 0 },
    win_probability: { available: true, probability: t.winPercent / 100, my_projected_total: t.myProjected, opponent_projected_total: t.opponentProjected },
  }) as TeamStatusMatchup;
  const start = samplePlayer(t.move.startId);
  const sit = samplePlayer(t.move.sitId);
  const swap: DecisionSwap = { key: "sample-swap", out: sit, status: "Questionable", reason: "Sample reasoning: usage is falling.", tone: "warning", replacement: start, gain: t.move.gain };
  const standing: TeamStatusStanding = { record: line.myRecord, place: t.standing.place, playoffStatus: null, powerRank: SAMPLE_SNAPSHOT.powerRank, playoffOdds: t.standing.odds, projectedRecord: t.standing.projectedRecord, tone: "neutral" };
  const asset = (p: { id: string; name: string; position: string }) => ({ id: p.id, name: p.name, position: p.position, team: null, tier: null, isPick: false });
  const idea: TodayTradeIdea = { title: SAMPLE_GAME_PLAN[0].headline, send: SAMPLE_TRADE.give.map(asset), receive: SAMPLE_TRADE.get.map(asset), gain: t.trade.gain, partner: SAMPLE_TRADE.partner };
  const add = t.waiver.add;
  const news: OverviewNewsItem = {
    alert_key: "sample-news", title: t.news.title, link: null, event_type: null, read: false,
    matched_player: samplePlayer(t.news.playerId).name, matched_player_id: t.news.playerId, matched_player_position: samplePlayer(t.news.playerId).position, matched_player_team: null, matched_player_tier: null,
    roster_relationship: "bench", published_ts: nowMs / 1000 - t.news.publishedAgoSeconds,
  };
  const byePlayer = samplePlayer(t.bye.playerId);
  const overview = buildTodayOverview({
    lineup: { known: true, swaps: [], openSlots: 0, roster: t.starterIds.map((id) => ({ player_id: id, name: samplePlayer(id).name, position: samplePlayer(id).position, team: null, tier: null })) },
    waiver: { decision: { title: `Add ${add.name}`, summary: t.waiver.reason, players: [{ id: add.id, name: add.name, position: add.position, team: add.team, tier: null, injuryStatus: null, note: null, stat: null }], drop: samplePlayer(t.waiver.dropId) }, bid: t.waiver.bid },
    trade: { idea, ideasLoading: false, tradeWindow: null },
    news: { items: [news], nowMs },
    nextWeek: { currentWeek: SAMPLE_DASHBOARD_WEEK, byes: [{ week: t.bye.week, slot: t.bye.slot, player: { id: byePlayer.id, name: byePlayer.name, position: byePlayer.position, team: null, tier: null } }] },
    playoffs: { standing, teamRank: { value: `#${SAMPLE_SNAPSHOT.powerRank}`, of: SAMPLE_PULSE_TEAMS.length } },
    decisions: [],
  });
  // Mid-Sunday: the lineups are live, so the matchup reads as points (57.7 to 49.0, leading by 8.7) with the projection under them.
  const liveLine: TeamStatusMatchup = { ...line, live: { ...SAMPLE_DAY.live }, stateLabel: "Live", beforeKickoff: false };
  return { line: liveLine, day: sampleDay(), overview, move: { text: `Start ${start.name} over ${sit.name} (+${t.move.gain.toFixed(1)})`, swap } };
}
