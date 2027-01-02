// Twin file: web-next/src/lib/simHomeView.ts and mobile/src/lib/simHomeView.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Fantasy Sim overhaul, phase 1 (docs/ui-patterns.md, "Sim identity home"): the pure view models behind the team-identity hero, the
// "This week" game card, the league feed, the season-arc card, the milestone card, the Trades "who is shopping" row and best fits,
// and the Team-tab rivals / core scorers. Everything is derived from what the sim engine already sends (GET /home, /league,
// /league/rosters, /block, /inbox, /lineup). Nothing here invents a number: a figure the engine does not send is left out
// and listed as a follow-up in the PR, never faked.

import { simAchievementProgressPct, type SimAchievement, type SimAchievementsPayload } from "./simAchievements";
import { shortPlayerName } from "./playerNameDisplay";
import { simProjectionText } from "./simProjection";
import {
  simFmtPts,
  simFmtRecord,
  simOutLine,
  simIsPick,
  simPickLabelText,
  simPickShortLabel,
  simPickSlotHint,
  simPickViaLine,
  simProjNote,
  simTransactionText,
  simTrendText,
  type SimByeAlert,
  type SimGamePlayer,
  type SimChecklistItem,
  type SimGameTone,
  type SimHomeOffer,
  type SimHomeInjury,
  type SimHomeResponse,
  type SimLeagueResponse,
  type SimLeagueRosterTeam,
  type SimPickAsset,
  type SimTradeAsset,
  type SimPos,
  type SimStandingRow,
  type SimTeamBlock,
  type SimTransaction,
  type SimTransactionPlayer,
  type SimTrendRow,
  type SimWaiverSuggestion,
} from "./simGame";

// ---------------------------------------------------------------------------------------------------------------------
// Streak and playoff chip (colour with meaning: green up, amber down, never red)
// ---------------------------------------------------------------------------------------------------------------------

export interface SimStreak {
  /** Signed run length: +3 = three wins in a row, -2 = two losses. */
  signed: number;
  /** "W3" / "L2". */
  code: string;
  /** "3 wins in a row". */
  words: string;
}

/** A streak in plain words: "Won 3 in a row" / "Lost 4 in a row" (never "-4 L streak"). */
export function simStreakText(signed: number): string {
  return `${signed > 0 ? "Won" : "Lost"} ${Math.abs(signed)} in a row`;
}

/** "W3" / "L2" (the engine's streak string) to a signed run. Runs under two are not a streak: null. */
export function simParseStreak(raw: string | null | undefined): SimStreak | null {
  const m = /^\s*([WL])\s*(\d+)\s*$/i.exec(raw ?? "");
  if (!m) return null;
  const n = Number(m[2]);
  if (!Number.isFinite(n) || n < 2) return null;
  const win = m[1].toUpperCase() === "W";
  return { signed: win ? n : -n, code: `${win ? "W" : "L"}${n}`, words: `${n} ${win ? "wins" : "losses"} in a row` };
}

export interface SimChip {
  label: string;
  /** Never "danger": a hard spot is amber, not an error. */
  tone: Exclude<SimGameTone, "danger">;
}

/** The playoff chip: "In +1" (wins over the cut), "Clinched", "Out -2" (amber), "Bye". Null when the engine sent no standing. */
export function simPlayoffChip(standings: SimHomeResponse["standings"] | null | undefined, status?: string | null): SimChip | null {
  if (!standings) return null;
  if (status === "clinched") return { label: "Clinched", tone: "success" };
  if (status === "bye") return { label: "Bye", tone: "success" };
  if (status === "eliminated") return { label: "Out", tone: "warning" };
  const m = standings.margin;
  if (standings.in_playoffs) return { label: typeof m === "number" && m > 0 ? `In +${m}` : "In", tone: "success" };
  return { label: typeof m === "number" && m < 0 ? `Out ${m < 0 ? "−" : ""}${Math.abs(m)}` : "Out", tone: "warning" };
}

// ---------------------------------------------------------------------------------------------------------------------
// Identity hero
// ---------------------------------------------------------------------------------------------------------------------

export interface SimHeroModel {
  name: string;
  /** Its fixed seat in the league (the Sim team id): the crest takes its colour from it. */
  team_id: string | null;
  /** "Season 2 · Week 6 of 14" (the season part only in a dynasty). */
  eyebrow: string;
  record: string | null;
  streak: SimStreak | null;
  rank: number | null;
  teams: number | null;
  rankLabel: string | null;
  playoff: SimChip | null;
  /** "1st in points" when you lead the league in points for; null otherwise (nothing is shown for a middling rank). */
  pointsLine: string | null;
  pointDiff: number | null;
  winsOverCut: number | null;
}

const ORD = (n: number): string => {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
};
export const simOrdinal = ORD;

export function simHeroModel(input: {
  name: string | null | undefined;
  teamId?: string | null;
  home: Pick<SimHomeResponse, "standings" | "matchup" | "week" | "dynasty"> | null | undefined;
  week: number | null | undefined;
  regularWeeks: number | null | undefined;
  fallbackRecord?: { wins: number; losses: number; ties: number } | null;
}): SimHeroModel {
  const { home } = input;
  const rows = home?.standings?.rows ?? [];
  const mine = rows.find((r) => r.is_you) ?? null;
  const record = home?.matchup?.you_record ?? (mine ? { wins: mine.wins, losses: mine.losses, ties: mine.ties } : (input.fallbackRecord ?? null));
  const rank = home?.standings?.your_rank ?? mine?.rank ?? null;
  const teams = rows.length || null;
  const pfLeader = rows.length > 1 ? [...rows].sort((a, b) => b.pf - a.pf)[0] : null;
  const leadsPoints = Boolean(mine && pfLeader && pfLeader.team_id === mine.team_id && mine.pf > 0);
  const week = input.week ?? home?.week ?? null;
  const season = home?.dynasty ? `Season ${home.dynasty.season_no}` : null;
  const weekPart = week ? (input.regularWeeks ? `Week ${week} of ${input.regularWeeks}` : `Week ${week}`) : null;
  return {
    name: input.name ?? "Your team",
    team_id: input.teamId ?? mine?.team_id ?? null,
    eyebrow: [season, weekPart].filter(Boolean).join(" · ") || "Your team",
    record: record ? simFmtRecord(record) : null,
    streak: simParseStreak(mine?.streak ?? home?.matchup?.you_record?.streak),
    rank,
    teams,
    rankLabel: rank ? `#${rank}${teams ? ` of ${teams}` : ""}` : null,
    playoff: simPlayoffChip(home?.standings, mine?.playoff_status),
    pointsLine: leadsPoints ? "1st in points" : null,
    pointDiff: mine ? Math.round((mine.pf - mine.pa) * 10) / 10 : null,
    winsOverCut: home?.standings?.margin ?? null,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// This week
// ---------------------------------------------------------------------------------------------------------------------

export interface SimThisWeekModel {
  week: number;
  playoff: boolean;
  bye: boolean;
  opponentId: string | null;
  opponentName: string | null;
  youProj: number | null;
  oppProj: number | null;
  /** 0..1, clamped so a toss-up never reads as certain. */
  winProb: number | null;
  winLabel: string | null;
  /** The top starters by projection (up to four), healthy ones only. */
  faces: SimGamePlayer[];
  /** "Rival" when the opponent is the next one in the standings next to you or is above you; else null. */
  tag: string | null;
  /** The small line under each side's name: "proj 112.4" in a simulated game, the points so far (or "Not played yet") in a real league. */
  youLine: string;
  oppLine: string;
  /** The label next to the faces. */
  facesLabel: string;
  /** The two big scores of the shared score card (lib/scoreCard.ts): projections in a simulated game, points so far in a real league; null with none (never a made-up 0.0). */
  youScore: number | null;
  oppScore: number | null;
  scoreBasis: "projected" | "live";
  /** "3-6" under each team name; null when the league has none yet. */
  youRecord: string | null;
  oppRecord: string | null;
}

/** The points so far as a number (null until one game has a score). */
function pointsSoFar(players: ReadonlyArray<{ points?: number | null } | null>): number | null {
  const got = players.map((p) => p?.points).filter((n): n is number => typeof n === "number");
  return got.length === 0 ? null : got.reduce((a, b) => a + b, 0);
}

/** "Not played yet" until a game is final, then the provisional total (an opponent's side counts only the players whose game has started). */
export function simPointsSoFar(players: ReadonlyArray<{ points?: number | null } | null>): string {
  const got = players.map((p) => p?.points).filter((n): n is number => typeof n === "number");
  return got.length === 0 ? "Not played yet" : `${simFmtPts(got.reduce((a, b) => a + b, 0))} points`;
}

export function simThisWeekModel(home: Pick<SimHomeResponse, "matchup" | "standings"> | null | undefined, count = 4, projections = true): SimThisWeekModel | null {
  const m = home?.matchup;
  if (!m) return null;
  const opp = m.opponent;
  const prob = typeof m.win_prob === "number" ? Math.min(0.99, Math.max(0.01, m.win_prob)) : null;
  const starters = m.rows
    .map((r) => r.you)
    .filter((p): p is SimGamePlayer => Boolean(p) && p!.status === "healthy" && p!.pos !== "K" && p!.pos !== "DEF")
    .sort((a, b) => (projections ? (b.projection ?? 0) - (a.projection ?? 0) : 0))
    .slice(0, count);
  const mine = home?.standings?.rows.find((r) => r.is_you);
  const oppRow = opp ? home?.standings?.rows.find((r) => r.team_id === opp.team_id) : undefined;
  const close = Boolean(mine && oppRow && Math.abs(oppRow.rank - mine.rank) <= 1);
  return {
    week: m.week,
    playoff: m.kind === "playoff",
    bye: m.bye || !opp,
    opponentId: opp?.team_id ?? null,
    opponentName: opp?.name ?? null,
    youProj: m.you_projection ?? null,
    oppProj: m.opp_projection ?? null,
    winProb: prob,
    winLabel: prob == null ? null : `${Math.round(prob * 100)}% win`,
    faces: starters,
    tag: m.kind === "playoff" ? "Playoffs" : close ? "Rivalry" : null,
    youLine: projections ? `proj ${simProjectionText(m.you_projection)}` : simPointsSoFar(m.rows.map((r) => r.you)),
    oppLine: projections ? `proj ${simProjectionText(m.opp_projection)}` : simPointsSoFar(m.rows.map((r) => r.opp)),
    facesLabel: projections ? `Your top ${starters.length} projected starters` : `Your ${starters.length === 1 ? "starter" : "starters"}`,
    youScore: projections ? (m.you_projection ?? null) : pointsSoFar(m.rows.map((r) => r.you)),
    oppScore: projections ? (m.opp_projection ?? null) : pointsSoFar(m.rows.map((r) => r.opp)),
    scoreBasis: projections ? "projected" : "live",
    youRecord: m.you_record ? simFmtRecord(m.you_record) : null,
    oppRecord: opp?.record ? simFmtRecord(opp.record) : null,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// League feed
// ---------------------------------------------------------------------------------------------------------------------

export type SimFeedKind = "upset" | "trade" | "waiver" | "injury" | "streak" | "move";

export interface SimFeedItem {
  id: string;
  kind: SimFeedKind;
  /** The chip word: "Upset", "Trade", "Injury", "Streak", "Waiver", "Move". */
  label: string;
  tone: Exclude<SimGameTone, "danger">;
  week: number | null;
  teamIds: string[];
  /** The bold lead ("Upset:", a player or team name). */
  lead: string;
  text: string;
  players: SimTransactionPlayer[];
  /** Upsets: the final score. */
  score?: { winnerId: string; loserId: string; winnerPts: number; loserPts: number; winnerRank: number; loserRank: number };
  /** A streak: the last results as W/L, newest last (only the run the engine reports). */
  run?: string[];
}

const KIND_TONE: Record<SimFeedKind, SimFeedItem["tone"]> = { upset: "warning", trade: "success", waiver: "accent", injury: "warning", streak: "success", move: "muted" };
const KIND_LABEL: Record<SimFeedKind, string> = { upset: "Upset", trade: "Trade", waiver: "Waiver", injury: "Injury", streak: "Streak", move: "Move" };
const KIND_ORDER: Record<SimFeedKind, number> = { upset: 0, trade: 1, injury: 2, streak: 3, waiver: 4, move: 5 };

/** A transaction's text usually starts with the team ("End Zone Elite traded ..."): make that the bold lead instead of printing it twice. */
function splitLead(name: string, text: string): { lead: string; text: string } {
  if (name && text.startsWith(name)) return { lead: name, text: text.slice(name.length).trim() };
  return { lead: name, text };
}

function txKind(tx: Pick<SimTransaction, "type" | "kind">): SimFeedKind {
  const k = `${tx.type ?? tx.kind ?? ""}`.toLowerCase();
  if (k.includes("trade")) return "trade";
  if (k.includes("injur")) return "injury";
  if (k.includes("waiver") || k.includes("claim") || k.includes("add") || k.includes("sign")) return "waiver";
  return "move";
}

/** The biggest upset of the played weeks: a lower-ranked team (by the current standings) beating a team at least `minGap` places above it. */
export function simUpsets(league: Pick<SimLeagueResponse, "schedule" | "standings"> | null | undefined, names: Record<string, string>, minGap = 3): SimFeedItem[] {
  const rank: Record<string, number> = {};
  (league?.standings ?? []).forEach((r, i) => {
    rank[r.team_id] = r.rank ?? i + 1;
  });
  const out: { item: SimFeedItem; gap: number }[] = [];
  for (const w of league?.schedule ?? []) {
    if (w.kind === "playoff") continue;
    for (const g of w.games) {
      if (g.home_pts == null || g.away_pts == null || !g.winner) continue;
      const loser = g.winner === g.home ? g.away : g.home;
      const wr = rank[g.winner];
      const lr = rank[loser];
      if (!wr || !lr) continue;
      const gap = wr - lr;
      if (gap < minGap) continue;
      const winnerPts = g.winner === g.home ? g.home_pts : g.away_pts;
      const loserPts = g.winner === g.home ? g.away_pts : g.home_pts;
      const wn = names[g.winner] ?? "A team";
      out.push({
        gap,
        item: {
          id: `upset:${w.week}:${g.home}:${g.away}`,
          kind: "upset",
          label: KIND_LABEL.upset,
          tone: KIND_TONE.upset,
          week: w.week,
          teamIds: [g.winner, loser],
          lead: "Upset:",
          text: `${wn} beat the #${lr} team`,
          players: [],
          score: { winnerId: g.winner, loserId: loser, winnerPts, loserPts, winnerRank: wr, loserRank: lr },
        },
      });
    }
  }
  return out.sort((a, b) => (b.item.week ?? 0) - (a.item.week ?? 0) || b.gap - a.gap).map((x) => x.item);
}

function injuryItems(injuries: readonly SimHomeInjury[] | undefined, youId: string | undefined, week: number | null): SimFeedItem[] {
  return (injuries ?? [])
    .filter((i) => i.out_weeks > 0)
    .sort((a, b) => Number(b.starting) - Number(a.starting) || b.out_weeks - a.out_weeks)
    .map((i) => ({
      id: `injury:${i.player.id}`,
      kind: "injury" as const,
      label: KIND_LABEL.injury,
      tone: KIND_TONE.injury,
      week,
      teamIds: youId ? [youId] : [],
      lead: i.player.name,
      text: `out ${i.out_weeks} week${i.out_weeks === 1 ? "" : "s"}${i.starting ? ", a starter on your team" : ", on your roster"}`,
      players: [{ role: "drop" as const, id: i.player.id, headshot_id: i.player.headshot_id, name: i.player.name, pos: i.player.pos, team: i.player.team }],
    }));
}

function streakItems(standings: readonly SimStandingRow[] | undefined, names: Record<string, string>, week: number | null): SimFeedItem[] {
  const out: SimFeedItem[] = [];
  for (const r of standings ?? []) {
    const s = simParseStreak(r.streak);
    if (!s || s.signed < 4) continue;
    out.push({
      id: `streak:${r.team_id}`,
      kind: "streak",
      label: KIND_LABEL.streak,
      tone: KIND_TONE.streak,
      week,
      teamIds: [r.team_id],
      lead: names[r.team_id] ?? r.name,
      text: `${s.words}`,
      players: [],
      run: Array.from({ length: Math.min(5, s.signed) }, () => "W"),
    });
  }
  return out.sort((a, b) => (b.run?.length ?? 0) - (a.run?.length ?? 0));
}

/** One transaction-log entry as a feed item (the same shape the feed, the Home preview and the "Around the league" fold all use). */
export function simTransactionFeedItem(tx: SimTransaction, index: number, names: Record<string, string>): SimFeedItem {
  const kind = txKind(tx);
  const teamId = typeof tx.team_id === "string" ? tx.team_id : undefined;
  return {
    id: `tx:${index}:${tx.week ?? ""}`,
    kind,
    label: KIND_LABEL[kind],
    tone: KIND_TONE[kind],
    week: typeof tx.week === "number" ? tx.week : null,
    teamIds: teamId ? [teamId] : [],
    ...splitLead(teamId ? (names[teamId] ?? "") : "", simTransactionText(tx)),
    players: tx.players ?? [],
  };
}

export type SimFeedTarget = { kind: "player"; player: SimTransactionPlayer } | { kind: "team"; teamId: string } | { kind: "detail" };

/**
 * What tapping a feed row opens. A story that is about one player (an injury) opens that player's quick view; a story that is only about
 * one team (a streak) opens the team sheet; trades, waiver moves, upsets and everything else open the story's detail sheet (both teams,
 * every player, the score), whose own chips lead on to the player and team sheets.
 */
export function simFeedTarget(item: Pick<SimFeedItem, "kind" | "players" | "teamIds">): SimFeedTarget {
  if (item.kind === "injury" && item.players.length === 1) return { kind: "player", player: item.players[0] };
  if (item.players.length === 0 && item.kind !== "upset" && item.teamIds.length === 1) return { kind: "team", teamId: item.teamIds[0] };
  return { kind: "detail" };
}

/** Screen-reader label of a tappable feed row: the story, then what the tap does. */
export function simFeedOpenLabel(item: Pick<SimFeedItem, "kind" | "label" | "lead" | "text" | "players" | "teamIds">): string {
  const t = simFeedTarget(item);
  const story = `${item.label}. ${item.lead ? `${item.lead} ` : ""}${item.text}`.replace(/\s+/g, " ").trim();
  const action = t.kind === "player" ? `Open ${t.player.name}` : t.kind === "team" ? "Open team" : "Open story";
  return `${story}. ${action}`;
}

/**
 * The league feed from the events the engine already sends: upsets (from the played scores and the standings), trades and waiver
 * moves (the transaction log, with both teams and the players), your injuries, and long win streaks. Newest week first, then by kind.
 */
export function simFeedItems(input: {
  league: Pick<SimLeagueResponse, "schedule" | "standings" | "transactions"> | null | undefined;
  names: Record<string, string>;
  youId?: string;
  injuries?: readonly SimHomeInjury[];
  week?: number | null;
}): SimFeedItem[] {
  const { league, names } = input;
  const items: SimFeedItem[] = [];
  items.push(...simUpsets(league, names).slice(0, 3));
  (league?.transactions ?? []).forEach((tx, i) => {
    if (`${tx.type ?? tx.kind ?? ""}`.toLowerCase() === "rules") return;
    items.push(simTransactionFeedItem(tx, i, names));
  });
  items.push(...injuryItems(input.injuries, input.youId, input.week ?? null));
  items.push(...streakItems(league?.standings, names, input.week ?? null));
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => (b.item.week ?? 0) - (a.item.week ?? 0) || KIND_ORDER[a.item.kind] - KIND_ORDER[b.item.kind] || a.index - b.index)
    .map((x) => x.item);
}

/** The Home preview: at most `limit` rows, one of each kind first (upset, trade, injury) so the three lines are three different stories. */
export function simFeedPreview(items: readonly SimFeedItem[], limit = 3): SimFeedItem[] {
  const picked: SimFeedItem[] = [];
  for (const kind of ["upset", "trade", "injury", "streak", "waiver"] as SimFeedKind[]) {
    const hit = items.find((i) => i.kind === kind && !picked.includes(i));
    if (hit) picked.push(hit);
    if (picked.length === limit) return picked;
  }
  for (const i of items) {
    if (picked.length >= limit) break;
    if (!picked.includes(i)) picked.push(i);
  }
  return picked;
}

export const SIM_FEED_FILTERS = [
  { value: "all", label: "All" },
  { value: "trade", label: "Trades" },
  { value: "injury", label: "Injuries" },
  { value: "upset", label: "Upsets" },
  { value: "streak", label: "Streaks" },
] as const;
export type SimFeedFilter = (typeof SIM_FEED_FILTERS)[number]["value"];

export function simFeedFilter(items: readonly SimFeedItem[], filter: SimFeedFilter): SimFeedItem[] {
  if (filter === "all") return [...items];
  return items.filter((i) => i.kind === filter);
}

// ---------------------------------------------------------------------------------------------------------------------
// Season arc (current standing + margin over the cut: the engine sends no per-week rank history on Home)
// ---------------------------------------------------------------------------------------------------------------------

export interface SimArcModel {
  rank: number | null;
  /** Spots moved since last week (positive = up); null when the engine has no last-week rank (week 1). */
  rankDelta: number | null;
  line: string;
  chip: SimChip | null;
  gamesLeft: number | null;
}

export function simArcModel(home: Pick<SimHomeResponse, "standings"> | null | undefined, playoffTeams: number | null | undefined): SimArcModel | null {
  const s = home?.standings;
  if (!s) return null;
  const mine = s.rows.find((r) => r.is_you);
  const m = s.margin;
  const left = s.games_left ?? null;
  const bits: string[] = [];
  if (typeof m === "number") bits.push(m > 0 ? `${m} win${m === 1 ? "" : "s"} over the cut` : m < 0 ? `${Math.abs(m)} win${m === -1 ? "" : "s"} behind the cut` : "On the cut line");
  if (left != null) bits.push(`${left} game${left === 1 ? "" : "s"} left`);
  if (!bits.length && playoffTeams) bits.push(`Top ${playoffTeams} make the playoffs`);
  return {
    rank: s.your_rank ?? mine?.rank ?? null,
    rankDelta: typeof mine?.rank_delta === "number" ? mine.rank_delta : null,
    line: bits.join(" · "),
    chip: simPlayoffChip(s, mine?.playoff_status),
    gamesLeft: left,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Milestone
// ---------------------------------------------------------------------------------------------------------------------

export interface SimMilestoneModel {
  /** "New milestone · Rare" / "Next milestone · Common". */
  eyebrow: string;
  name: string;
  next: string | null;
  rarity: SimAchievement["rarity"];
  unlocked: boolean;
  achievement: SimAchievement;
  /** How far along the next badge is (0 to 100) for the progress bar; null when none is in progress. */
  nextPct: number | null;
}

/** The newest unlocked badge (with the closest locked one as "Next"), or, with none unlocked, the locked badge nearest to done. */
export function simMilestoneModel(payload: SimAchievementsPayload | null | undefined): SimMilestoneModel | null {
  const items = payload?.items;
  if (!Array.isArray(items) || items.length === 0) return null;
  const unlocked = items.filter((a) => a.unlocked).sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  const locked = items.filter((a) => !a.unlocked && a.progress).sort((a, b) => simAchievementProgressPct(b.progress) - simAchievementProgressPct(a.progress));
  const nextAch = locked[0] ?? null;
  const nextLine = nextAch ? `Next: ${nextAch.name}${nextAch.progress ? `, ${nextAch.progress.text}` : ""}` : null;
  const rarityWord = (r: SimAchievement["rarity"]) => (r === "epic" ? "Epic" : r === "rare" ? "Rare" : "Common");
  if (unlocked[0]) {
    const a = unlocked[0];
    return { eyebrow: `New milestone · ${rarityWord(a.rarity)}`, name: a.name, next: nextLine, rarity: a.rarity, unlocked: true, achievement: a, nextPct: nextAch ? simAchievementProgressPct(nextAch.progress) : null };
  }
  if (nextAch) return { eyebrow: `Next milestone · ${rarityWord(nextAch.rarity)}`, name: nextAch.name, next: nextAch.progress?.text ?? null, rarity: nextAch.rarity, unlocked: false, achievement: nextAch, nextPct: simAchievementProgressPct(nextAch.progress) };
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Rivals and core (Team identity)
// ---------------------------------------------------------------------------------------------------------------------

export interface SimRival {
  teamId: string;
  name: string;
  /** "Rival" (you play them next), "Chasing" (just behind you), "Ahead" (just above you), "Revenge" (beat you). */
  tag: "Rival" | "Chasing" | "Ahead" | "Revenge";
  line: string;
}

export function simRivals(input: {
  standings: readonly SimStandingRow[] | undefined;
  schedule?: SimLeagueResponse["schedule"];
  youId: string | undefined;
  nextOpponentId?: string | null;
  names?: Record<string, string>;
  limit?: number;
}): SimRival[] {
  const rows = input.standings ?? [];
  const mine = rows.find((r) => r.is_you || r.team_id === input.youId);
  if (!mine) return [];
  const nm = (id: string, fallback: string) => input.names?.[id] ?? fallback;
  const out: SimRival[] = [];
  const used = new Set<string>();
  const push = (r: SimRival) => {
    if (used.has(r.teamId) || out.length >= (input.limit ?? 3)) return;
    used.add(r.teamId);
    out.push(r);
  };
  const rec = (r: SimStandingRow) => simFmtRecord(r);
  const next = input.nextOpponentId ? rows.find((r) => r.team_id === input.nextOpponentId) : undefined;
  if (next) push({ teamId: next.team_id, name: nm(next.team_id, next.name), tag: "Rival", line: `#${next.rank} · ${rec(next)} · you play them next` });
  const above = rows.find((r) => r.rank === mine.rank - 1);
  if (above && above.team_id !== next?.team_id) push({ teamId: above.team_id, name: nm(above.team_id, above.name), tag: "Ahead", line: `#${above.rank} · ${rec(above)} · the next spot up` });
  const below = rows.find((r) => r.rank === mine.rank + 1);
  if (below) push({ teamId: below.team_id, name: nm(below.team_id, below.name), tag: "Chasing", line: `#${below.rank} · ${rec(below)} · right behind you` });
  for (const w of [...(input.schedule ?? [])].reverse()) {
    for (const g of w.games) {
      if (g.home_pts == null || g.away_pts == null || !g.winner || g.winner === input.youId) continue;
      if (g.home !== input.youId && g.away !== input.youId) continue;
      const oppId = g.home === input.youId ? g.away : g.home;
      const oppPts = g.home === input.youId ? g.away_pts : g.home_pts;
      const youPts = g.home === input.youId ? g.home_pts : g.away_pts;
      push({ teamId: oppId, name: nm(oppId, "A team"), tag: "Revenge", line: `Beat you ${oppPts.toFixed(0)}-${youPts.toFixed(0)} in Wk ${w.week}` });
    }
  }
  return out;
}

/** Your top scorers this season by points per game (needs two or more games played). */
export function simCoreScorers(players: readonly SimGamePlayer[] | undefined, count = 4): SimGamePlayer[] {
  return [...(players ?? [])]
    .filter((p) => typeof p.ppg === "number" && (p.games ?? 0) >= 1 && p.pos !== "K" && p.pos !== "DEF")
    .sort((a, b) => (b.ppg ?? 0) - (a.ppg ?? 0))
    .slice(0, count);
}

// ---------------------------------------------------------------------------------------------------------------------
// Trades: who is shopping and best fits
// ---------------------------------------------------------------------------------------------------------------------

export interface SimShopper {
  teamId: string;
  name: string;
  /** "Needs QB" / "Selling WR" / "Rebuilding" / "Contending". */
  chip: SimChip;
  looking: SimPos | null;
}

export function simShoppers(block: readonly SimTeamBlock[] | undefined, limit = 3): SimShopper[] {
  const out: SimShopper[] = [];
  for (const t of block ?? []) {
    const sells = t.items[0]?.asset as { pos?: SimPos } | undefined;
    let chip: SimChip;
    if (t.looking_for) chip = { label: `Needs ${t.looking_for}`, tone: "warning" };
    else if (t.items.length > 0 && sells?.pos) chip = { label: `Selling ${sells.pos}`, tone: "success" };
    else if (t.stance === "rebuilding") chip = { label: "Rebuilding", tone: "muted" };
    else if (t.stance === "contending") chip = { label: "Contending", tone: "accent" };
    else if (t.needs[0]) chip = { label: `Needs ${t.needs[0]}`, tone: "warning" };
    else continue;
    out.push({ teamId: t.team_id, name: t.name, chip, looking: t.looking_for ?? t.needs[0] ?? null });
  }
  const rank = (s: SimShopper) => (s.chip.tone === "warning" ? 0 : s.chip.tone === "success" ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b)).slice(0, limit);
}

export interface SimBestFit {
  id: string;
  teamId: string;
  teamName: string;
  /** Bold part first: "Sunday Scaries need a QB." */
  lead: string;
  text: string;
  player: SimGamePlayer;
  /** "give": the player is yours and they need him; "get": the player is theirs and fills your need. */
  direction: "give" | "get";
}

/**
 * Best-fit offers from the rosters the engine sends: a team that needs a position you have spare depth at ("give"), and a team
 * with surplus at a position you need ("get"). One row per team, at most `limit`.
 */
export function simBestFits(teams: readonly SimLeagueRosterTeam[] | undefined, limit = 3): SimBestFit[] {
  const list = teams ?? [];
  const me = list.find((t) => t.is_you);
  if (!me) return [];
  const out: SimBestFit[] = [];
  const used = new Set<string>();
  const spare = (pos: SimPos): SimGamePlayer | null => {
    if (!me.surplus.includes(pos)) return null;
    const mine = me.players.filter((p) => p.pos === pos).sort((a, b) => (b.projection ?? 0) - (a.projection ?? 0));
    const starters = Math.max(1, me.positions.find((p) => p.pos === pos)?.starters ?? 1);
    return mine[starters] ?? null;
  };
  for (const t of list) {
    if (t.is_you || used.has(t.team_id)) continue;
    for (const pos of t.needs) {
      const give = spare(pos);
      if (give) {
        used.add(t.team_id);
        out.push({ id: `give:${t.team_id}:${give.id}`, teamId: t.team_id, teamName: t.name, lead: `${t.name} need a ${pos}.`, text: `You have ${give.name} as ${pos}${starterIndex(me, give)}.`, player: give, direction: "give" });
        break;
      }
    }
  }
  for (const t of list) {
    if (t.is_you || used.has(t.team_id)) continue;
    for (const pos of me.needs) {
      if (!t.surplus.includes(pos)) continue;
      const get = [...t.players].filter((p) => p.pos === pos && p.status !== "out").sort((a, b) => (b.projection ?? 0) - (a.projection ?? 0))[1] ?? t.players.find((p) => p.pos === pos);
      if (get) {
        used.add(t.team_id);
        out.push({ id: `get:${t.team_id}:${get.id}`, teamId: t.team_id, teamName: t.name, lead: `${t.name} have surplus ${pos}s.`, text: `${get.name} would help your ${pos}.`, player: get, direction: "get" });
        break;
      }
    }
  }
  return out.slice(0, limit);
}

function starterIndex(me: SimLeagueRosterTeam, p: SimGamePlayer): string {
  const same = me.players.filter((x) => x.pos === p.pos).sort((a, b) => (b.projection ?? 0) - (a.projection ?? 0));
  const idx = same.findIndex((x) => x.id === p.id);
  return idx >= 0 ? String(idx + 1) : "";
}

/** The weeks left on an inbox offer: "Expires in 1 week" / "Expires this week". */
export function simOfferExpiry(expiresWeek: number, week: number): string {
  const left = expiresWeek - week;
  if (left <= 0) return "Expires this week";
  return `Expires in ${left} week${left === 1 ? "" : "s"}`;
}

/** A short ppg/proj meta line for a face: "WR · 17.2 ppg" (falls back to the projection). */
export function simFaceMeta(p: Pick<SimGamePlayer, "pos" | "ppg" | "projection" | "games">): string {
  if (typeof p.ppg === "number" && (p.games ?? 0) >= 1) return `${p.pos} · ${p.ppg.toFixed(1)} ppg`;
  // A missing projection is a dash, never a made-up 0.0.
  return `${p.pos} · ${typeof p.projection === "number" ? p.projection.toFixed(1) : "-"} proj`;
}

/** The line above a team name on the Team tab: "Your team · Season 2" (the season only in a dynasty). */
export function simTeamIdentityCaption(hero: Pick<SimHeroModel, "eyebrow">): string {
  const season = /Season \d+/.exec(hero.eyebrow)?.[0];
  return season ? `Your team · ${season}` : "Your team";
}

// ---------------------------------------------------------------------------------------------------------------------
// Inbox offer chips
// ---------------------------------------------------------------------------------------------------------------------

export interface SimOfferChip extends SimChip {
  /** A signed projection change (get minus give, per game): drawn as a Delta pill, not a text chip. */
  delta?: number;
}

interface OfferLike {
  you_give: readonly { pos?: string; kind?: string; projection?: number; id: string }[];
  you_get: readonly { pos?: string; kind?: string; projection?: number; id: string }[];
  via_block?: boolean;
}

const isPlayerAsset = (a: { pos?: string; kind?: string }): a is { pos: SimPos; kind?: string; projection?: number; id: string } => a.kind !== "pick" && a.pos !== "PICK" && Boolean(a.pos);

/**
 * The seller's own words on an offer card, or null when they only restate the card's title: the server's fallback line ("Harbor Foxes sent
 * you an offer.") says who is asking, which the card's header already does.
 */
export function simOfferMessage(offer: { message?: string | null; from: { name: string } }): string | null {
  const text = (offer.message ?? "").trim();
  if (!text) return null;
  const bare = text.replace(/[.!\s]+$/, "").toLowerCase();
  const name = offer.from.name.trim().toLowerCase();
  return bare === `${name} sent you an offer` || bare === `${name} sent an offer` ? null : text;
}

/**
 * What an offer does to your roster, from the engine's own needs and surplus: the change in projected points per game
 * (get minus give), a need it fills, a position it thins, a need of theirs you fill, and "from your block". No trade value
 * is shown: the Fantasy Sim never reveals its internal value.
 */
export function simOfferChips(offer: OfferLike, me: Pick<SimLeagueRosterTeam, "needs" | "surplus"> | undefined, partner: Pick<SimLeagueRosterTeam, "needs"> | undefined): SimOfferChip[] {
  const chips: SimOfferChip[] = [];
  const get = offer.you_get.filter(isPlayerAsset);
  const give = offer.you_give.filter(isPlayerAsset);
  const sum = (xs: { projection?: number }[]) => xs.reduce((t, x) => t + (x.projection ?? 0), 0);
  if (get.length > 0 || give.length > 0) {
    const d = Math.round((sum(get) - sum(give)) * 10) / 10;
    chips.push({ label: "proj", tone: d >= 0 ? "success" : "warning", delta: d });
  }
  const filled = get.find((p) => me?.needs.includes(p.pos));
  if (filled) chips.push({ label: `Fills ${filled.pos} need`, tone: "accent" });
  const thinned = give.find((p) => me && !me.surplus.includes(p.pos));
  if (thinned) chips.push({ label: `${thinned.pos} depth −1`, tone: "warning" });
  const theirs = give.find((p) => partner?.needs.includes(p.pos));
  if (theirs) chips.push({ label: `They need ${theirs.pos}`, tone: "muted" });
  return chips;
}

// ---------------------------------------------------------------------------------------------------------------------
// Home rows on the kit (ListRow copy: standings, trade inbox, to-do)
// ---------------------------------------------------------------------------------------------------------------------

export interface SimStandingRowView {
  title: string;
  subtitle: string;
  value: string;
  /** True on the last team that makes the playoffs: the dashed cut line sits under this row. */
  cut: boolean;
  /** One spoken label for the whole tappable row. */
  spoken: string;
}

/** One standings line as ListRow copy: team (and "(you)"), "Rank 4 · W1", the record. */
export function simStandingRowView(row: SimStandingRow, playoffSpots: number, statusLabel = ""): SimStandingRowView {
  const title = row.is_you ? `${row.name} (you)` : row.name;
  const record = simFmtRecord(row);
  const subtitle = [`Rank ${row.rank}`, row.streak || null].filter(Boolean).join(" · ");
  return {
    title,
    subtitle,
    value: record,
    cut: row.rank === playoffSpots,
    spoken: `${title}, rank ${row.rank}, ${record}${statusLabel ? `, ${statusLabel}` : ""}. Open team`,
  };
}

export interface SimOfferRowView {
  title: string;
  subtitle: string;
  value: string;
  spoken: string;
}

const joinNames = (list: readonly { name: string }[]) => list.map((p) => p.name).join(", ");

/** One trade offer as ListRow copy: who sent it, "Give J. Cook. Get C. Lamb", "wk 6". */
export function simOfferRowView(offer: Pick<SimHomeOffer, "from" | "you_give" | "you_get" | "expires_week">): SimOfferRowView {
  const give = joinNames(offer.you_give);
  const get = joinNames(offer.you_get);
  const subtitle = `Give ${give || "nothing"}. Get ${get || "nothing"}`;
  return {
    title: offer.from.name,
    subtitle,
    value: `wk ${offer.expires_week}`,
    spoken: `Trade offer from ${offer.from.name}. ${subtitle}. Expires week ${offer.expires_week}. Open trades`,
  };
}

/** One side of an offer in a line: "J. Cook, 2027 Round 1 · Early" (the collapsed offer card). */
export function simOfferSideLine(assets: readonly SimTradeAsset[]): string {
  if (assets.length === 0) return "Nothing";
  return assets.map((a) => (simIsPick(a) ? simPickShortLabel(a) : simRowName(a))).join(", ");
}

/** The to-do row's trailing chip text. */
export function simChecklistChipLabel(item: Pick<SimChecklistItem, "done" | "severity">): string {
  if (item.done) return "Done";
  return item.severity === "danger" ? "Fix" : item.severity === "accent" ? "New" : "To do";
}

// ---------------------------------------------------------------------------------------------------------------------
// Home lower modules on the kit (ListRow copy: waivers, byes, injuries, hot and cold, the trade spotlight, the feed)
// ---------------------------------------------------------------------------------------------------------------------

type FaceLike = { name: string; pos?: string | null; team?: string | null };

/** "J. Surname": the short name every kit player row leads with (never ellipsized). */
export function simRowName(player: Pick<FaceLike, "name">): string {
  return shortPlayerName(player.name) || "Player";
}

/** "WR · CIN" (free agents say FA). */
function posTeam(player: FaceLike): string {
  return [player.pos, player.team ?? "FA"].filter(Boolean).join(" · ");
}

export interface SimPlayerRowView {
  title: string;
  subtitle: string;
  value?: string;
  valueLabel?: string;
  /** The status chip word for rows that end in a chip instead of a value. */
  badge?: string;
  /** One spoken label for the whole tappable row. */
  spoken: string;
}

/** A waiver target: "J. Chase", "WR · CIN · reason", the gain ("▲ +2.1") and when it applies. */
export function simWaiverRowView(s: Pick<SimWaiverSuggestion, "player" | "gain_now" | "gain_ros" | "reasons">, all = false): SimPlayerRowView {
  const trend = simTrendText(Math.max(s.gain_now, s.gain_ros));
  const value = [trend.arrow, trend.text].filter(Boolean).join(" ");
  const valueLabel = s.gain_now >= s.gain_ros ? "this week" : "per week";
  const reasons = s.reasons.slice(0, all ? undefined : 1);
  const title = simRowName(s.player);
  return {
    title,
    subtitle: [posTeam(s.player), ...reasons].join(" · "),
    value,
    valueLabel,
    spoken: `${title}, ${trend.text} ${valueLabel}. ${reasons.join(". ")}. Open player details`.replace(/\.\s*\./g, "."),
  };
}

/** The player a bye hits: the bye message under the name, "This week" or "Week 7" as the chip. */
export function simByeRowView(a: Pick<SimByeAlert, "player" | "week" | "weeks_away" | "message" | "pos_label" | "covered">): SimPlayerRowView {
  const title = simRowName(a.player);
  const badge = a.weeks_away === 0 ? "This week" : `Week ${a.week}`;
  return { title, subtitle: `${a.pos_label} · ${a.message}`, badge, spoken: `${title}, ${badge}, ${a.covered ? "covered" : "needs cover"}. ${a.message}. Open player details` };
}

/** A cover or fill-in player: position and team, and the projection (or Bye / Out). */
export function simCoverRowView(p: FaceLike & { projection: number | null | undefined; projection_note?: "bye" | "out" | null }, lead = ""): SimPlayerRowView {
  const title = simRowName(p);
  const note = simProjNote(p);
  const value = note ?? simFmtPts(p.projection);
  const valueLabel = note ? undefined : "proj";
  return { title, subtitle: [lead, posTeam(p)].filter(Boolean).join(" · "), value, valueLabel, spoken: `${title}, ${value}${valueLabel ? ` ${valueLabel}` : ""}. Open player details` };
}

/** An injured player: the injury line as the chip, and "In your lineup" or the engine's note under the name. */
export function simInjuryRowView(i: { player: FaceLike & { injury?: string | null }; out_weeks: number; starting: boolean; note: string }): SimPlayerRowView {
  const title = simRowName(i.player);
  const nfl = (i.player as { nfl_status?: string }).nfl_status; // a real league: the NFL's own word (Out, Doubtful, Injured reserve), the same the lineup shows
  const badge = nfl && nfl !== "Active" ? nfl : i.player.injury ? simOutLine({ out_weeks: i.out_weeks, injury: i.player.injury }) : `Out ${i.out_weeks} wk`;
  const subtitle = i.starting ? "In your lineup" : i.note;
  return { title, subtitle, badge, spoken: `${title}, ${badge}. ${subtitle}. Open player details` };
}

/** A hot or cold player: last week's points as the value, the swing against the projection under the name. */
export function simTrendRowView(t: Pick<SimTrendRow, "player" | "last_week" | "delta"> & Partial<Pick<SimTrendRow, "basis">>): SimPlayerRowView {
  const trend = simTrendText(t.delta);
  const swing = [trend.arrow, trend.text].filter(Boolean).join(" ");
  const title = simRowName(t.player);
  const value = simFmtPts(t.last_week);
  const [short, long] = t.basis === "season_average" ? ["vs his average", "his season average"] : ["vs proj", "the projection"];
  return { title, subtitle: `${posTeam(t.player)} · ${swing} ${short}`, value, valueLabel: "last week", spoken: `${title}, ${value} points last week, ${swing} against ${long}. Open player details` };
}

/** The "Trade to know" row: headline, the story line, the week. */
export function simSpotlightRowView(spot: { week: number; headline: string; text: string; team_a: { name: string }; team_b: { name: string } }) {
  return {
    title: spot.headline,
    subtitle: spot.text,
    value: `Wk ${spot.week}`,
    spoken: `Trade to know, week ${spot.week}. ${spot.headline}. ${spot.team_a.name} and ${spot.team_b.name}. Open trade`,
  };
}

/** One player in the spotlight trade: "get" or "give" as the chip. */
export function simSpotlightPlayerView(p: FaceLike & { role: string }): SimPlayerRowView {
  const title = simRowName(p);
  return { title, subtitle: posTeam(p), badge: p.role, spoken: `${title}, ${p.role}. Open player details` };
}

/** A feed line as ListRow copy: "Lead text" as the title, the kind (or week) chip trailing. */
export function simFeedRowView(item: Pick<SimFeedItem, "lead" | "text" | "label" | "week">, showWeek = false): { title: string; badge: string } {
  return { title: [item.lead, item.text].filter(Boolean).join(" "), badge: showWeek && item.week != null ? `Wk ${item.week}` : item.label };
}

// ---------------------------------------------------------------------------------------------------------------------
// League tab, Recap tab and your picks on the kit (ListRow copy)
// ---------------------------------------------------------------------------------------------------------------------

/** A League-tab standings line: the home line plus points for and against, the playoff status as the caption under the record. */
export function simLeagueStandingRowView(row: SimStandingRow, playoffSpots: number, statusLabel = ""): SimStandingRowView & { valueLabel?: string } {
  const base = simStandingRowView(row, playoffSpots, statusLabel);
  return { ...base, subtitle: [base.subtitle, `${simFmtPts(row.pf)} PF`, `${simFmtPts(row.pa)} PA`].join(" · "), valueLabel: statusLabel || undefined };
}

/** A recap injury: the injury line as the chip, "Your team" (or the position and team) under the name. */
export function simRecapInjuryRowView(i: { player: FaceLike; weeks: number; injury?: string | null; is_yours: boolean }): SimPlayerRowView {
  const title = simRowName(i.player);
  const badge = simOutLine({ out_weeks: i.weeks, injury: i.injury ?? undefined });
  const subtitle = [posTeam(i.player), i.is_yours ? "Your team" : null].filter(Boolean).join(" · ");
  return { title, subtitle, badge, spoken: `${title}, ${badge}. ${subtitle}. Open player details` };
}

/** One of your recap waiver claims: Won or Lost as the chip, the drop and the lost reason under the name. */
export function simRecapWaiverRowView(w: { add: FaceLike; ok: boolean; drop?: FaceLike | null; reason?: string | null; auto?: boolean; note?: string }): SimPlayerRowView {
  const title = simRowName(w.add);
  const badge = w.auto ? "Auto" : w.ok ? "Won" : "Lost";
  const subtitle = [w.auto && w.note ? w.note : posTeam(w.add), w.drop ? `drops ${simRowName(w.drop)}` : null, !w.ok && w.reason ? w.reason.replace(/_/g, " ") : null].filter(Boolean).join(" · ");
  return { title, subtitle, badge, spoken: `${title}, ${badge}. ${subtitle}. Open player details` };
}

/** One of your picks as ListRow copy: "2027 Round 1 (early)", the round as the chip, where it came from under it. */
export function simPickRowView(pick: SimPickAsset, draftYear?: number | null): { title: string; subtitle: string; badge: string; label: string; detail: string | null } {
  const label = simPickLabelText(pick);
  const subtitle = [simPickViaLine(pick), simPickSlotHint(pick, draftYear)].filter(Boolean).join(" · ");
  return { title: label, subtitle, badge: `R${pick.round}`, label, detail: subtitle || null };
}
