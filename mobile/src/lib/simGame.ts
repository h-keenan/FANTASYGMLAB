/**
 * Fantasy Sim: the GM Game. Shared types and pure presentation helpers for the
 * interactive, turn-based game (docs/fantasy-sim-api.md, "GM game" half;
 * design in docs/fantasy-sim-game-design.md). Web and mobile hold a
 * byte-identical copy of this file (scripts/check_lib_twins.mjs), so it has no
 * imports and no platform code: every screen renders from these shapes and
 * formatters and never restates a rule the backend already decided.
 *
 * Not to be confused with lib/simPresentation.ts, the Season Forecast
 * forecast (a one-tap read on a real league). The game is standalone: nothing here
 * reads or writes real league data.
 */

import { bandSimNoRedTone, probabilityBand } from "./verdictTone.ts";
import { SIM_WATCH_DEFAULTS } from "./simWatch.ts";
import { gradeBand } from "./colorMeaning.ts";
import { simErrorText } from "./simErrorText.ts";
import { simStartsPlayoffs } from "./simLayout.ts";
import type { SimAttributeGrade, SimGradeLetter } from "./simGrade";
import type { FilterGroup } from "./filterSheet";
import type { SimAchievementsPayload, SimRecapAchievements } from "./simAchievements";
import type { ReviewGlyph } from "./simReview";
import type { DepthChartData, InjuryRecordData } from "./playerDepthInjury";

// ---------------------------------------------------------------------------
// Envelope, gating and reasons

export type SimGameStatus = "drafting" | "in_season" | "playoffs" | "offseason" | "complete";
export type SimGamePhase = "draft" | "regular_season" | "playoffs" | "offseason" | "complete";
export type SimScoring = "ppr" | "half" | "std";
export type SimDifficulty = "easy" | "normal" | "hard";
export type SimTiebreaker = "points_for" | "head_to_head";
export const SIM_TIEBREAKER_LABELS: Record<SimTiebreaker, string> = { points_for: "Points for", head_to_head: "Head-to-head" };
export type SimPos = "QB" | "RB" | "WR" | "TE" | "K" | "DEF";
export type SimSlot = "QB" | "RB" | "WR" | "TE" | "FLEX" | "WRRB_FLEX" | "REC_FLEX" | "SUPER_FLEX" | "K" | "DEF";
/** League mode: redraft (one season) or dynasty (several seasons with an offseason, rookie draft and picks). */
export type SimMode = "redraft" | "dynasty";
/** How a new game starts: a fresh draft, or a real league's rosters (read-only import). */
export type SimStartKind = "fresh" | "league";
/** "Use my league as a starting point" only: where the league's game begins. "preseason" (the default) plays the whole season;
 * "current" picks up at the real league's current week with its real record, lineups and played weeks (server: start_point). */
export type SimStartPoint = "preseason" | "current";
export const SIM_START_POINT_LABELS: Record<SimStartPoint, string> = { preseason: "Preseason", current: "Current point" };
/** The one line under the Start-from choice. */
export const SIM_START_POINT_NOTE =
  "Current point in the season opens at your league's real week with its record, lineups and results so far. In the offseason it starts at Week 1.";
/** "Use my league as a starting point": the optional choice, and the only place a Sleeper connection is ever asked for. */
export const SIM_START_NEW_LABEL = "Start a new league";
export const SIM_START_LEAGUE_LABEL = "Use my league";
export const SIM_START_LEAGUE_NOTE = "Optional. Play one of your own Sleeper leagues forward instead of drafting a new one. Nothing changes in your real league.";
export const SIM_START_CONNECT_NOTE = "You have not connected a Sleeper league yet. Only this option needs one; starting a new league does not.";

export interface SimGameUpsell {
  title: string;
  body: string;
}

/** `preview` is null for Pro. Free gets ONE full season (draft, every week, playoffs); `paywalled` is true once it is over.
 * `weeks_left` / `paywall_week` are only an estimate kept for older builds. */
export interface SimGamePreview {
  free_season?: boolean;
  weeks_left: number;
  paywall_week: number;
  paywalled: boolean;
  /** Only when a game past the free season is stopped because the plan is not Pro: where it stopped. Nothing is lost. */
  paused?: { season_no: number; week: number; offseason: boolean } | null;
}

/** Fields every /v1/sim/games* body carries (success or not-ready). */
export interface SimGameEnvelope {
  ok?: boolean;
  reason?: string;
  error?: string;
  /** Plain sentence the engine wrote for a rule `reason` (not-ready states). */
  message?: string;
  /** Coarse diagnostic code on sim_storage_unavailable (conflict, timeout, http_5xx, constraint, rls ...). */
  detail?: string;
  is_premium?: boolean;
  upsell?: SimGameUpsell | null;
  preview?: SimGamePreview | null;
  /** Small actions (claim, cancel, cut, lineup, trade, inbox) return the header slice they changed. */
  delta?: SimGameDelta;
  /** On `game_limit_reached`. */
  max_games?: number;
  /** On `wrong_phase`. */
  phase?: string;
  /** On `roster_over_limit`. */
  cuts_needed?: number;
  /** On `roster_full` (adding while over the limit): how many players over. */
  over_by?: number;
}

export interface SimPlayerOwner {
  type: "you" | "ai" | "free_agent";
  team_id?: string | null;
  name?: string | null;
}

/** A player or pick on a trade block (the user's, or an AI team's this week): present on a row only when it is on one. */
export interface SimBlockMark {
  /** The team shopping him. */
  by: string;
  mine: boolean;
  /** The position that team says it is looking for. */
  looking_for: SimPos | null;
  /** "On your block", "Selling depth", "Selling a veteran", "Moving a pick". */
  why: string;
}

export interface SimGamePlayer {
  id: string;
  /** A real NFL league only (see lib/simReal.ts): his game's kickoff, whether it has started, a bye this week, his NFL status and his points once his game is final. */
  kickoff_at?: string | null;
  locked?: boolean;
  bye?: boolean;
  nfl_status?: string;
  on_waivers?: boolean;
  points_state?: "not_played" | "provisional" | "final";
  points?: number | null;
  /** Trade block (block_v 1+ games only). */
  block?: SimBlockMark;
  /** A friends league: his person marked him Untouchable (public). Never cut, never traded by the AI, in no offer. Absent otherwise. */
  untouchable?: boolean;
  /** Sleeper player id to fetch a photo with; null for defenses and synthetic players. */
  headshot_id?: string | null;
  name: string;
  pos: SimPos;
  /** NFL team. */
  team: string | null;
  age: number | null;
  /** Age to a tenth when the server sends it; rows fall back to `age`. */
  age_decimal?: number | null;
  adp: number | null;
  /**
   * Letter grade (A+ .. F, 12 bands): the ONLY overall rating the Fantasy Sim shows (modules/sim/game_grades.py). A noisy,
   * coarse band of the model's hidden rating, never the rating itself. Null for a pick or a position pool too thin to grade.
   * The server sends no numeric overall, no trade value and no value-derived rank.
   */
  grade?: SimGradeLetter | null;
  /** [low, high] when the scouts are unsure (rookies): the grade could be anywhere in this band range. */
  grade_range?: [SimGradeLetter, SimGradeLetter] | null;
  /** True when the grade is a scouting estimate (rookies): the UI adds a "?". */
  grade_uncertain?: boolean;
  /** Position attribute grades (player detail only). Independent of the overall: they do not add up to it. */
  attributes?: SimAttributeGrade[];
  /** Expected per-game points for the next game he can play, given his NFL team's depth chart and who is out. */
  projection: number;
  /** "bye" or "out" when he is not projected any points this week (projection is then 0); null when he plays. In-season only. */
  projection_note?: "bye" | "out" | null;
  /** What he projects for his next game (shown nowhere as "this week" while he is on a bye or out). */
  next_projection?: number;
  /** Per-game mean when healthy (the projection is 0.0 for an injured player this week). */
  ros_mean?: number | null;
  /** Team-level role (new games only): one fill-in per injured starter; the other backups show baseline numbers. */
  role?: SimPlayerRole | null;
  floor: number;
  ceiling: number;
  status: "healthy" | "out" | "bye";
  /** status_v 1+: the game-day status he is listed with for the week to be played. It never says whether he plays; that is settled at kickoff. */
  game_day?: "questionable" | "doubtful" | null;
  out_weeks: number;
  /** injury_v 1+: what he is out with ("Hamstring"), and the one line every surface shows ("Hamstring · out 4 wks"). Absent on a save from before it. */
  injury?: string | null;
  injury_label?: string | null;
  bye_week: number | null;
  owner?: SimPlayerOwner | null;
  last_week?: number | null;
  season_points?: number | null;
  games?: number;
  ppg?: number | null;
  /** Dynasty / reserves engine (1.2.0); older saves omit these. */
  kind?: "player";
  /** Where the player sits: active roster, IR or the taxi squad. */
  squad?: SimSquad | null;
  taxi_eligible?: boolean;
  rookie?: boolean;
  /** True for a simulated (not real NFL draft) rookie. */
  generated?: boolean;
}

/** A player's role on his NFL team's depth chart in his next game (player-model-3 games; older saves omit it). */
export interface SimPlayerRole {
  kind: "starter" | "fill_in" | "backup" | "bench" | "out";
  /** "Starting while Hurts is out" / "Filling in for X" / "Backup"; null for a normal starter. */
  label: string | null;
  covering?: string | null;
  covering_name?: string | null;
  /** What he would average if he started (the old, role-free projection). */
  if_starts: number;
  week?: number | null;
}

/** The role chip for a row, or null when the player has the ordinary role. */
export function simRoleBadge(player: { role?: SimPlayerRole | null }): { label: string; tone: SimGameTone } | null {
  const role = player.role;
  if (!role || !role.label) return null;
  return { label: role.label, tone: role.kind === "fill_in" ? "accent" : "muted" };
}

/** The small block chip a list row carries (via the shared row's tags slot): "Your block" / "On block" (short, so it fits the row beside the owner tag). */
export function simBlockTag(player: { block?: SimBlockMark | null }): { key: string; label: string; tone: SimGameTone } | null {
  const b = player.block;
  if (!b) return null;
  return { key: "block", label: b.mine ? "Your block" : "On block", tone: "accent" };
}

/** The "Untouchable" chip a marked player carries (the row and the sheet draw it with a small shield). */
export function simUntouchableTag(player: { untouchable?: boolean | null }): { key: string; label: string; tone: SimGameTone } | null {
  return player.untouchable ? { key: "untouchable", label: "Untouchable", tone: "accent" } : null;
}

/** Tags for a Players-list row: the block chip, the Untouchable chip, the owner, then the role chip (fill-in / backup). */
export function simPlayerTags(player: SimGamePlayer): { key: string; label: string; tone: SimGameTone }[] | undefined {
  const tags: { key: string; label: string; tone: SimGameTone }[] = [];
  const blockTag = simBlockTag(player);
  if (blockTag) tags.push(blockTag);
  const marked = simUntouchableTag(player);
  if (marked) tags.push(marked);
  if (player.owner) tags.push({ key: "owner", label: simOwnerLabel(player.owner), tone: simOwnerTone(player.owner) });
  const role = simRoleBadge(player);
  if (role) tags.push({ key: "role", label: role.label, tone: role.tone });
  return tags.length ? tags : undefined;
}

/** "If he starts: 13.5 pts" for a fill-in or backup: the separate hint next to the expected projection. */
export function simIfStartsHint(player: { role?: SimPlayerRole | null }): string | null {
  const role = player.role;
  if (!role || (role.kind !== "fill_in" && role.kind !== "backup")) return null;
  return `If he starts: ${simFmtPts(role.if_starts)} pts`;
}

/** Where one of your players sits. Picks report "picks". */
export type SimSquad = "roster" | "ir" | "taxi" | "picks";

/** A draft pick shaped like a player row (kind "pick"; the trade builder treats both as assets). */
export interface SimPickAsset extends Omit<SimGamePlayer, "pos" | "kind" | "squad" | "team"> {
  kind: "pick";
  pos: "PICK";
  team: string | null;
  squad?: "picks";
  /** "pick:<year>:<round>:<original team id>". */
  id: string;
  season: number;
  round: number;
  orig_team_id: string;
  orig_team_name: string;
  slot_hint: SimPickSlotHint | null;
  /** The engine's own name for the pick, e.g. "2027 Round 1 (early)". */
  label?: string;
  /** The season the pick's rookies play their first year in, "S2 2027". */
  season_label?: string;
  /** Set on GET /picks rows: true when the holder is also the original owner. */
  own?: boolean;
  /** A pick of the draft being run (dtrade_v 1): its number, and whether it can move now (the pick on the clock and used picks cannot). */
  draft?: SimDraftPickInfo;
}

export interface SimDraftPickInfo {
  pick_number: number;
  round: number;
  in_round: number;
  text: string;
  picks_away: number;
  movable: boolean;
  why_not: string | null;
}

/** What the draft room needs to show trading (only on a game made with draft trades). */
export interface SimDraftTradeBlock {
  open: boolean;
  rules: string;
  locked_pick: SimPickAsset | null;
  your_picks: SimPickAsset[];
  offers: SimInboxItem[];
  roster_limit: number;
  slots: number;
}

/** What one team could put in a draft trade right now. */
export interface SimDraftTradeAssetsResponse extends SimGameEnvelope {
  teams?: { team_id: string; name: string; is_you: boolean; picks: SimPickAsset[]; players: SimGamePlayer[] }[];
  locked_pick?: string | null;
  rules?: string;
  /** Every team in the shape of the rosters page (one read feeds both the picks and the partner list of the builder). */
  roster_teams?: SimLeagueRosterTeam[];
}

export type SimPickSlotHint = "early" | "mid" | "late";

/** A player or a pick: what a trade side holds. */
export type SimTradeAsset = SimGamePlayer | SimPickAsset;

export interface SimGameTeamLine {
  team_id: string;
  name: string;
  wins: number;
  losses: number;
  ties: number;
  pf: number;
  pa: number;
  rank: number | null;
  seed: number | null;
}

export interface SimGameSettings {
  teams: number;
  scoring: SimScoring;
  difficulty: SimDifficulty;
  regular_weeks: number;
  playoff_teams: number;
  playoff_weeks: number;
  trade_deadline_week: number;
  roster_limit: number;
  /** Roster-limit rule generation: 1+ = the soft limit (over the limit only blocks adding players); absent = a save from before it. */
  limit_v?: number;
  /** Helper generation: 1+ = the draft hint and Auto-pick use public information only (ADP, need, byes, shown grade); absent = a save from before it. */
  hint_v?: number;
  rounds: number;
  slots: SimSlot[];
  user_slot: number;
  auto_lineup: boolean;
  /** Draft & Watch: 1+ = the waivers and trades below play themselves; absent = an ordinary game (see lib/simWatch.ts). */
  watch_v?: number;
  watch_waivers?: string;
  watch_trades?: string;
  /** League shape (older saves omit these; use simSettingsView). */
  mode?: SimMode;
  te_premium?: number;
  superflex?: boolean;
  /** Flex eligibility; omitted on every save made with the standard RB/WR/TE flex. */
  flex_type?: SimFlexType;
  wr_slots?: SimWrSlots;
  /** 1 = kickers and defenses can be traded; older saves omit it and never could. */
  kd_v?: number;
  /** 1 = a kicker / defense trades like any position (valued by the upgrade, the worse one cut, blockable); older saves omit it. */
  pos_v?: number;
  include_k?: boolean;
  include_def?: boolean;
  bench?: number;
  start?: SimStartKind;
  /** First week played: set only on a league game that picked up from the real league's current week (absent = Week 1). */
  start_week?: number;
  /** Standings/seed tiebreak after record (older saves omit it and used head_to_head). */
  tiebreaker?: SimTiebreaker;
  /** IR / taxi squads (saves from before game engine 1.2.0 omit all of these). */
  reserve_v?: number;
  /** Trade block version (1+): the block exists in this game. */
  block_v?: number;
  ir_slots?: number;
  taxi_slots?: number;
  taxi_years?: number;
  /** Dynasty only. */
  seasons?: number;
  start_year?: number;
  pick_years?: number;
  rookie_rounds?: number;
  dynasty_v?: number;
}

export interface SimGameThisWeek {
  week: number;
  opponent: { team_id: string; name: string; persona_id: string } | null;
  bye: boolean;
  your_projection: number;
  opponent_projection: number;
}

export interface SimGamePending {
  claims: number;
  inbox: number;
  lineup_warnings: number;
  roster_size: number;
  roster_limit: number;
  /** Players beyond the limit. Whether that blocks Advance depends on `limit_blocks`. */
  cuts_needed: number;
  /** False in saves with the soft roster limit: over the limit only blocks adding players. Absent (old server) means it blocks. */
  limit_blocks?: boolean;
}

/** True when being over the limit stops Advance / Start season (a save from before the soft limit); false when it only blocks adding players. */
export function simLimitBlocks(x: { limit_blocks?: boolean } | null | undefined): boolean {
  return x?.limit_blocks !== false;
}

/** The compact, non-blocking note for a roster over the limit (soft-limit saves). */
export function simOverLimitNote(over: number): string {
  return `Over the limit by ${over}: cut or trade to add players.`;
}

export interface SimGame {
  id: string;
  status: SimGameStatus;
  /** Week to be played next (0 while drafting). */
  week: number;
  phase: SimGamePhase;
  round: number | null;
  seed: number;
  engine_version: string;
  scoring_model?: string;
  settings: SimGameSettings;
  /** Auto-manage my lineup: the game's switch (absent on an older server), and whether this week's lineup was set by hand. */
  auto_manage?: boolean;
  lineup_edited?: boolean;
  /** How the snapshot approximates the real league (league games): "trade_deadline_passed", "schedule_estimated_weeks:9,10", ... */
  notes?: string[];
  you: SimGameTeamLine | null;
  this_week: SimGameThisWeek | null;
  pending: SimGamePending | null;
  can_trade: boolean;
  trade_deadline_week: number;
  /** Dynasty games only (null or absent otherwise). */
  dynasty?: SimDynastyBlock | null;
  /** True only for a Daily Season game: one try, no undo, revert or Realism update, no second season or Pro offer. Absent otherwise. */
  daily?: boolean;
  /** The Realism update state: what is in force, what an update would switch on, the settings history (absent on an older server). */
  rules?: SimRealismInfo | null;
  grade_letter: string | null;
  created_at: string;
  updated_at: string;
}

/** When a rule from a Realism update takes effect: "now" (decisions after the update), "week" (the next simulated week), "season" (the next offseason). */
export type SimRealismBoundary = "now" | "week" | "season";

export interface SimRealismFlag {
  flag: string;
  value: number;
  label: string;
  body: string;
  boundary: SimRealismBoundary;
  /** Server copy for the boundary: "Right away", "From the next simulated week", "From the next offseason". */
  when: string;
  /** Scheduled rules only: the first dynasty season built under it. */
  from_view?: number;
}

export interface SimRealismInfo {
  /** 0 = the game as it was created; +1 per Realism update. */
  rules_version: number;
  /** True while at least one rule is off and the game is not finished: the update is on offer. */
  eligible: boolean;
  pending: SimRealismFlag[];
  /** Rules an update already scheduled for a later season (not yet in force). */
  scheduled: SimRealismFlag[];
  in_force: Record<string, number>;
  history: { seq: number; week: number; season_no: number; flags: string[] }[];
  note: string;
}

export interface SimRealismResponse extends SimGameEnvelope {
  /** False when the game was already current (nothing was appended). */
  upgraded: boolean;
  flags: string[];
  settings: SimGameSettings;
  rules: SimRealismInfo;
}

/** The slice of `SimGame` a small action can change, returned with the action's own response so the
 *  header updates without refetching the whole game (see `simApplyDelta`). */
export interface SimGameDelta {
  status: SimGameStatus;
  week: number;
  pending: SimGamePending;
  can_trade: boolean;
}

/** How long after an action's delta the screen skips its own full reload, and how long it then waits to confirm in the background. */
export const SIM_DELTA_FRESH_MS = 2000;
export const SIM_RECONCILE_MS = 1500;

/** `game` with an action's delta applied. A delta from a different week or phase (the game moved on
 *  underneath) is ignored: that case needs the full reload. Returns the same object when nothing changed. */
export function simApplyDelta(game: SimGame, delta: SimGameDelta | null | undefined): SimGame {
  if (!delta || delta.week !== game.week || delta.status !== game.status) return game;
  const same = game.can_trade === delta.can_trade && JSON.stringify(game.pending) === JSON.stringify(delta.pending);
  return same ? game : { ...game, pending: delta.pending, can_trade: delta.can_trade };
}

/** `items` without the one with `id` (optimistic cancel / decline); same array when it is not there. */
export function simWithout<T extends { id: string }>(items: readonly T[], id: string): T[] {
  return items.some((i) => i.id === id) ? items.filter((i) => i.id !== id) : (items as T[]);
}

/** A trade offer that was just answered: kept in the list for a beat (`simKeepResolved`) so its card can collapse into a "Trade completed" / "Declined" row. */
export interface SimResolvedOffer<T> {
  item: T;
  kind: "accepted" | "declined";
  index: number;
}

/** The server's `items` with each still-resolving offer put back at its old position (unless the server still lists it). */
export function simKeepResolved<T extends { id: string }>(items: readonly T[], resolved: Readonly<Record<string, SimResolvedOffer<T>>>): T[] {
  const out = [...items];
  const ids = new Set(out.map((i) => i.id));
  const pending = Object.values(resolved)
    .filter((r) => !ids.has(r.item.id))
    .sort((a, b) => a.index - b.index);
  for (const r of pending) out.splice(Math.min(r.index, out.length), 0, r.item);
  return out;
}

/** A claim shown the instant the user taps Queue; the server's list replaces it when the call returns. */
export function simOptimisticClaim(add: SimGamePlayer, drop: SimGamePlayer | null, startSlot: SimSlot | null): SimWaiverClaim {
  return { id: `pending-${add.id}`, add, drop, start_slot: startSlot };
}

/** The small dynasty block every game payload carries. */
export interface SimDynastyBlock {
  season_no: number;
  seasons: number;
  year: number;
  /** "review" | "rookie_draft" | "cutdown" during the offseason, else null. */
  stage: SimOffseasonStage | null;
  picks_held: number;
  titles: number;
  /** True while playing the final season. */
  last_season: boolean;
}

/** The cheap list row from GET /v1/sim/games. */
export interface SimGameLite {
  id: string;
  seed: number;
  engine_version: string;
  settings: Partial<SimGameSettings>;
  status: SimGameStatus;
  current_week: number;
  difficulty: SimDifficulty;
  grade_letter: string | null;
  event_count: number;
  created_at: string;
  updated_at: string;
}

export interface SimGamePersona {
  id: string;
  label: string;
  blurb: string;
}

export interface SimGameOptionsResponse extends SimGameEnvelope {
  engine_version?: string;
  max_games?: number;
  /** Free only: the account's one free season was already started (deleting the game does not restart it). */
  free_season_used?: boolean;
  options?: {
    mode?: { values: SimMode[]; default: SimMode; modes?: { id: SimMode; label: string; available: boolean; requires_pro?: boolean }[] };
    teams: { values: number[]; default: number };
    scoring: { values: SimScoring[]; default: SimScoring };
    te_premium?: { values: number[]; default: number };
    superflex?: { default: boolean };
    flex_type?: { values: SimFlexType[]; default: SimFlexType; slots?: Record<SimFlexType, SimSlot> };
    wr_slots?: { values: SimWrSlots[]; default: SimWrSlots };
    include_k?: { default: boolean };
    include_def?: { default: boolean };
    bench?: { min: number; max: number; default: number };
    difficulty: { values: SimDifficulty[]; default: SimDifficulty };
    user_slot: { min: number; max: number; default: number | null };
    auto_lineup: { default: boolean };
    /** Preset fantasy-style team names for a fresh league. */
    team_names?: { values: string[]; max_length: number };
    tiebreaker?: { values: SimTiebreaker[]; default: SimTiebreaker };
    ir_slots?: { min: number; max: number; default: number };
    taxi_slots?: { min: number; max: number; default: number; default_dynasty?: number };
    taxi_years?: { values: number[]; default: number };
    /** Dynasty only. */
    seasons?: { values: number[]; default: number };
    rookie_rounds?: { values: number[]; default: number };
    /** League start only: preseason (default) or the league's current week. */
    start_point?: { values: SimStartPoint[]; default: SimStartPoint };
  };
  /** What Free includes (the enforced limits), so a screen can say it before anyone starts. */
  free_plan?: { seasons: number; games: number; pro_games: number; pro_start_points?: SimStartPoint[] };
  dynasty?: { pick_years: number; max_seasons: number; start_year: number };
  /** Lineup rule the setup form mirrors to show roster size and draft rounds. */
  layout?: { base_slots: SimSlot[]; draft_spare_spots: number };
  start_modes?: { id: string; available: boolean; reason?: string }[];
  season?: {
    regular_weeks: number;
    playoff_weeks: number;
    playoff_teams: number;
    trade_deadline_week: number;
    roster_limit: number;
    draft_rounds: number;
    slots: SimSlot[];
  };
  personas?: SimGamePersona[];
}

/** One team of a real league, for the "which team is yours" picker. Always sent back by `roster_id`. */
export interface SimImportTeam {
  roster_id: string;
  team_name: string;
  owner_name: string;
  /** Sleeper avatar (CDN url and id); empty when the team has none. */
  avatar_url?: string;
  avatar_id?: string;
  wins: number;
  losses: number;
  ties: number;
  points_for: number;
  rank: number;
  is_you: boolean;
}

export interface SimLeagueTeamsResponse extends SimGameEnvelope {
  league_id?: string;
  league_name?: string;
  season?: string;
  /** The account's own roster, or null when it could not be identified. */
  you_roster_id?: string | null;
  teams?: SimImportTeam[];
}

export interface SimGameCreateBody {
  teams?: number;
  scoring?: SimScoring;
  te_premium?: number;
  superflex?: boolean;
  flex_type?: SimFlexType;
  wr_slots?: SimWrSlots;
  include_k?: boolean;
  include_def?: boolean;
  bench?: number;
  tiebreaker?: SimTiebreaker;
  mode?: SimMode;
  /** Dynasty: 3, 4 or 5 seasons (the cap). */
  seasons?: number;
  rookie_rounds?: number;
  ir_slots?: number;
  taxi_slots?: number;
  taxi_years?: number;
  difficulty?: SimDifficulty;
  user_slot?: number | null;
  auto_lineup?: boolean;
  /** Draft & Watch: a mock draft, then the season plays itself on these sliders (fresh redraft only). */
  watch?: boolean;
  watch_waivers?: string;
  watch_trades?: string;
  team_name?: string;
  /** Fresh league: let the server pick a preset name. */
  random_team_name?: boolean;
  /** "league": start from a real league's rosters (read-only). */
  start?: SimStartKind;
  league_id?: string;
  roster_id?: string;
  /** League start only; omitted for the default (preseason). */
  start_point?: SimStartPoint;
}

// ---------------------------------------------------------------------------
// Draft

export interface SimDraftTeam {
  team_id: string;
  name: string;
  persona_id?: string;
  is_you: boolean;
}

export interface SimDraftPick {
  pick_no: number;
  round: number;
  team_id: string;
  player: SimGamePlayer;
  adp: number | null;
  value_over_adp: number | null;
  auto: boolean;
}

export interface SimDraftState {
  status: "in_progress" | "complete";
  pick_no: number;
  round: number;
  total_picks: number;
  on_the_clock: { team_id: string; name: string; is_you: boolean } | null;
  your_pick_numbers: number[];
  picks_until_you: number;
  order?: { pick_no: number; round: number; team_id: string }[];
  picks?: SimDraftPick[];
  /** Trading during the draft (a game made with draft trades); absent on every other game. */
  trade?: SimDraftTradeBlock;
  queue: string[];
  /** The pick clock the server saved for your turn, in seconds on its own clock (null: not your turn, or an older save with no stamp). */
  clock?: SimDraftClock | null;
  /** The Auto draft choice saved with the game. */
  auto_draft?: SimDraftAutoSetting;
  your_roster: SimGamePlayer[];
  teams?: SimDraftTeam[];
}

export interface SimDraftClock {
  seconds_left: number;
  total: number;
  /** The time ran out while you were away, so you get a fresh full clock instead of a pick made for you. */
  away: boolean;
}

export interface SimDraftAutoSetting {
  on: boolean;
  mode: "team" | "value";
}

export interface SimDraftAvailable {
  items: SimGamePlayer[];
  total: number;
  page: number;
  page_size: number;
}

export interface SimDraftHint {
  player: SimGamePlayer;
  why: string;
}

export interface SimDraftResponse extends SimGameEnvelope {
  draft?: SimDraftState;
  available?: SimDraftAvailable;
  hint?: SimDraftHint | null;
  game?: SimGame;
}

export interface SimDraftRecapTeam {
  team_id: string;
  name: string;
  grade: string;
  starter_projection: number;
  best_pick?: SimDraftPick | { player: SimGamePlayer } | null;
  worst_pick?: SimDraftPick | { player: SimGamePlayer } | null;
  is_you?: boolean;
}

export interface SimDraftRecap {
  picks_value?: unknown[];
  teams: SimDraftRecapTeam[];
  your_team?: SimDraftRecapTeam | null;
}

export interface SimDraftPickResponse extends SimGameEnvelope {
  picks?: SimDraftPick[];
  draft?: SimDraftState;
  completed?: boolean;
  recap?: SimDraftRecap | null;
  game?: SimGame;
}

// ---------------------------------------------------------------------------
// Players, lineup, waivers

export interface SimGamePlayersResponse extends SimGameEnvelope {
  items?: SimGamePlayer[];
  total?: number;
  page?: number;
  page_size?: number;
  /** The claims queued this week (absent on an older server: that is unknown, not none). */
  queued_claims?: SimWaiverClaim[];
}

export interface SimPlayerWeek {
  week: number;
  projection: number;
  floor: number;
  ceiling: number;
  bye: boolean;
  out: boolean;
}

/** Rest-of-season line of a player detail: per-game mean and band, remaining weeks, bye and out weeks. */
export interface SimRosSummary {
  mean: number;
  floor: number;
  ceiling: number;
  /** The range for his AVERAGE over the games left (floor / ceiling are one game's). Absent on an older server. */
  avg_floor?: number | null;
  avg_ceiling?: number | null;
  weeks_left: number;
  playable_weeks: number;
  bye_week: number | null;
  out_weeks: number[];
}

/** Generated-prospect scouting profile (player detail of a generated rookie). Shaped so real college stats can slot in unchanged:
 * fill `college.seasons[].stats` for the keys named in `college.columns` and set `source` to something other than "generated". */
export interface SimScoutingTag {
  tag: string;
  confidence: number;
}

export interface SimScoutingMeasurable {
  key: string;
  label: string;
  display: string;
  percentile: number;
}

export interface SimScoutingAnalytic {
  key: string;
  label: string;
  value: number;
  display: string;
  percentile: number;
  higher_is_better: boolean;
}

export interface SimScoutingCollegeColumn {
  key: string;
  label: string;
  fmt: "int" | "num1" | "num2" | "pct1";
}

export interface SimScoutingCollege {
  columns: SimScoutingCollegeColumn[];
  seasons: { season: number; team: string; class: string; games: number; stats: Record<string, number> }[];
  career: Record<string, number>;
  /** Percentile vs the position class for the final season's stats, by column key. */
  percentiles: Record<string, number>;
  final: { season: number; team: string; games: number; stats: Record<string, number> };
}

export interface SimDevelopmentPoint {
  year: number;
  mean: number;
  lo: number;
  hi: number;
}

export interface SimDevelopmentCurve {
  base_year: number;
  points: SimDevelopmentPoint[];
  confidence: number;
  confidence_label: "Low" | "Medium" | "High";
  /** Only set once scouts have a firm read (confidence 0.75+); until then just the vague tags. */
  archetype: string | null;
  archetype_label: string | null;
  revealed: boolean;
  note: string;
}

export interface SimScoutingProfile {
  version: number;
  source: string;
  label: string;
  school: string;
  class_year: number | null;
  position_word: string;
  draft: { round: number; pick: number; class_rank: number; class_size: number; basis: string };
  measurables: SimScoutingMeasurable[];
  college: SimScoutingCollege;
  analytics: SimScoutingAnalytic[];
  tags: SimScoutingTag[];
  blurb: string;
  development: SimDevelopmentCurve;
}

/** One move in a player's story (GET /players/{id}/history), oldest first. `week` 0 / `offseason` mark the drafts. */
export interface SimHistoryTeamRef {
  team_id: string | null;
  team_name: string | null;
}

export interface SimHistoryAsset {
  id: string;
  name: string;
  pos: string | null;
  pick?: boolean;
}

export type SimHistoryKind = "started" | "drafted" | "claimed" | "dropped" | "cut" | "traded" | "retired";

const SIM_HISTORY_KIND_LABELS: Record<string, string> = {
  started: "Started",
  drafted: "Drafted",
  claimed: "Claimed",
  claim: "Claimed",
  dropped: "Dropped",
  drop: "Dropped",
  cut: "Cut",
  traded: "Traded",
  trade: "Trade",
  retired: "Retired",
};

/** Plain label for a history entry's kind ("claim" -> "Claimed"); an unknown kind is capitalised, never shown as a raw code. */
export function simHistoryKindLabel(kind: string): string {
  const known = SIM_HISTORY_KIND_LABELS[kind];
  if (known) return known;
  const spaced = kind.replace(/_/g, " ").trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : "Move";
}

export interface SimHistoryEntry extends SimHistoryTeamRef {
  kind: SimHistoryKind;
  season: number;
  year: number | null;
  /** "S3 2028" (server-built; older servers omit it). */
  season_label?: string;
  week: number;
  offseason: boolean;
  /** drafted: 1-based round and overall pick; `draft` says league (the opening draft) or rookie; `via` is the original pick owner. */
  round?: number;
  pick?: number;
  auto?: boolean;
  draft?: "league" | "rookie";
  class_year?: number | null;
  class_season_label?: string;
  via?: SimHistoryTeamRef | null;
  /** claimed: who was dropped to make room. */
  dropped?: string | null;
  reason?: string;
  /** traded */
  from_team?: SimHistoryTeamRef;
  to_team?: SimHistoryTeamRef;
  with_assets?: SimHistoryAsset[];
  sent_assets?: SimHistoryAsset[];
}

export interface SimHistorySeasonTeam {
  team_id: string;
  team_name: string | null;
  games: number;
  points: number;
  ppg: number;
}

export interface SimHistorySeason {
  season: number;
  year: number | null;
  season_label?: string;
  games: number;
  points: number;
  ppg: number | null;
  teams: SimHistorySeasonTeam[];
  /** Every game he scored in that season (regular and playoff), the best of them, and his position rank by season points (older servers omit these). */
  weeks?: { week: number; points: number; playoff?: boolean }[];
  best_week?: { week: number; points: number } | null;
  pos?: string | null;
  pos_rank?: number | null;
}

/** One line of a player's story (GET /players/{id}/history `story`), derived from the event log: depth moves with reasons, injuries, trades, season lines. */
export interface SimStoryEntry {
  kind: "season" | "depth" | "injury" | "traded" | "claimed" | "dropped" | "cut" | "drafted" | "started" | "retired" | "nfl_team";
  season: number;
  year: number | null;
  season_label: string;
  /** 0 = offseason of that season, 99 = the season's own summary line. */
  week: number;
  text: string;
  tone: "good" | "bad" | "neutral";
  role?: string | null;
  team?: string | null;
  games?: number;
  points?: number | null;
  ppg?: number | null;
  pos_rank?: number | null;
  weeks?: number;
  injury?: string | null;
}

export interface SimPlayerHistoryResponse extends SimGameEnvelope {
  /** The plain-language timeline (older servers omit it). */
  story?: SimStoryEntry[];
  /** Injury history in the shape the shared InjuryHistorySection reads. */
  injuries?: InjuryRecordData;
  /** The badges that name this player (League MVP, Rookie of the Year, ...). */
  achievements?: SimAchievementsPayload["items"];
  pid?: string;
  name?: string;
  origin?: SimHistoryEntry | null;
  current_team?: SimHistoryTeamRef | null;
  entries?: SimHistoryEntry[];
  seasons?: SimHistorySeason[];
}

export interface SimTeamHistoryPick {
  id: string;
  name: string;
  pos: string | null;
  round: number;
  pick: number;
  auto: boolean;
  via?: string | null;
}

export interface SimTeamHistoryMove {
  kind: "trade" | "claim" | "cut" | "drop";
  season: number;
  year: number | null;
  season_label?: string;
  week: number;
  offseason: boolean;
  with_team?: SimHistoryTeamRef;
  sent?: SimHistoryAsset[];
  received?: SimHistoryAsset[];
  added?: SimHistoryAsset;
  dropped?: SimHistoryAsset | null;
  player?: SimHistoryAsset;
  reason?: string;
}

export interface SimTeamHistoryResponse extends SimGameEnvelope {
  /** Your own team's page only. */
  achievements?: SimAchievementsPayload;
  team_id?: string;
  team_name?: string | null;
  draft?: SimTeamHistoryPick[];
  rookie_drafts?: { year: number | null; season_label?: string; picks: SimTeamHistoryPick[] }[];
  seasons?: { season: number; year: number | null; season_label?: string; wins: number; losses: number; ties: number; pf: number; pa: number; champion: boolean }[];
  /** Newest first. */
  moves?: SimTeamHistoryMove[];
}

export interface SimPlayerDetailResponse extends SimGameEnvelope {
  /** Present for generated rookies only. */
  scouting?: SimScoutingProfile;
  player?: SimGamePlayer;
  weeks?: SimPlayerWeek[];
  /** True when every playable week carries the same projection (render one summary, never a week-by-week list). */
  projection_flat?: boolean;
  ros?: SimRosSummary;
  history?: { week: number; points: number; stats?: Record<string, number> | null }[];
  news?: { week: number; text: string }[];
  /** The sim's own depth order at his position (QB / RB / WR / TE), for the shared DepthChartSection. */
  depth_chart?: DepthChartData | null;
}

export interface SimLineupSlot {
  slot: SimSlot;
  player: SimGamePlayer | null;
  /** Autosub (additive; absent on older games, ranked play and real leagues): the bench player this person chose for the starter, and who would play now. */
  backup?: SimGamePlayer | null;
  sub?: { player: SimGamePlayer; reason: string; note: string } | null;
}

export interface SimLineupWarning {
  code: "bye" | "out" | "empty_slot";
  slot: SimSlot;
  player_id?: string;
}

export interface SimLineupResponse extends SimGameEnvelope {
  week?: number;
  slots?: SimLineupSlot[];
  bench?: SimGamePlayer[];
  projected_total?: number;
  warnings?: SimLineupWarning[];
  /** Auto-manage my lineup: the game's switch and whether this week's lineup was set by hand (the engine then leaves it). */
  auto_manage?: boolean;
  lineup_edited?: boolean;
  /** Autosub switch (absent when the game has none). */
  autosub?: { on: boolean; by_commissioner: boolean };
  roster_size?: number;
  roster_limit?: number;
  opponent?: { team_id: string; name: string } | null;
  locked?: boolean;
  /** IR and taxi squads (empty and no `reserves` on saves from before them). */
  ir?: SimGamePlayer[];
  taxi?: SimGamePlayer[];
  reserves?: SimReserves;
  /** Present on POST /roster/move. */
  move?: { pid: string; src: string; dst: string; made_room?: { pid: string; to: string } };
}

export interface SimReserves {
  enabled: boolean;
  ir_slots: number;
  taxi_slots: number;
  taxi_years: number;
  ir_used: number;
  taxi_used: number;
}

export interface SimWaiverClaim {
  id: string;
  add: SimGamePlayer;
  drop: SimGamePlayer | null;
  start_slot: SimSlot | null;
}

export interface SimWaiverResponse extends SimGameEnvelope {
  claim_id?: string;
  claim?: SimWaiverClaim;
  claims?: SimWaiverClaim[];
}

export interface SimCutResponse extends SimGameEnvelope {
  roster?: SimGamePlayer[];
}

export interface SimTeamRosterResponse extends SimGameEnvelope {
  team_id?: string;
  players?: SimGamePlayer[];
  /** Scouting detail (GET /teams/{id}); absent on the plain roster payloads. */
  team?: SimTeamProfile;
  lineup?: SimLineupSlot[];
  projected_total?: number;
  positions?: SimPositionGrade[];
  strengths?: SimPos[];
  needs?: SimPos[];
  injuries?: SimGamePlayer[];
  recent?: SimTeamMove[];
  next_game?: { week: number; opponent: SimTeamRef } | null;
  trade?: { open: boolean; reason: string | null };
  ir?: SimGamePlayer[];
  taxi?: SimGamePlayer[];
  reserves?: SimReserves;
}

// ---------------------------------------------------------------------------
// Trades and inbox

export type SimTradeDecision = "accept" | "counter" | "decline";

export interface SimTradeVerdict {
  decision: SimTradeDecision;
  reason_code?: string;
  reason: string;
  chips?: string[];
  counter?: { give: SimTradeAsset[]; get: SimTradeAsset[] } | null;
  /** What the counter changed and why, labeled: "They want a TE: asking for X (TE)." */
  counter_note?: string | null;
  /** The value delta of the counter and both rosters' sizes after it. */
  counter_delta?: SimCounterDelta | null;
  /** What the offer does to YOUR weekly lineup projection (points a week, your side only; never their values). */
  your_lineup?: SimLineupChange | null;
  /** The same for their counter, when they countered. */
  counter_lineup?: SimLineupChange | null;
}

export interface SimLineupChange {
  /** Points a week your projected lineup gains (+) or loses (-) after the trade. */
  change: number;
}

export interface SimCounterDelta {
  /** The user's net trade value (what you get minus what you give, 0-100 trade-value scale) before and after the counter. */
  user_net_before: number;
  user_net_after: number;
  user_net_change: number;
  asked: string[];
  removed: string[];
  your_roster_after: number;
  their_roster_after: number;
  roster_limit: number;
}

/** The counter in plain words, never the model's number: "A better deal for you than your offer. Rosters after: you 17/18, them 18/18." */
/** How a change in a deal reads for you, in words (the sim never shows its internal number). */
export function simDealWords(change: number): string {
  if (Math.abs(change) < 0.5) return "About the same for you as your offer";
  return change > 0 ? "A better deal for you than your offer" : "A worse deal for you than your offer";
}

/**
 * What a trade does to your weekly lineup, in words, from your side ("Your lineup: 6 points a week worse"). Never red: a worse lineup is a
 * warning, a better one is good news, and "about the same" is quiet. Null when the server sent no read (an older answer).
 */
export function simLineupChangeLine(lineup: SimLineupChange | null | undefined): { text: string; tone: SimGameTone } | null {
  if (!lineup || !Number.isFinite(lineup.change)) return null;
  const n = Math.round(Math.abs(lineup.change));
  if (Math.abs(lineup.change) < 0.5) return { text: "Your lineup: about the same each week", tone: "muted" };
  const amount = `${Math.max(n, 1)} point${Math.max(n, 1) === 1 ? "" : "s"} a week`;
  return lineup.change > 0 ? { text: `Your lineup: ${amount} better`, tone: "success" } : { text: `Your lineup: ${amount} worse`, tone: "warning" };
}

/** The Auto-pick confirmation: names the rule the helper really uses (public ADP for new games, the older value-for-need pick for saves from before hint_v). */
export function simAutoPickConfirmText(settings: { hint_v?: number } | null | undefined): string {
  return (settings?.hint_v ?? 0) >= 1
    ? "Auto-draft the rest of your picks from your queue, then the best available by ADP for your needs (and bye weeks)?"
    : "Auto-draft the rest of your picks from your queue, then best available and need?";
}

export function simCounterDeltaLine(delta: SimCounterDelta | null | undefined): string | null {
  if (!delta) return null;
  const change = delta.user_net_change;
  const head = simDealWords(change);
  return `${head}. Rosters after: you ${delta.your_roster_after}/${delta.roster_limit}, them ${delta.their_roster_after}/${delta.roster_limit}.`;
}

/** An offer a shared league took and will answer later (`POST /leagues/{id}/trades/offer`): never an instant trade. */
export interface SimQueuedOffer {
  trade_id: string;
  status: string;
  duplicate: boolean;
  /** True when an AI team will answer; a person answers when they open the league. */
  to_ai: boolean;
  /** When the AI team answers (ISO time), or null when the league is paused. */
  answer_by: string | null;
  paused: boolean;
  answer_text: string;
  expires_after_week?: number;
}

/** The fairness read of an offer in a shared league (the only thing known about a person's team). */
export interface SimTradeFair {
  read: string;
  favors_team_id: string | null;
  text: string;
}

export interface SimTradeResponse extends SimGameEnvelope {
  /** Null for a person's team in a shared league: the preview shows the fairness read and never guesses their answer. */
  verdict?: SimTradeVerdict | null;
  /** Shared league previews: who the partner is, how even the offer is, what it does to the rosters, when the AI answers. */
  partner?: SimTradeWho;
  fair?: SimTradeFair;
  needs?: { team_id: string; drops_needed: number; over_by: number; must_drop_positions: string[] };
  answer?: { expected_hours: { min: number; max: number }; text: string };
  /** Set when a shared league took the offer to answer later. */
  queued?: SimQueuedOffer;
  executed?: boolean;
  trade?: unknown;
  roster?: SimGamePlayer[];
  pending?: SimGamePending;
}

/** A team as a shared league names it: `is_ai` is true for a seat nobody holds. */
export interface SimTradeWho {
  team_id: string;
  name: string;
  persona_id?: string | null;
  is_ai?: boolean;
}

export interface SimInboxItem {
  id: string;
  type: "trade_offer";
  from: SimTradeWho;
  you_give: SimTradeAsset[];
  you_get: SimTradeAsset[];
  message: string;
  expires_week: number;
  /** The offer asks for something on your trade block. */
  via_block?: boolean;
  /** Shared leagues: a counter to an offer of yours, and what accepting needs of your roster. */
  kind?: "offer" | "counter";
  needs?: { team_id: string; drops_needed: number; over_by: number; must_drop_positions: string[] };
  /** An offer made during a draft: it ends by itself when a pick in it is used, a player in it moves, or the draft ends. */
  draft?: { kind: "up" | "down" | "swap"; open: boolean; ended: "pick_used" | "moved" | "on_clock" | null; ended_text: string | null; ends_text: string };
}

/** One of your own open offers in a shared league, waiting for an answer. */
export interface SimOutgoingOffer {
  id: string;
  type: "trade_offer_out";
  to: SimTradeWho;
  you_give: SimTradeAsset[];
  you_get: SimTradeAsset[];
  expires_week: number;
  to_ai: boolean;
  answer_by: string | null;
  paused: boolean;
}

export interface SimInboxResponse extends SimGameEnvelope {
  items?: SimInboxItem[];
  /** Shared leagues only: your open offers. */
  outgoing?: SimOutgoingOffer[];
  executed?: boolean;
  /** "review" when an accepted trade waits for the commissioner. */
  status?: string;
  auto_at?: string | null;
}

// ---------------------------------------------------------------------------
// Advance, recap, league, result

export type SimGameResultKind = "win" | "loss" | "tie" | "bye";

export interface SimRecapStarter {
  slot: SimSlot;
  player: SimGamePlayer | null;
  pts: number;
  /** The projection shown for this player going into the week (absent on recaps saved before the server sent it). */
  proj?: number | null;
  flag: "bye" | "out" | null;
  stats?: Record<string, number> | null;
  /** Autosub (additive): this row is the sub, who he replaced, why, and the same in words; or nobody could step in. */
  sub_for?: SimGamePlayer | null;
  sub_reason?: string | null;
  sub_note?: string | null;
  no_sub?: boolean | null;
}

export interface SimRecapYourGame {
  opponent_id: string;
  opponent_name: string;
  your_pts: number;
  opp_pts: number;
  result: SimGameResultKind;
  starters: SimRecapStarter[];
  bench?: SimRecapStarter[];
  optimal_pts?: number;
  efficiency?: number;
  /** Your win chance going into the week (the Home matchup number); absent on recaps saved before phase 2. */
  win_prob?: number | null;
}

export interface SimRecapScore {
  home: string;
  away: string;
  home_pts: number | null;
  away_pts: number | null;
  winner: string | null;
}

export interface SimWeekRecap {
  week: number;
  kind: "regular" | "playoff";
  round: number | null;
  your_game: SimRecapYourGame | null;
  scores: SimRecapScore[];
  standings?: SimStandingRow[];
  waivers?: { team_id: string; name: string; add: SimGamePlayer; drop: SimGamePlayer | null; ok: boolean; reason: string; /** Auto-manage's own cover for an empty starting spot (fill_v 1 games): what it did and why, in plain words. */ auto?: boolean; note?: string }[];
  transactions?: SimTransaction[];
  injuries?: { player: SimGamePlayer; weeks: number; team_id: string; is_yours: boolean; injury?: string | null }[];
  mvp?: { player: SimGamePlayer; pts: number } | null;
  /** The week's league awards (regular season weeks played after phase 2; absent before). */
  awards?: SimWeekAward[];
  bust?: { player: SimGamePlayer; pts: number } | null;
  auto_filled_slots?: unknown[];
  season_complete: boolean;
  champion: string | null;
  next_week: number | null;
  /** "Your moves": 1-3 short factual lines about the user's own earlier pickups, trades and lineup (derived by the server; absent when there is nothing real to say). */
  moves?: { kind: "pickup" | "trade" | "lineup"; text: string }[];
  /** The user's rival, only in a week the rival is the opponent. */
  rival?: { team_id: string; name: string; reason: "most_played" | "playoff_loss" | "trade_partner"; text: string };
  /** Client-attached (simAttachAchievements): the badges this week unlocked and its milestone banners. Never sent by the server inside a recap. */
  achievements?: SimRecapAchievements;
}

export interface SimAdvanceResponse extends SimGameEnvelope {
  recap?: SimWeekRecap;
  also_played?: SimWeekRecap[];
  replayed?: boolean;
  game?: SimGame;
  /** Season and career badges (older servers omit it); `new` / `milestones` are what the played weeks unlocked. */
  achievements?: SimAchievementsPayload;
}

// ---------------------------------------------------------------------------
// "Sim to..." (POST /sim-to): several weeks in one request

export type SimToTarget = "weeks" | "trade_deadline" | "playoffs_start" | "season_end";

export interface SimToOption {
  id: SimToTarget;
  label: string;
  weeks?: number;
}

export type SimToStopCode =
  | "roster_over_limit"
  | "starter_out"
  | "starter_bye"
  | "empty_slot"
  | "trade_offers"
  | "premium_required"
  | "time_budget"
  | "trade_deadline"
  | "starter_injured"
  | "waiver_issue";

/** The per-run stop toggles (all on by default). Sent as `stops` on POST /sim-to; the server falls back to all on. */
export interface SimToStops {
  offers: boolean;
  injuries: boolean;
  starters: boolean;
  deadline: boolean;
  roster: boolean;
}

export interface SimToLineupChange {
  week: number;
  slot: string;
  out: string | null;
  in: string | null;
  /** Player ids for `out` / `in`. Absent from older servers: render the plain name then. */
  out_id?: string | null;
  in_id?: string | null;
}

export interface SimToStop {
  code: SimToStopCode;
  week: number;
  /** "Stopped at Week 7: your QB is out: Quinn Back (QB)." */
  message: string;
  /** Where the fix lives: the lineup (Team tab), the roster (cut), the trade inbox, or Pro. Null for a time pause. */
  fix: "lineup" | "roster" | "inbox" | "premium" | null;
  slot?: string;
  player_id?: string;
  count?: number;
  cuts_needed?: number;
}

export interface SimToWeek {
  week: number;
  kind: "regular" | "playoff";
  round?: number | null;
  result: "w" | "l" | "t" | "bye" | null;
  your_pts: number | null;
  opp_pts: number | null;
  opponent: string | null;
  auto_filled: string[];
}

export interface SimToSummary {
  weeks: SimToWeek[];
  record: { before: string | null; after: string | null };
  rank: { before: number | null; after: number | null };
  pf: number;
  injuries: { week: number; player: { id: string; name: string; pos: string }; weeks: number }[];
  claims: { week: number; add?: { id?: string | null; name: string; pos?: string | null } | null; drop?: { id?: string | null; name: string; pos?: string | null } | null; ok?: boolean }[];
  ai_trades: number;
  standings: SimStandingRow[];
  champion: string | null;
  season_complete: boolean;
  /** Auto-set lineup was on for this run, and what it changed (only slots that actually changed). */
  auto_set?: boolean;
  lineup_changes?: SimToLineupChange[];
  /** Offers waiting in your inbox now, and how many arrived during the run. */
  offers_pending?: number;
  offers_new?: number;
  roster?: { size: number; limit: number; over: number } | null;
}

export interface SimToResponse extends SimGameEnvelope {
  /** What the weeks just played unlocked (`new`) plus the season's badges. */
  achievements?: SimAchievementsPayload;
  target?: SimToTarget;
  weeks_played?: number;
  stopped?: SimToStop | null;
  /** The seq to pass to undo-sim to take the whole run back. */
  from_seq?: number;
  to_seq?: number;
  summary?: SimToSummary | null;
  /** The last week in full (the recap screen). */
  recap?: SimWeekRecap | null;
  game?: SimGame;
}

export interface SimToOptionsResponse extends SimGameEnvelope {
  options?: SimToOption[];
}

export interface SimStandingRow {
  rank: number;
  team_id: string;
  name: string;
  owner?: string;
  is_you: boolean;
  persona_id?: string;
  wins: number;
  losses: number;
  ties: number;
  pf: number;
  pa: number;
  streak?: string;
  seed?: number | null;
  playoff_status?: string;
  /** Regular-season recaps: last week's rank and spots moved since (positive = up). Null/absent at week 1 and on real-league weeks. */
  rank_prev?: number | null;
  rank_delta?: number | null;
}

/** A player a feed row names (role: add / drop / give / get), enough for a photo row. */
export interface SimTransactionPlayer {
  role: "add" | "drop" | "give" | "get";
  id: string;
  headshot_id?: string | null;
  name: string;
  pos: SimPos;
  team?: string | null;
}

export interface SimTransaction {
  players?: SimTransactionPlayer[];
  week?: number;
  type?: string;
  kind?: string;
  text?: string;
  team_id?: string;
  [key: string]: unknown;
}

export interface SimLeagueTeam {
  team_id: string;
  name: string;
  owner?: string;
  persona: SimGamePersona;
  is_you: boolean;
  power_rank: number;
  avg_age: number;
}

export interface SimLeagueResponse extends SimGameEnvelope {
  standings?: SimStandingRow[];
  schedule?: { week: number; kind: string; games: SimRecapScore[] }[];
  transactions?: SimTransaction[];
  teams?: SimLeagueTeam[];
  playoffs?: { seeds: unknown[]; rounds: unknown[]; champion: string | null } | null;
}

export interface SimGameGradeSummary {
  record?: string;
  finish?: number;
  points_rank?: number;
  playoff_result?: string;
  lineup_efficiency?: number;
  luck_wins?: number;
  draft_grade?: string;
}

export interface SimGameGrade {
  letter?: string | null;
  score?: number;
  grade_points?: number;
  components?: { key?: string; label?: string; score?: number; weight?: number }[] | Record<string, number>;
  /** The backend sends an object; older clients assumed a string. Never render it directly. */
  summary?: SimGameGradeSummary | string | null;
}

export interface SimGameDecision {
  title?: string;
  kind?: string;
  detail?: string;
  impact?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface SimGameResult {
  /** The backend sends {team_id, name}; null when nobody won (e.g. a game with no playoff). */
  champion?: { team_id?: string; name?: string } | string | null;
  final_standings?: (SimStandingRow & { playoff_result?: string })[] | null;
  grade?: SimGameGrade | null;
  decisions_that_mattered?: SimGameDecision[] | null;
  draft?: { grade?: string; picks_value?: unknown[] } | null;
  user?: Record<string, unknown> | null;
  /** Season in Review payload (modules/sim/game_review.py); absent on results stored before it existed. */
  review?: Record<string, unknown> | null;
  /** Dynasty games: grade and review are null; the multi-year summary is here. */
  mode?: SimMode;
  dynasty?: SimDynastySummary | null;
}

/** A render-safe view of a stored result: every field is present, every value is a primitive. */
export interface SimGameResultView {
  letter: string;
  summaryText: string;
  championId: string | null;
  championName: string | null;
  standings: (SimStandingRow & { playoff_result?: string })[];
  decisions: SimGameDecision[];
  mine: (SimStandingRow & { playoff_result?: string }) | null;
}

export function simGradeSummaryText(summary: SimGameGrade["summary"]): string {
  if (typeof summary === "string") return summary;
  if (!summary || typeof summary !== "object") return "";
  const parts: string[] = [];
  if (summary.record) parts.push(`Record ${summary.record}`);
  if (typeof summary.finish === "number") parts.push(`finished ${summary.finish}${simOrdinalSuffix(summary.finish)}`);
  if (typeof summary.points_rank === "number") parts.push(`${summary.points_rank}${simOrdinalSuffix(summary.points_rank)} in points`);
  if (typeof summary.lineup_efficiency === "number") parts.push(`${Math.round(summary.lineup_efficiency * 100)}% lineup efficiency`);
  if (summary.draft_grade) parts.push(`draft grade ${summary.draft_grade}`);
  return parts.length ? `${parts.join(", ")}.` : "";
}

function simOrdinalSuffix(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return "th";
  return ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th";
}

export function normalizeSimResult(raw: SimGameResult | null | undefined): SimGameResultView {
  const standings = Array.isArray(raw?.final_standings) ? raw.final_standings.filter(Boolean) : [];
  const champ = raw?.champion;
  const championId = typeof champ === "string" ? champ : champ && typeof champ === "object" && champ.team_id != null ? String(champ.team_id) : null;
  const named = championId ? standings.find((row) => String(row.team_id) === championId) : undefined;
  const championName = champ && typeof champ === "object" && champ.name ? String(champ.name) : named?.name ?? null;
  return {
    letter: typeof raw?.grade?.letter === "string" ? raw.grade.letter : "",
    summaryText: simGradeSummaryText(raw?.grade?.summary),
    championId,
    championName,
    standings,
    decisions: Array.isArray(raw?.decisions_that_mattered) ? raw.decisions_that_mattered.filter(Boolean) : [],
    mine: standings.find((row) => row.is_you) ?? null,
  };
}

export interface SimGameResultResponse extends SimGameEnvelope {
  achievements?: SimAchievementsPayload;
  result?: SimGameResult;
}

export interface SimGameResponse extends SimGameEnvelope {
  game?: SimGame;
  /** A shared league's read of its game says what it cannot do (lib/simSource.ts); a solo game sends none. */
  capabilities?: import("./simSource").SimCaps;
  draft?: SimDraftState;
}

// ---------------------------------------------------------------------------
// Reasons and gating

const REASON_COPY: Record<string, string> = {
  premium_required: "Your 1 free season is used. Go Pro for more seasons, dynasty and mid-season starts.",
  plan_unverified: "We couldn't verify your plan just now. Your game is safe. Try again in a moment.",
  sim_storage_unavailable: "Saving games is temporarily unavailable. Try again in a little while.",
  players_unavailable: "The player pool could not be built right now. Try again in a moment.",
  game_limit_reached: "You have reached your limit of saved games. Delete one to start another.",
  result_build_failed: "We could not grade this season. Your game is saved. Try again in a moment.",
  wrong_phase: "That is not available at this stage of the game.",
  not_your_turn: "It is not your turn to pick yet.",
  player_taken: "That player was just taken. Pick someone else.",
  roster_over_limit: "Your roster is over the limit. Cut players before you advance.",
  trade_deadline_passed: "The trade deadline has passed.",
  trades_closed: "Trades are closed during the playoffs.",
  duplicate_offer: "You already tried that exact offer this week.",
  partner_trade_limit: "That team has made all the trades it will make this season.",
  offer_invalid: "That offer is no longer valid. The players moved or it expired.",
  week_mismatch: "That week is not ready to play. Reload the game.",
  not_complete: "The season is not over yet.",
  ir_full: "Your IR is full.",
  ir_ineligible: "Only an injured (out) player on your active roster can go on IR.",
  taxi_full: "Your taxi squad is full.",
  taxi_ineligible: "Only rookies and young players can go on the taxi squad.",
  roster_full: "Your roster is full: cut or trade someone to add players.",
  singleton_limit: "A team keeps just one kicker and one defense. Swap them one for one, or leave them out of the deal.",
  reserves_unavailable: "This game has no IR or taxi squad.",
  not_dynasty: "That is only in dynasty games.",
  pool_exhausted: "No rookies are left to draft.",
  conflict: "The game changed somewhere else. We reloaded it. Try again.",
  sim_busy: "The simulator is busy right now. Try again in a few seconds.",
  team_not_found: "We could not tell which team is yours in that league. Pick it from the list.",
  team_lookup_failed: "We could not reach Sleeper to find your team. Try again.",
  league_unavailable: "That league could not be read right now. Try again in a moment.",
  league_platform_unsupported: "Only Sleeper leagues can start a game for now.",
  league_size_unsupported: "That league has a size the game cannot play (it needs an even number of teams, 4 to 16).",
  league_lineup_unsupported: "That league's lineup has nothing the game can play (it only models QB, RB, WR, TE, flex, K and DEF).",
  league_scoring_unavailable: "That league's scoring could not be read.",
  def_unavailable: "Team defenses are not available right now. Turn off DEF in Advanced options.",
  k_unavailable: "Kickers are not available right now. Turn off K in Advanced options.",
};

/** User-facing sentence for a backend `reason` (empty string for success). */
export function simGameReasonMessage(reason: string | undefined | null, body?: SimGameEnvelope | null): string {
  if (!reason) return "";
  if (reason === "roster_full" && body?.over_by) return simOverLimitNote(body.over_by);
  if (reason === "roster_over_limit" && body?.cuts_needed) {
    const n = body.cuts_needed;
    return `Cut ${n} player${n === 1 ? "" : "s"} to get back to the roster limit before you advance.`;
  }
  return REASON_COPY[reason] ?? "Something went wrong. Try again.";
}

export type SimGameGate =
  | { kind: "ready" }
  | { kind: "premium"; upsell: SimGameUpsell | null; preview: SimGamePreview | null }
  | { kind: "unavailable"; cause: "off" | "storage" | "busy" | "plan" }
  | { kind: "conflict" }
  | { kind: "blocked"; reason: string; message: string };

/**
 * Classify any response body (or thrown ApiError-like) into what the screen
 * should do. `premium_required` is a normal 200, not an error: the call did
 * nothing and the caller shows the upsell while reads keep working.
 */
export function simGameGate(body: SimGameEnvelope | null | undefined): SimGameGate {
  if (!body) return { kind: "unavailable", cause: "off" };
  const reason = body.reason ?? "";
  if (reason === "premium_required" || reason === "game_limit_reached") {
    if (reason === "game_limit_reached" && body.is_premium !== false) {
      return { kind: "blocked", reason, message: simGameReasonMessage(reason, body) };
    }
    return { kind: "premium", upsell: body.upsell ?? null, preview: body.preview ?? null };
  }
  if (reason === "sim_storage_unavailable") return { kind: "unavailable", cause: "storage" };
  if (reason === "conflict") return { kind: "conflict" };
  if (reason === "sim_busy") return { kind: "unavailable", cause: "busy" };
  // The server could not read the plan: a retryable error, never a paywall.
  if (reason === "plan_unverified") return { kind: "unavailable", cause: "plan" };
  if (reason) return { kind: "blocked", reason, message: body.message || simGameReasonMessage(reason, body) };
  return { kind: "ready" };
}

/** Same classification for a thrown error (404 = flag off, 409 = conflict, 503 = busy). */
export function simGameErrorGate(error: unknown): SimGameGate | null {
  if (typeof error !== "object" || error === null) return null;
  const e = error as { status?: number; code?: string };
  if (e.status === 404) return { kind: "unavailable", cause: "off" };
  if (e.status === 409) return { kind: "conflict" };
  if (e.status === 503 || e.code === "server_busy") return { kind: "unavailable", cause: "busy" };
  return null;
}

/** A failed ACTION (pick, claim, trade) that is worth one automatic retry: storage hiccup or busy server, never "feature off". */
export function simIsTransientGate(gate: SimGameGate | null): boolean {
  return gate !== null && gate.kind === "unavailable" && gate.cause !== "off";
}

/** Inline copy for a failed action. The game stays on screen: only the initial load shows the full-page unavailable state. */
export function simActionFailureMessage(body?: SimGameEnvelope | null, gate?: SimGameGate | null): string {
  if (gate && gate.kind === "unavailable" && gate.cause === "busy") return "The simulator is busy right now. Try again in a few seconds.";
  if (gate && gate.kind === "unavailable" && gate.cause === "plan") return "We couldn't verify your plan just now. Your game is safe. Try again in a moment.";
  const code = body?.detail ? ` (${body.detail})` : "";
  return `Couldn't save that. Your game is safe. Try it again${code}.`;
}

export function simGameUnavailableCopy(cause: "off" | "storage" | "busy" | "plan"): { title: string; subtitle: string } {
  if (cause === "storage") {
    return {
      title: "Fantasy Sim is temporarily unavailable",
      subtitle: "It is switched on, but we cannot save games right now. Your progress is safe. Try again in a little while.",
    };
  }
  if (cause === "plan") {
    return {
      title: "We couldn't verify your plan",
      subtitle: "Your game is safe and your plan hasn't changed. Try again in a moment.",
    };
  }
  if (cause === "busy") {
    return {
      title: "The simulator is busy",
      subtitle: "A lot of games are running. Give it a few seconds and try again.",
    };
  }
  return {
    title: "Fantasy Sim is not available right now",
    subtitle: "The rest of the app works as normal. Try again later.",
  };
}

// ---------------------------------------------------------------------------
// Stage machine: which screen a game belongs on

export type SimGameStage = "draft" | "week" | "playoffs" | "offseason" | "final";

export function simGameStage(game: Pick<SimGame, "status">): SimGameStage {
  switch (game.status) {
    case "drafting":
      return "draft";
    case "playoffs":
      return "playoffs";
    case "offseason":
      return "offseason";
    case "complete":
      return "final";
    default:
      return "week";
  }
}

/** The preview a premium_required answer stands for. `preview` null means Pro, so a premium gate that arrives without one
 * (or a missing read) must never leave the screen holding null: that treated a Free account as Pro until the next read. */
export const SIM_PAYWALLED_PREVIEW: SimGamePreview = { free_season: true, weeks_left: 0, paywall_week: 0, paywalled: true };

/** The preview to hold after a premium gate: the server's own, else the paywalled one. */
export function simGatePreview(gate: { preview?: SimGamePreview | null }): SimGamePreview {
  return gate.preview ?? SIM_PAYWALLED_PREVIEW;
}

/** True once the free season is used up (every write answers premium_required). */
export function simGamePaywalled(preview: SimGamePreview | null | undefined): boolean {
  return Boolean(preview?.paywalled);
}

/** A game past its free season on an account without Pro, in words that are true for a lapsed plan and an old free game alike: where it stopped, and that nothing is lost. Null for any other game. */
export function simPausedLine(preview: SimGamePreview | null | undefined): string | null {
  const paused = preview?.paused;
  if (!paused) return null;
  const where = paused.offseason ? `in the offseason after season ${paused.season_no}` : `at season ${paused.season_no}, week ${paused.week}`;
  return `This game needs Pro to continue. It is paused ${where}, and nothing is lost.`;
}

/** One line for the free-season banner; null for Pro (no banner). */
export function simGamePreviewLine(preview: SimGamePreview | null | undefined): string | null {
  if (!preview) return null;
  if (preview.paywalled) {
    return simPausedLine(preview) ?? "Your free season is complete. Go Pro for more seasons, dynasty and mid-season starts.";
  }
  return "1 free season: the draft, every week, the playoffs and your final grade.";
}

/**
 * The gold "1 free season" strip is shown ONCE per game view: on the home tab (and in the draft, which has no tabs), not repeated
 * over Team / Players / League / Trades. A paywalled game keeps it everywhere: that line says why Advance is locked.
 */
export function simPreviewBannerVisible(preview: SimGamePreview | null | undefined, tab: string, stage: string | null): boolean {
  if (!simGamePreviewLine(preview)) return false;
  return preview?.paywalled === true || tab === "home" || stage === "draft";
}


// ---------------------------------------------------------------------------
// Advance blockers

export interface SimAdvanceBlocker {
  code: "cuts" | "paywalled" | "no_game";
  message: string;
}

/** Things that stop "Advance week" before the call (warnings do not block). */
export function simAdvanceBlockers(game: SimGame | null | undefined, preview?: SimGamePreview | null): SimAdvanceBlocker[] {
  if (!game) return [{ code: "no_game", message: "No game loaded." }];
  const out: SimAdvanceBlocker[] = [];
  if (simGamePaywalled(preview)) {
    out.push({ code: "paywalled", message: simPausedLine(preview) ?? "Your free season is over. Go Pro to keep playing." });
  }
  const cuts = game.pending?.cuts_needed ?? 0;
  if (cuts > 0 && simLimitBlocks(game.pending)) {
    out.push({ code: "cuts", message: simGameReasonMessage("roster_over_limit", { cuts_needed: cuts }) });
  }
  return out;
}

/** Soft warnings shown by the Advance button (the engine allows all of these). */
export function simAdvanceWarnings(game: SimGame | null | undefined): string[] {
  if (!game?.pending) return [];
  const out: string[] = [];
  const w = game.pending.lineup_warnings;
  if (w > 0 && !(game.auto_manage && !game.lineup_edited)) out.push(`${w} lineup issue${w === 1 ? "" : "s"}: a bye or injured starter scores 0.`);
  if (game.pending.inbox > 0) out.push(`${game.pending.inbox} trade offer${game.pending.inbox === 1 ? "" : "s"} will expire.`);
  return out;
}

export function simAdvanceLabel(game: Pick<SimGame, "phase" | "week" | "settings">): string {
  if (game.phase === "playoffs") return `Play playoff week ${game.week}`;
  if (game.phase === "complete") return "Season complete";
  if (game.phase === "offseason") return "Offseason";
  if (simStartsPlayoffs(game)) return "Start the playoffs";
  return `Advance to week ${game.week + 1}`;
}

// ---------------------------------------------------------------------------
// Draft helpers

export const SIM_QUEUE_MAX = 30;
/** What to tell the person when the draft queue is full. */
export const SIM_QUEUE_FULL_TEXT = `Your queue is full (${SIM_QUEUE_MAX}). Remove a player to add another.`;
export const SIM_POSITIONS: SimPos[] = ["QB", "RB", "WR", "TE", "K", "DEF"];

/** A position filter value: a real position or a flex eligibility group (server: game_view.players_page). */
export type SimPosFilter = SimPos | "FLEX" | "WRRB_FLEX" | "SUPER_FLEX";
/** Positions a flex filter covers, from the game's lineup slot definitions (modules/sim/types.py FLEX_SLOTS). */
export const SIM_FLEX_GROUPS: Record<"FLEX" | "WRRB_FLEX" | "SUPER_FLEX", SimPos[]> = { FLEX: ["RB", "WR", "TE"], WRRB_FLEX: ["RB", "WR"], SUPER_FLEX: ["QB", "RB", "WR", "TE"] };

/**
 * Pills for a player-list position filter, in order QB RB WR TE FLEX SUPER_FLEX K DEF.
 * FLEX shows when the league has a FLEX, REC_FLEX or SUPER_FLEX slot, SUPER_FLEX
 * only with a super-flex slot, K / DEF only when a slot uses them.
 */
export function simFilterPositionsFor(slots: SimSlot[] | undefined): { label: string; value: SimPosFilter }[] {
  const list = slots ?? [];
  const has = (s: SimSlot) => list.includes(s);
  const out: { label: string; value: SimPosFilter }[] = (["QB", "RB", "WR", "TE"] as SimPos[]).map((p) => ({ label: p, value: p }));
  if (has("FLEX") || has("REC_FLEX") || has("SUPER_FLEX")) out.push({ label: "FLEX", value: "FLEX" });
  else if (has("WRRB_FLEX")) out.push({ label: "FLEX", value: "WRRB_FLEX" }); // an RB/WR-only flex: its pill must not match tight ends
  if (has("SUPER_FLEX")) out.push({ label: "SUPERFLEX", value: "SUPER_FLEX" });
  if (has("K")) out.push({ label: "K", value: "K" });
  if (has("DEF")) out.push({ label: "DEF", value: "DEF" });
  return out;
}

/** Does a player's position pass a position filter value (client-side twin of the server rule)? */
export function simPosMatches(pos: SimPos, filter: SimPosFilter | ""): boolean {
  if (!filter) return true;
  if (filter === "FLEX" || filter === "WRRB_FLEX" || filter === "SUPER_FLEX") return SIM_FLEX_GROUPS[filter].includes(pos);
  return pos === filter;
}

/** Positions a league's player pool contains: no kickers without a K slot, no defenses without a DEF slot. */
export function simPositionsFor(slots: SimSlot[] | undefined): SimPos[] {
  const list = slots ?? [];
  return SIM_POSITIONS.filter((pos) => (pos !== "K" && pos !== "DEF") || list.includes(pos));
}

/** Can a player of `pos` go in a trade in this game? Kickers and defenses can once the save carries kd_v 1 (older saves: never). */
export function simTradableIn(settings: Pick<SimGameSettings, "kd_v"> | undefined, pos: SimPos): boolean {
  return (settings?.kd_v ?? 0) >= 1 || simTradable(pos);
}

/** Can this player go on the trade block? A kicker or defense can once the save carries pos_v 1 (with kd_v 1); older saves keep them off. */
export function simBlockable(settings: Pick<SimGameSettings, "kd_v" | "pos_v"> | undefined, pos: SimPos): boolean {
  return simTradable(pos) || ((settings?.pos_v ?? 0) >= 1 && (settings?.kd_v ?? 0) >= 1);
}

/** The one-per-team warning only exists on a save from before pos_v: from pos_v 1 the AI takes a second kicker on value and cuts the worse one. */
export function simSingletonRuleOn(settings: Pick<SimGameSettings, "kd_v" | "pos_v"> | undefined): boolean {
  return (settings?.kd_v ?? 0) >= 1 && (settings?.pos_v ?? 0) < 1;
}

const SINGLE_NOUN: Record<string, string> = { K: "kicker", DEF: "defense" };

export interface SimSingletonWarning {
  /** Whose roster would end up with a second one. */
  team: "you" | "them";
  pos: "K" | "DEF";
}

/**
 * Teams keep one kicker and one defense. Which side of this offer would end up with a second one? Computed on the client from the two
 * rosters so the warning shows (and goes away) as the offer is built, and only when the offer really causes it: a team that sends its own
 * K/DEF in the same deal is fine. Same rule as the backend's `singleton_violations`.
 */
export function simSingletonWarnings(
  mine: readonly Pick<SimGamePlayer, "id" | "pos">[],
  theirs: readonly Pick<SimGamePlayer, "id" | "pos">[],
  give: readonly string[],
  get: readonly string[],
): SimSingletonWarning[] {
  const out: SimSingletonWarning[] = [];
  const count = (roster: readonly Pick<SimGamePlayer, "id" | "pos">[], leaving: readonly string[], arriving: readonly Pick<SimGamePlayer, "id" | "pos">[], pos: string) =>
    [roster.filter((p) => p.pos === pos && !leaving.includes(p.id)).length, arriving.filter((p) => p.pos === pos).length] as const;
  const sent = mine.filter((p) => give.includes(p.id));
  const received = theirs.filter((p) => get.includes(p.id));
  for (const pos of ["K", "DEF"] as const) {
    const [heldYou, comingYou] = count(mine, give, received, pos);
    if (comingYou > 0 && heldYou + comingYou > 1) out.push({ team: "you", pos });
    const [heldThem, comingThem] = count(theirs, get, sent, pos);
    if (comingThem > 0 && heldThem + comingThem > 1) out.push({ team: "them", pos });
  }
  return out;
}

/** The warning's words: who, what and the way out. Mirrors the backend's `singleton_message`. */
export function simSingletonMessage(warnings: readonly SimSingletonWarning[], partnerName: string): string {
  const parts: string[] = [];
  const mine = warnings.filter((w) => w.team === "you").map((w) => `a ${SINGLE_NOUN[w.pos]}`);
  const theirs = warnings.filter((w) => w.team === "them");
  if (mine.length) parts.push(`You already have ${mine.join(" and ")} and a team keeps just one. Send yours in this deal, or cut it first.`);
  if (theirs.length) {
    const what = theirs.map((w) => `a ${SINGLE_NOUN[w.pos]}`).join(" and ");
    const asked = theirs.map((w) => `their ${SINGLE_NOUN[w.pos]}`).join(" or ");
    parts.push(`${partnerName} already has ${what} and a team keeps just one, so they cannot take yours. Ask for ${asked} back, or leave yours out.`);
  }
  return parts.join(" ");
}

/** Shown in the builder on a save from before kd_v: kickers and defenses are not offered, and why. */
export const SIM_KD_LOCKED_NOTE = "Kickers and defenses cannot be traded in this game. To allow it, open More, then Update game rules.";

/** Positions that are one-per-roster and (on older saves) never traded (kickers, defenses). */
export function simTradable(pos: SimPos): boolean {
  return pos !== "K" && pos !== "DEF";
}

export interface SimQueueState {
  ids: string[];
}

export type SimQueueAction =
  | { type: "set"; ids: string[] }
  | { type: "add"; id: string }
  | { type: "remove"; id: string }
  | { type: "move"; id: string; delta: -1 | 1 }
  | { type: "prune"; taken: string[] };

/** Queue reducer: a unique, capped, ordered list. Pure, so it is testable and shared with the app. */
export function simQueueReducer(state: SimQueueState, action: SimQueueAction): SimQueueState {
  switch (action.type) {
    case "set":
      return { ids: dedupe(action.ids).slice(0, SIM_QUEUE_MAX) };
    case "add":
      if (state.ids.includes(action.id) || state.ids.length >= SIM_QUEUE_MAX) return state;
      return { ids: [...state.ids, action.id] };
    case "remove":
      return state.ids.includes(action.id) ? { ids: state.ids.filter((id) => id !== action.id) } : state;
    case "move": {
      const from = state.ids.indexOf(action.id);
      const to = from + action.delta;
      if (from < 0 || to < 0 || to >= state.ids.length) return state;
      const ids = [...state.ids];
      [ids[from], ids[to]] = [ids[to], ids[from]];
      return { ids };
    }
    case "prune": {
      const taken = new Set(action.taken);
      const ids = state.ids.filter((id) => !taken.has(id));
      return ids.length === state.ids.length ? state : { ids };
    }
  }
}

function dedupe(ids: string[]): string[] {
  return ids.filter((id, index) => ids.indexOf(id) === index);
}

export type SimPlayerSort = "projection" | "overall" | "adp" | "age" | "name" | "last_week" | "season";

export const SIM_SORT_OPTIONS: { value: SimPlayerSort; label: string }[] = [
  { value: "projection", label: "Projection" },
  { value: "overall", label: "Grade" },
  { value: "adp", label: "ADP" },
  { value: "season", label: "Season pts" },
  { value: "last_week", label: "Last week" },
  { value: "age", label: "Age" },
  { value: "name", label: "Name" },
];

/** The sort choices a game offers. A real NFL league has no projection, grade or ADP to sort by: its first choice is the public best-available order, and the rest are real facts. */
export function simSortOptionsFor(caps?: { projections?: boolean; grades?: boolean } | null): { value: SimPlayerSort; label: string }[] {
  if (!caps || (caps.projections !== false && caps.grades !== false)) return SIM_SORT_OPTIONS;
  return SIM_SORT_OPTIONS.filter((o) => (o.value !== "overall" || caps.grades !== false) && (o.value !== "adp" || caps.projections !== false)).map((o) =>
    o.value === "projection" && caps.projections === false ? { ...o, label: "Best available" } : o,
  );
}

export type SimPlayerStatusFilter = "" | "available" | "rostered" | "mine" | "injured" | "bye" | "block";

export const SIM_STATUS_OPTIONS: { value: SimPlayerStatusFilter; label: string }[] = [
  { value: "", label: "All" },
  { value: "available", label: "Free agents" },
  { value: "mine", label: "Mine" },
  { value: "rostered", label: "Rostered" },
  { value: "injured", label: "Injured" },
  { value: "bye", label: "On bye" },
];

/** The Players-tab "Show" options; "On the block" only in a game that has a trade block. */
export function simStatusOptions(blockEnabled: boolean): { value: SimPlayerStatusFilter; label: string }[] {
  return blockEnabled ? [...SIM_STATUS_OPTIONS, { value: "block", label: "On the block" }] : SIM_STATUS_OPTIONS;
}

export interface SimPlayerFilter {
  q: string;
  pos: SimPosFilter | "";
  status: SimPlayerStatusFilter;
  sort: SimPlayerSort;
  page: number;
}

export type SimFilterGroupsInput = {
  /** Position values after "Any" (simFilterPositionsFor). */
  positions: { label: string; value: SimPosFilter }[];
  /** The sort choices (simSortOptionsFor). */
  sorts: { value: SimPlayerSort; label: string }[];
  /** The status choices (simStatusOptions), or null when the status is fixed (waivers are always free agents). */
  statuses: { value: SimPlayerStatusFilter; label: string }[] | null;
  /** The sort the list opens with: choosing it is "no sort filter", so it never counts as an active filter. */
  defaultSort: SimPlayerSort;
};

/** The groups behind the Players screen's one Filters button: position, status (when it is not fixed) and sort. */
export function simFilterGroups({ positions, sorts, statuses, defaultSort }: SimFilterGroupsInput): FilterGroup[] {
  const groups: FilterGroup[] = [
    { id: "pos", label: "Position", anyValue: "", options: [{ value: "", label: "Any" }, ...positions.map((p) => ({ value: p.value as string, label: p.label }))] },
  ];
  if (statuses) {
    groups.push({ id: "status", label: "Show", anyValue: "", options: statuses.map((s) => ({ value: s.value as string, label: s.value === "" ? "Any" : s.label })) });
  }
  groups.push({ id: "sort", label: "Sort by", anyValue: defaultSort, options: sorts.map((s) => ({ value: s.value as string, label: s.label })) });
  return groups;
}

/** The committed filter as the sheet's values. */
export function simFilterValues(groups: readonly FilterGroup[], filter: Pick<SimPlayerFilter, "pos" | "status" | "sort">): Record<string, string[]> {
  const singles: Record<string, string> = { pos: filter.pos, status: filter.status, sort: filter.sort };
  return Object.fromEntries(groups.map((g) => [g.id, singles[g.id] && singles[g.id] !== g.anyValue ? [singles[g.id]] : []]));
}

/** What is filtering, in words, for the line under the row ("WR, Free agents, Sort: Grade"); empty when nothing is. */
export function simFilterSummary(groups: readonly FilterGroup[], values: Record<string, string[]>): string {
  const parts: string[] = [];
  for (const group of groups) {
    for (const value of values[group.id] ?? []) {
      const label = group.options.find((o) => o.value === value)?.label ?? value;
      parts.push(group.id === "sort" ? `Sort: ${label}` : label);
    }
  }
  return parts.join(", ");
}

export const SIM_PAGE_SIZE = 40;

export function simDefaultFilter(overrides: Partial<SimPlayerFilter> = {}): SimPlayerFilter {
  return { q: "", pos: "", status: "", sort: "projection", page: 1, ...overrides };
}

export type SimFilterAction =
  | { type: "q"; value: string }
  | { type: "pos"; value: SimPosFilter | "" }
  | { type: "status"; value: SimPlayerStatusFilter }
  | { type: "sort"; value: SimPlayerSort }
  | { type: "page"; value: number }
  | { type: "reset"; overrides?: Partial<SimPlayerFilter> };

/** Changing any filter returns to page 1; changing only the page keeps the rest. */
export function simFilterReducer(state: SimPlayerFilter, action: SimFilterAction): SimPlayerFilter {
  switch (action.type) {
    case "q":
      return state.q === action.value ? state : { ...state, q: action.value, page: 1 };
    case "pos":
      return state.pos === action.value ? state : { ...state, pos: action.value, page: 1 };
    case "status":
      return state.status === action.value ? state : { ...state, status: action.value, page: 1 };
    case "sort":
      return state.sort === action.value ? state : { ...state, sort: action.value, page: 1 };
    case "page":
      return { ...state, page: Math.max(1, Math.floor(action.value)) };
    case "reset":
      return simDefaultFilter(action.overrides);
  }
}

/** Query string for the players / draft endpoints (empty values are omitted). */
export function simFilterQuery(filter: SimPlayerFilter, pageSize = SIM_PAGE_SIZE, includeStatusSort = true): string {
  const params: [string, string][] = [];
  if (filter.q.trim()) params.push(["q", filter.q.trim()]);
  if (filter.pos) params.push(["pos", filter.pos]);
  if (includeStatusSort) {
    if (filter.status) params.push(["status", filter.status]);
    if (filter.sort && filter.sort !== "projection") params.push(["sort", filter.sort]);
  }
  params.push(["page", String(filter.page)], ["page_size", String(pageSize)]);
  return params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
}

export function simPageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
}

/**
 * What one "Show more" tap does. The next server page comes from how many rows have actually landed, never from a
 * click count: a tap while a page read is still in flight does nothing (so the read is never replaced by the next
 * page), and after a failed page read the same page is asked for again (`retry`) instead of the one after it.
 */
export function simShowMoreStep(args: {
  loaded: number;
  remaining: number;
  page: number;
  total: number;
  busy: boolean;
  pageSize?: number;
}): { reveal: boolean; page: number | null; retry: boolean } {
  const none = { reveal: false, page: null, retry: false };
  if (args.busy) return none;
  if (args.remaining > 0) return { reveal: true, page: null, retry: false };
  const pageSize = Math.max(1, args.pageSize ?? SIM_PAGE_SIZE);
  const next = Math.max(2, Math.ceil(args.loaded / pageSize) + 1);
  if (next > simPageCount(args.total, pageSize)) return { reveal: true, page: null, retry: false };
  if (next === args.page) return { reveal: true, page: null, retry: true };
  return { reveal: true, page: next, retry: false };
}

/** "Round 3, pick 2" from a 1-based overall pick number. */
export function simPickLabel(pickNo: number, teams: number): string {
  const round = Math.floor((pickNo - 1) / teams) + 1;
  const inRound = ((pickNo - 1) % teams) + 1;
  return `Round ${round}, pick ${inRound}`;
}

/** Status line over the board: whose pick it is and how far away yours is. */
export function simDraftClockLine(draft: Pick<SimDraftState, "status" | "on_the_clock" | "picks_until_you" | "pick_no" | "total_picks">): string {
  if (draft.status === "complete") return "Draft complete.";
  if (draft.on_the_clock?.is_you) return "You are on the clock.";
  const n = draft.picks_until_you;
  const who = draft.on_the_clock?.name ?? "An AI manager";
  if (n > 0) return `${who} is picking. Your pick is ${n} pick${n === 1 ? "" : "s"} away.`;
  return `${who} is picking.`;
}

/** Roster needs for the draft side panel: filled vs required per position. */
export function simRosterNeeds(roster: Pick<SimGamePlayer, "pos">[], slots: SimSlot[]): { pos: SimPos; have: number; starters: number }[] {
  const starters: Record<string, number> = {};
  for (const slot of slots) {
    if (SIM_FLEX_ELIGIBLE[slot]) continue;
    starters[slot] = (starters[slot] ?? 0) + 1;
  }
  return simPositionsFor(slots).map((pos) => ({
    pos,
    have: roster.filter((p) => p.pos === pos).length,
    starters: starters[pos] ?? 0,
  }));
}

/** Pick value label: positive = a steal against ADP. */
export function simValueOverAdpLabel(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return "";
  if (Math.abs(value) < 0.5) return "On ADP";
  return value > 0 ? `Steal +${value.toFixed(0)}` : `Reach ${value.toFixed(0)}`;
}

export function simValueOverAdpTone(value: number | null | undefined): SimGameTone {
  if (value == null || Math.abs(value) < 0.5) return "muted";
  return value > 0 ? "success" : "warning";
}

// ---------------------------------------------------------------------------
// Lineup helpers

export type SimGameTone = "success" | "accent" | "warning" | "danger" | "muted";

/** Positions each flex slot accepts (mirrors modules/sim/types.py FLEX_SLOTS). */
const SIM_FLEX_ELIGIBLE: Partial<Record<SimSlot, SimPos[]>> = {
  REC_FLEX: ["WR", "TE"],
  WRRB_FLEX: ["RB", "WR"],
  FLEX: ["RB", "WR", "TE"],
  SUPER_FLEX: ["QB", "RB", "WR", "TE"],
};

/** Can a player of `pos` start in `slot`? Mirrors the engine's slot rules. */
export function simSlotAccepts(slot: SimSlot, pos: SimPos): boolean {
  const flex = SIM_FLEX_ELIGIBLE[slot];
  if (flex) return flex.includes(pos);
  return slot === pos;
}

/** Slots in order with an eligible bench/other-slot candidate list for a tapped slot. */
export function simSlotCandidates(
  slot: SimSlot,
  slots: SimLineupSlot[],
  bench: SimGamePlayer[],
): { player: SimGamePlayer; from: "bench" | "slot" }[] {
  const out: { player: SimGamePlayer; from: "bench" | "slot" }[] = [];
  for (const p of bench) if (simSlotAccepts(slot, p.pos)) out.push({ player: p, from: "bench" });
  for (const s of slots) {
    if (s.player && simSlotAccepts(slot, s.player.pos)) out.push({ player: s.player, from: "slot" });
  }
  return out.sort((a, b) => b.player.projection - a.player.projection);
}

export interface SimLineupEdit {
  slots: SimLineupSlot[];
  bench: SimGamePlayer[];
}

/**
 * Put `player` into slot index `index`. If he already starts elsewhere the two
 * slots swap when the displaced player fits there; otherwise that slot empties.
 * The displaced starter goes to the bench. Pure: returns a new edit.
 */
export function simAssignSlot(edit: SimLineupEdit, index: number, player: SimGamePlayer | null): SimLineupEdit {
  const slots = edit.slots.map((s) => ({ ...s }));
  let bench = [...edit.bench];
  const target = slots[index];
  if (!target) return edit;
  const displaced = target.player;
  if (player && !simSlotAccepts(target.slot, player.pos)) return edit;
  const otherIndex = player ? slots.findIndex((s, i) => i !== index && s.player?.id === player.id) : -1;
  if (player) bench = bench.filter((p) => p.id !== player.id);
  target.player = player;
  if (otherIndex >= 0) {
    const other = slots[otherIndex];
    if (displaced && simSlotAccepts(other.slot, displaced.pos)) other.player = displaced;
    else {
      other.player = null;
      if (displaced) bench.push(displaced);
    }
  } else if (displaced && displaced.id !== player?.id) {
    bench.push(displaced);
  }
  return { slots, bench };
}

/** Body for PUT /lineup: exactly the league's slots, in order. */
export function simLineupPayload(slots: SimLineupSlot[]): { slots: { slot: SimSlot; player_id: string | null }[] } {
  return { slots: slots.map((s) => ({ slot: s.slot, player_id: s.player?.id ?? null })) };
}

export function simLineupDirty(a: SimLineupSlot[], b: SimLineupSlot[]): boolean {
  if (a.length !== b.length) return true;
  return a.some((s, i) => s.slot !== b[i].slot || (s.player?.id ?? null) !== (b[i].player?.id ?? null));
}

/** Label for a numbered slot ("RB1", "RB2"); single slots keep their name. */
export function simSlotLabels(slots: { slot: SimSlot }[]): string[] {
  const counts: Record<string, number> = {};
  for (const s of slots) counts[s.slot] = (counts[s.slot] ?? 0) + 1;
  const seen: Record<string, number> = {};
  return slots.map((s) => {
    seen[s.slot] = (seen[s.slot] ?? 0) + 1;
    return counts[s.slot] > 1 ? `${s.slot}${seen[s.slot]}` : s.slot;
  });
}

export function simWarningText(warning: SimLineupWarning, playerName?: string): string {
  const who = playerName ?? "Your starter";
  if (warning.code === "bye") return `${who} is on a bye and will score 0.`;
  if (warning.code === "out") return `${who} is out and will score 0.`;
  return `Your ${warning.slot} slot is empty.`;
}

/** "Hamstring · out 4 wks" when the save names the injury (injury_v 1+), else `legacy` ("Out 4w") or "Out" with no weeks. */
export function simOutLine(player: Pick<SimGamePlayer, "out_weeks"> & Partial<Pick<SimGamePlayer, "injury">>, legacy?: string): string {
  const n = player.out_weeks;
  if (player.injury) return n > 0 ? `${player.injury} · out ${n} wk${n === 1 ? "" : "s"}` : `${player.injury} · out`;
  return n > 0 ? (legacy ?? `Out ${n}w`) : "Out";
}

/** The game-day status a healthy player is listed with ("Questionable" yellow, "Doubtful" red), else null. Says nothing about whether he plays. */
export function simGameDayLabel(player: Partial<Pick<SimGamePlayer, "status" | "game_day">> | null | undefined): "Questionable" | "Doubtful" | null {
  if (!player || (player.status && player.status !== "healthy")) return null;
  return player.game_day === "questionable" ? "Questionable" : player.game_day === "doubtful" ? "Doubtful" : null;
}

/** The status the shared injury chip takes for a player row: "Out", "Doubtful", "Questionable" or null. */
export function simInjuryStatus(player: Partial<Pick<SimGamePlayer, "status" | "game_day">>): "Out" | "Doubtful" | "Questionable" | null {
  return player.status === "out" ? "Out" : simGameDayLabel(player);
}

/** Short status text/tone for a player's availability. */
export function simPlayerStatusLabel(player: Pick<SimGamePlayer, "status" | "out_weeks" | "bye_week"> & Partial<Pick<SimGamePlayer, "injury" | "game_day">>): { label: string; tone: SimGameTone } | null {
  if (player.status === "out") {
    return { label: simOutLine(player, `Out ${player.out_weeks}w`), tone: "danger" };
  }
  if (player.status === "bye") return { label: "Bye", tone: "warning" };
  const listed = simGameDayLabel(player);
  if (listed) return { label: listed, tone: listed === "Doubtful" ? "danger" : "warning" };
  return null;
}

// ---------------------------------------------------------------------------
// Waivers, trades

export interface SimClaimDraft {
  add: SimGamePlayer | null;
  drop: SimGamePlayer | null;
  startSlot: SimSlot | null;
}

/** Roster has room for the add without a drop. */
export function simNeedsDrop(rosterSize: number, rosterLimit: number, queuedAdds = 0): boolean {
  return rosterSize + queuedAdds >= rosterLimit;
}

export function simClaimPayload(draft: SimClaimDraft): { add: string; drop: string | null; start_slot: SimSlot | null } | null {
  if (!draft.add) return null;
  return { add: draft.add.id, drop: draft.drop?.id ?? null, start_slot: draft.startSlot };
}

export const SIM_TRADE_MAX_PER_SIDE = 3;
/** A dynasty trade side holds up to 4 assets (players and picks). */
export const SIM_TRADE_MAX_PER_SIDE_DYNASTY = 4;

export function simTradeMaxPerSide(settings: Pick<SimGameSettings, "mode"> | null | undefined): number {
  return settings?.mode === "dynasty" ? SIM_TRADE_MAX_PER_SIDE_DYNASTY : SIM_TRADE_MAX_PER_SIDE;
}

export interface SimTradeDraft {
  partner: string | null;
  give: string[];
  get: string[];
}

export type SimTradeAction =
  | { type: "partner"; teamId: string | null }
  | { type: "toggle"; side: "give" | "get"; id: string; max?: number }
  | { type: "set"; side: "give" | "get"; ids: string[]; max?: number }
  | { type: "load"; give: string[]; get: string[]; max?: number }
  | { type: "seed"; seed: SimTradeSeed; max?: number }
  | { type: "clear" };

/** A player handed to the trade builder from elsewhere (quick view, Players tab, team sheet). `partner` "" keeps the current partner. */
export interface SimTradeSeed {
  partner: string;
  give?: string;
  get?: string;
  /** Counter an offer: replaces both sides with exactly these ids (their offer, ready to edit). */
  fill?: { give: string[]; get: string[] };
  /** Shared leagues: the offer being countered, so the answer closes it. */
  counterOf?: string;
}

/**
 * The one rule for "Add to trade": my player goes on the give side (partner unchanged), an AI
 * team's player picks that team as the partner and goes on the get side. Free agents cannot be
 * traded, so they yield null.
 */
export function simTradeSeedFor(player: Pick<SimGamePlayer, "id" | "owner"> & { pos?: SimPos }, settings?: Pick<SimGameSettings, "kd_v">): SimTradeSeed | null {
  const owner = player.owner;
  if (!owner || owner.type === "free_agent") return null;
  if (settings && player.pos && !simTradableIn(settings, player.pos)) return null; // a kicker or defense on a save from before kd_v
  if (owner.type === "you") return { partner: "", give: player.id };
  return owner.team_id ? { partner: owner.team_id, get: player.id } : null;
}

/** Apply a seed to a draft. Idempotent: adding a player already in the offer leaves it there. */
export function simApplyTradeSeed(draft: SimTradeDraft, seed: SimTradeSeed, max: number = SIM_TRADE_MAX_PER_SIDE): SimTradeDraft {
  if (seed.fill) return { partner: seed.partner || draft.partner, give: [...new Set(seed.fill.give)].slice(0, max), get: [...new Set(seed.fill.get)].slice(0, max) };
  let next = seed.partner && seed.partner !== draft.partner ? { partner: seed.partner, give: draft.give, get: [] as string[] } : draft;
  if (seed.give && !next.give.includes(seed.give) && next.give.length < max) next = { ...next, give: [...next.give, seed.give] };
  if (seed.get && !next.get.includes(seed.get) && next.get.length < max) next = { ...next, get: [...next.get, seed.get] };
  return next;
}

/** What to tell the person when a side of the trade is already full. Adding must never fail silently. */
export function simTradeSideFullText(max: number = SIM_TRADE_MAX_PER_SIDE): string {
  return `That side of the trade is full (${max}). Remove one to add another.`;
}

/** The side a seed could not be added to because it is full (null when the seed fits or only repeats what is already there). */
export function simSeedBlockedSide(draft: SimTradeDraft, seed: SimTradeSeed, max: number = SIM_TRADE_MAX_PER_SIDE): "give" | "get" | null {
  if (seed.fill) return null;
  const switched = Boolean(seed.partner && seed.partner !== draft.partner);
  const get = switched ? [] : draft.get;
  if (seed.give && !draft.give.includes(seed.give) && draft.give.length >= max) return "give";
  if (seed.get && !get.includes(seed.get) && get.length >= max) return "get";
  return null;
}

export const SIM_TRADE_EMPTY: SimTradeDraft = { partner: null, give: [], get: [] };

/** Trade builder reducer: switching partner clears the incoming side; sides cap at 3. */
export function simTradeReducer(state: SimTradeDraft, action: SimTradeAction): SimTradeDraft {
  switch (action.type) {
    case "partner":
      return state.partner === action.teamId ? state : { partner: action.teamId, give: state.give, get: [] };
    case "toggle": {
      const list = state[action.side];
      if (list.includes(action.id)) return { ...state, [action.side]: list.filter((id) => id !== action.id) };
      if (list.length >= (action.max ?? SIM_TRADE_MAX_PER_SIDE)) return state;
      return { ...state, [action.side]: [...list, action.id] };
    }
    case "set":
      return { ...state, [action.side]: [...new Set(action.ids)].slice(0, action.max ?? SIM_TRADE_MAX_PER_SIDE) };
    case "load":
      return { ...state, give: action.give.slice(0, action.max ?? SIM_TRADE_MAX_PER_SIDE), get: action.get.slice(0, action.max ?? SIM_TRADE_MAX_PER_SIDE) };
    case "seed":
      return simApplyTradeSeed(state, action.seed, action.max);
    case "clear":
      return SIM_TRADE_EMPTY;
  }
}

/** A trade can be previewed once a partner is picked and each side has 1-3 players. */
export function simTradeReady(draft: SimTradeDraft): boolean {
  return Boolean(draft.partner) && draft.give.length > 0 && draft.get.length > 0;
}

export function simTradeKey(draft: SimTradeDraft): string {
  return `${draft.partner ?? ""}|${[...draft.give].sort().join(",")}|${[...draft.get].sort().join(",")}`;
}

export function simTradePayload(draft: SimTradeDraft): { partner: string; give: string[]; get: string[] } | null {
  if (!simTradeReady(draft) || !draft.partner) return null;
  return { partner: draft.partner, give: draft.give, get: draft.get };
}

export function simTradeDecisionTone(decision: SimTradeDecision): SimGameTone {
  if (decision === "accept") return "accent"; // their yes is not praise for you: your own lineup line says whether the deal helps
  if (decision === "counter") return "warning";
  return "muted";
}

export function simTradeDecisionLabel(decision: SimTradeDecision): string {
  if (decision === "accept") return "They would accept";
  if (decision === "counter") return "They would counter";
  return "They would decline";
}

/** Can the user send the offer right now (deadline, phase)? Returns the reason when not. */
export function simTradeClosedReason(game: Pick<SimGame, "can_trade" | "phase" | "trade_deadline_week">): string | null {
  if (game.can_trade) return null;
  // The words follow the real reason: the playoffs, the draft, the offseason and a finished season each close trades for their own
  // reason; only a regular-season game past the deadline says "the deadline has passed".
  if (game.phase === "playoffs") return simGameReasonMessage("trades_closed");
  if (game.phase === "draft") return "Trades open once the draft is done.";
  if (game.phase === "offseason") return "Trades are closed until the next season starts.";
  if (game.phase === "complete") return "This season is over, so trades are closed.";
  return simGameReasonMessage("trade_deadline_passed");
}

// ---------------------------------------------------------------------------
// Formatting

export function simFmtPts(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return "-";
  return value.toFixed(1);
}

/** "Bye" / "Out" when the player is not projected any points this week, else null. */
export function simProjNote(player: { projection_note?: "bye" | "out" | null } | null | undefined): "Bye" | "Out" | null {
  const note = player?.projection_note;
  return note === "bye" ? "Bye" : note === "out" ? "Out" : null;
}

/** A projection for display: "Bye" / "Out" instead of a number he will not post this week. */
export function simProjText(player: { projection: number | null | undefined; projection_note?: "bye" | "out" | null } | null | undefined): string {
  return simProjNote(player) ?? simFmtPts(player?.projection);
}

/** True when the player counts toward a team projection this week (not on a bye, not out). */
export function simIsProjected(player: { projection_note?: "bye" | "out" | null } | null | undefined): boolean {
  return simProjNote(player) == null;
}

// --- season labels: "S3 2028" everywhere a season is named (server twin: modules/sim/season_label.py)

/** "S3 2028"; "S3" when the game has no calendar year; the bare year when only that is known; "" when neither. */
export function simSeasonLabel(seasonNo: number | null | undefined, year?: number | null): string {
  const n = seasonNo == null ? 0 : Math.floor(seasonNo);
  if (n < 1) return year ? String(year) : "";
  return year ? `S${n} ${year}` : `S${n}`;
}

/** The label of the season played in `year` of a game that began in `startYear` (season 1); the bare year without a start year. */
export function simSeasonLabelForYear(year: number | null | undefined, startYear: number | null | undefined): string {
  if (!year) return "";
  if (!startYear) return String(year);
  return simSeasonLabel(year - startYear + 1, year);
}

/** Prefer the label the server already built, else build it from the numbers. */
export function simSeasonText(item: { season_label?: string | null; season_no?: number | null; season?: number | null; year?: number | null }): string {
  return item.season_label || simSeasonLabel(item.season_no ?? item.season ?? null, item.year ?? null);
}

export function simFmtRecord(line: { wins: number; losses: number; ties: number }): string {
  return line.ties ? `${line.wins}-${line.losses}-${line.ties}` : `${line.wins}-${line.losses}`;
}

export function simFmtValue(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return "-";
  return value.toFixed(0);
}

export function simFmtAge(age: number | null | undefined): string {
  if (age == null || Number.isNaN(age)) return "";
  return `${Math.floor(age)}`;
}

/** Projection range text: "17.4 (9.1-27.7)". */
export function simFmtProjection(player: Pick<SimGamePlayer, "projection" | "floor" | "ceiling"> & { projection_note?: "bye" | "out" | null }): string {
  const note = simProjNote(player as { projection_note?: "bye" | "out" | null });
  if (note) return note;
  return `${simFmtPts(player.projection)} (${simFmtPts(player.floor)}-${simFmtPts(player.ceiling)})`;
}

/** Anything a sim list can show a player row for: the full row or a brief ref. */
export type SimPlayerRef = Pick<SimGamePlayer, "id" | "name" | "pos"> & Partial<Pick<SimGamePlayer, "headshot_id" | "team" | "age" | "bye_week" | "status" | "out_weeks" | "injury">>;

/** The id the shared avatar fetches a Sleeper photo with (null: show initials). */
export function simHeadshotId(player: Pick<SimPlayerRef, "id" | "headshot_id">): string | null {
  if (player.headshot_id) return player.headshot_id;
  return player.headshot_id === undefined && /^\d+$/.test(player.id) ? player.id : null;
}

/** A sim player (row or brief ref) as the shared player anatomy's `PlayerRef` (what every player template takes). */
export function simPlayerAnatomyRef(player: { id: string; name: string; pos?: string | null; team?: string | null; age?: number | null; headshot_id?: string | null }) {
  return { id: player.id, name: player.name, position: player.pos ?? null, team: player.team ?? null, age: player.age ?? null, headshotId: simHeadshotId(player) };
}

/** Initials for the avatar fallback: a defense shows its team code, a person first + last initial. */
export function simPlayerInitials(player: Pick<SimPlayerRef, "name" | "pos" | "team">): string {
  if (player.pos === "DEF") return (player.team ?? player.name).slice(0, 3).toUpperCase();
  const words = player.name.replace(/[^A-Za-z\s'-]/g, " ").split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  if (words.length === 1) return words[0][0].toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

/**
 * A lineup row already shows its slot ("RB1"); the player's own position
 * chip is only worth showing when it adds information (FLEX, SUPER_FLEX and
 * other multi-position slots), not when it just repeats the slot's position.
 */
export function simSlotRepeatsPosition(slot: string, pos: string): boolean {
  return slot.toUpperCase() === pos.toUpperCase();
}

/** NFL team + age subline for a player row. */
export function simPlayerSubline(player: Partial<Pick<SimGamePlayer, "team" | "age" | "bye_week">>): string {
  const parts: string[] = [];
  if (player.team) parts.push(player.team);
  const age = simFmtAge(player.age ?? null);
  if (age) parts.push(`${age}y`);
  if (player.bye_week) parts.push(`Bye ${player.bye_week}`);
  return parts.join(" · ");
}

export function simOwnerLabel(owner: SimPlayerOwner | null | undefined): string {
  if (!owner) return "";
  if (owner.type === "you") return "Your team";
  if (owner.type === "free_agent") return "Free agent";
  return owner.name ?? "AI team";
}

export function simOwnerTone(owner: SimPlayerOwner | null | undefined): SimGameTone {
  if (!owner) return "muted";
  if (owner.type === "you") return "accent";
  if (owner.type === "free_agent") return "success";
  return "muted";
}

export function simResultLabel(result: SimGameResultKind | undefined): string {
  if (result === "win") return "Win";
  if (result === "loss") return "Loss";
  if (result === "tie") return "Tie";
  if (result === "bye") return "Bye";
  return "";
}

export function simResultTone(result: SimGameResultKind | undefined): SimGameTone {
  if (result === "win") return "success";
  if (result === "loss") return "muted";
  if (result === "tie") return "warning";
  return "muted";
}

/** Heading for the week the game is on. */
export function simWeekHeading(game: Pick<SimGame, "phase" | "week" | "round" | "settings">): string {
  if (game.phase === "draft") return "Draft";
  if (game.phase === "complete") return "Final";
  if (game.phase === "offseason") return "Offseason";
  if (game.phase === "playoffs") return `${simPlayoffRoundLabel(game.week, game.settings)} · Week ${game.week}`;
  return `Week ${game.week} of ${game.settings.regular_weeks}`;
}

/** Playoff week to round name: the last playoff week is the final. */
export function simPlayoffRoundLabel(week: number, settings: Pick<SimGameSettings, "regular_weeks" | "playoff_weeks">): string {
  const index = week - settings.regular_weeks; // 1-based within playoffs
  if (index >= settings.playoff_weeks) return "Championship";
  if (index === settings.playoff_weeks - 1) return "Semifinals";
  return "Quarterfinals";
}

/** A letter grade as a chip tone: green for A / B, slate (muted) below, never orange or red. The full green-to-slate ramp is LetterGrade's. */
export function simGradeTone(letter: string | null | undefined): SimGameTone {
  const band = gradeBand(letter);
  return band === "a" || band === "b" ? "success" : "muted";
}

export function simPlayoffStatusLabel(status: string | undefined): string {
  switch (status) {
    case "in":
      return "In";
    case "clinched":
      return "Clinched";
    case "bye":
      return "Bye";
    case "out":
      return "Out";
    case "eliminated":
      return "Out";
    default:
      return "";
  }
}

/** Playoff outcome color: champion green, a deep run blue, early exit amber, missed slate (never red). */
export function simPlayoffOutcomeTone(result: string | undefined): SimGameTone {
  switch (result) {
    case "champion":
      return "success";
    case "runner_up":
    case "semifinal":
      return "accent";
    case "missed":
      return "muted";
    case "lost_round_1":
    case "lost_round_2":
    case "lost_round_3":
      return "warning";
    default:
      return "muted";
  }
}

export function simPlayoffResultLabel(result: string | undefined): string {
  switch (result) {
    case "champion":
      return "Champion";
    case "runner_up":
      return "Runner-up";
    case "semifinal":
    case "semifinalist":
      return "Semifinals";
    case "quarterfinal":
      return "Quarterfinals";
    case "lost_round_1":
      return "Lost in round 1";
    case "lost_round_2":
      return "Lost in round 2";
    case "lost_round_3":
      return "Lost in round 3";
    case "missed":
    case "missed_playoffs":
      return "Missed playoffs";
    default:
      return result ? result.replace(/_/g, " ") : "";
  }
}

/** Plain-language one-liner for a team-vs-team matchup preview. */
export function simMatchupLine(week: SimGameThisWeek | null | undefined): string {
  if (!week) return "";
  if (week.bye || !week.opponent) return "You have a bye this week.";
  const diff = week.your_projection - week.opponent_projection;
  const favored = Math.abs(diff) < 1 ? "a toss-up" : diff > 0 ? `you are favored by ${diff.toFixed(1)}` : `you are ${Math.abs(diff).toFixed(1)} behind`;
  return `vs ${week.opponent.name}: ${favored}.`;
}

/** The week's one-liner on the Team page: both projections in a simulated game; in a real league only who you play (no projection exists). */
export function simWeekLine(week: SimGameThisWeek | null | undefined, projections = true): string | undefined {
  if (!week) return undefined;
  if (!projections) return week.opponent ? `Week ${week.week}, vs ${week.opponent.name}.` : `Week ${week.week} bye.`;
  return `${week.opponent ? `Week ${week.week} projection ${simFmtPts(week.your_projection)} to ${simFmtPts(week.opponent_projection)}. ` : `Week ${week.week} bye. `}${simMatchupLine(week)}`;
}

/** Transaction feed row text from whatever the engine put in the row. */
export function simTransactionText(row: SimTransaction): string {
  if (typeof row.text === "string" && row.text) return row.text;
  const kind = row.type ?? row.kind ?? "move";
  return `${kind}`.replace(/_/g, " ");
}

/** Glyph + tone for a league transaction row: trade accent swap, waiver add green, drop red, injury red cross. */
export function simTransactionGlyph(row: Pick<SimTransaction, "type" | "kind">): { glyph: ReviewGlyph; tone: SimGameTone } {
  const kind = `${row.type ?? row.kind ?? ""}`.toLowerCase();
  if (kind === "rules") return { glyph: "stats", tone: "accent" };
  if (kind.includes("trade")) return { glyph: "trade", tone: "accent" };
  if (kind.includes("injur")) return { glyph: "injury", tone: "danger" };
  if (kind.includes("drop") || kind.includes("cut") || kind.includes("release")) return { glyph: "bust", tone: "warning" };
  if (kind.includes("waiver") || kind.includes("add") || kind.includes("claim") || kind.includes("sign")) return { glyph: "waiver", tone: "success" };
  return { glyph: "stats", tone: "muted" };
}

/** Tone for a player's role inside a transaction: what a team got/added is green, what it sent/dropped is red. */
export function simTransactionRoleTone(role: string | undefined): SimGameTone {
  switch (role) {
    case "add":
    case "get":
      return "success";
    case "drop":
    case "give":
      return "muted";
    default:
      return "muted";
  }
}

/** Playoff-race chip color: in/clinched/bye green, out/eliminated slate (never red), anything else muted. */
export function simPlayoffStatusTone(status: string | undefined): SimGameTone {
  switch (status) {
    case "in":
    case "clinched":
    case "bye":
      return "success";
    case "out":
    case "eliminated":
      return "muted";
    case "bubble":
      return "warning";
    default:
      return "muted";
  }
}

/** Streak color from text like "W3" / "L2": wins green, losses slate (never red), anything else muted. */
export function simStreakTone(streak: string | undefined | null): SimGameTone {
  const first = (streak ?? "").trim().charAt(0).toUpperCase();
  if (first === "W") return "success";
  if (first === "L") return "muted";
  return "muted";
}

/** Matchup card tone from the projection gap: favored green, behind or toss-up the neutral accent (never red: trailing is not an error), a bye amber. */
export function simMatchupTone(week: SimGameThisWeek | null | undefined): SimGameTone {
  if (!week) return "muted";
  if (week.bye || !week.opponent) return "warning";
  const diff = week.your_projection - week.opponent_projection;
  if (Math.abs(diff) < 1) return "accent";
  return diff > 0 ? "success" : "accent";
}

/** Glyph for a notice by tone (shared by every in-game message strip). */
export function simNoticeGlyph(tone: SimGameTone): ReviewGlyph {
  switch (tone) {
    case "success":
      return "boom";
    case "danger":
      return "injury";
    case "warning":
      return "lineup";
    default:
      return "stats";
  }
}

/** Team id to display name from a league teams list. */
export function simTeamNameMap(teams: { team_id: string; name: string }[] | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  for (const t of teams ?? []) map[t.team_id] = t.name;
  return map;
}

// ---------------------------------------------------------------------------
// Setup copy

export const SIM_SCORING_LABELS: Record<SimScoring, string> = { ppr: "PPR", half: "Half PPR", std: "Standard" };

/** The quick-start defaults, used until the options response says otherwise (12 teams, half PPR, standard lineup). */
export const SIM_SETUP_FALLBACK = {
  teams: 12,
  scoring: "half" as SimScoring,
  te_premium: 0,
  superflex: false,
  flex_type: "flex" as SimFlexType,
  wr_slots: 2 as SimWrSlots,
  include_k: true,
  include_def: false,
  tiebreaker: "points_for" as SimTiebreaker,
  bench: 8,
  draftSpareSpots: 2,
};

export const SIM_TE_PREMIUM_LABELS: Record<number, string> = { 0: "Off", 0.5: "+0.5 per catch", 1: "+1 per catch" };

/** Which positions the FLEX slot takes: "flex" = RB/WR/TE (default), "rb_wr" = RB/WR only (server: flex_type). */
export type SimFlexType = "flex" | "rb_wr";
export const SIM_FLEX_TYPE_LABELS: Record<SimFlexType, string> = { flex: "RB / WR / TE", rb_wr: "RB / WR" };

export interface SimSetupState {
  start: SimStartKind;
  /** Chosen real league (start === "league"). */
  leagueId: string;
  /** League start: where the game begins. Only sent (and only shown) with "Use my league". */
  startPoint: SimStartPoint;
  teams: number;
  scoring: SimScoring;
  tePremium: number;
  superflex: boolean;
  /** Flex eligibility: "flex" = RB/WR/TE (default), "rb_wr" = RB/WR only. */
  flexType: SimFlexType;
  /** Starting WR slots: 2 (default) or 3. */
  wrSlots: SimWrSlots;
  includeK: boolean;
  includeDef: boolean;
  tiebreaker: SimTiebreaker;
  bench: number;
  difficulty: SimDifficulty;
  slot: string;
  auto: boolean;
  /** Draft & Watch (fresh redraft): mock draft, then watch the season. Lineups are always auto-set while it is on. */
  watch: boolean;
  watchWaivers: string;
  watchTrades: string;
  /** Custom team name text (used when `nameChoice` is SIM_NAME_CUSTOM). */
  name: string;
  /** Fresh league: SIM_NAME_RANDOM, SIM_NAME_CUSTOM, or a preset name. */
  nameChoice: string;
  /** Start-from-league: the roster picked from the league's teams. Never a typed name. */
  rosterId: string;
  /** Redraft (one season) or dynasty (several, with an offseason). */
  mode: SimMode;
  /** Dynasty: how many seasons (the cap). */
  seasons: number;
  /** Dynasty: rounds in each rookie draft. */
  rookieRounds: number;
  /** IR / taxi: null means "the engine default" (or the league's own on a league import) and is not sent. */
  irSlots: number | null;
  taxiSlots: number | null;
  taxiYears: number | null;
}

/** Dynasty setup fallbacks, used until the options response says otherwise. */
export const SIM_DYNASTY_FALLBACK = { seasons: 5, rookieRounds: 4, irSlots: 2, taxiSlots: 0, taxiSlotsDynasty: 4, taxiYears: 2 };

export const SIM_NAME_RANDOM = "__random__";
export const SIM_NAME_CUSTOM = "__custom__";
export const SIM_TEAM_NAME_MAX = 40;

/** Every field at its quick-start default (from the API's options when loaded). */
/** How many wide receivers start: 2 (default) or 3 (server: wr_slots). */
export type SimWrSlots = 2 | 3;
export const SIM_WR_SLOTS_LABELS: Record<SimWrSlots, string> = { 2: "2 WR", 3: "3 WR" };

export function simSetupDefaults(options: SimGameOptionsResponse | null | undefined): SimSetupState {
  const o = options?.options;
  return {
    start: "fresh",
    leagueId: "",
    startPoint: o?.start_point?.default ?? "preseason",
    teams: o?.teams.default ?? SIM_SETUP_FALLBACK.teams,
    scoring: o?.scoring.default ?? SIM_SETUP_FALLBACK.scoring,
    tePremium: o?.te_premium?.default ?? SIM_SETUP_FALLBACK.te_premium,
    superflex: o?.superflex?.default ?? SIM_SETUP_FALLBACK.superflex,
    flexType: o?.flex_type?.default ?? SIM_SETUP_FALLBACK.flex_type,
    wrSlots: o?.wr_slots?.default ?? SIM_SETUP_FALLBACK.wr_slots,
    includeK: o?.include_k?.default ?? SIM_SETUP_FALLBACK.include_k,
    includeDef: o?.include_def?.default ?? SIM_SETUP_FALLBACK.include_def,
    tiebreaker: o?.tiebreaker?.default ?? SIM_SETUP_FALLBACK.tiebreaker,
    bench: o?.bench?.default ?? SIM_SETUP_FALLBACK.bench,
    difficulty: o?.difficulty.default ?? "normal",
    slot: "",
    auto: o?.auto_lineup.default ?? false,
    watch: false,
    watchWaivers: SIM_WATCH_DEFAULTS.waivers,
    watchTrades: SIM_WATCH_DEFAULTS.trades,
    name: "",
    nameChoice: SIM_NAME_RANDOM,
    rosterId: "",
    mode: o?.mode?.default ?? "redraft",
    seasons: o?.seasons?.default ?? SIM_DYNASTY_FALLBACK.seasons,
    rookieRounds: o?.rookie_rounds?.default ?? SIM_DYNASTY_FALLBACK.rookieRounds,
    irSlots: null,
    taxiSlots: null,
    taxiYears: null,
  };
}

/** True when any "Advanced options" field differs from its default (so a collapsed section can say so). */
export function simSetupAdvancedChanged(state: SimSetupState, defaults: SimSetupState): number {
  const keys: (keyof SimSetupState)[] = [
    "scoring", "tePremium", "superflex", "flexType", "wrSlots", "includeK", "includeDef", "tiebreaker", "bench", "teams",
    "mode", "seasons", "rookieRounds", "irSlots", "taxiSlots", "taxiYears",
  ];
  return keys.filter((key) => state[key] !== defaults[key]).length;
}

/**
 * Starting slots, roster size and draft rounds from the lineup toggles. Mirrors
 * modules/sim/game_types.py derive_layout (tests pin both to the same table):
 * QB, 2 RB, 2 or 3 WR, TE, FLEX, then SUPER_FLEX / K / DEF; roster = starters +
 * bench; the draft leaves `spare` spots open for the wire.
 */
export function simDeriveLayout(
  s: Pick<SimSetupState, "superflex" | "includeK" | "includeDef" | "bench"> & Partial<Pick<SimSetupState, "flexType" | "wrSlots">>,
  baseSlots: SimSlot[] = ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"],
  spare: number = SIM_SETUP_FALLBACK.draftSpareSpots,
): { slots: SimSlot[]; rosterLimit: number; rounds: number } {
  const slots: SimSlot[] = baseSlots.map((slot) => (slot === "FLEX" && s.flexType === "rb_wr" ? "WRRB_FLEX" : slot));
  if (s.wrSlots === 3) slots.splice(slots.lastIndexOf("WR") + 1, 0, "WR");
  if (s.superflex) slots.push("SUPER_FLEX");
  if (s.includeK) slots.push("K");
  if (s.includeDef) slots.push("DEF");
  const rosterLimit = slots.length + s.bench;
  return { slots, rosterLimit, rounds: rosterLimit - spare };
}

/** The team name a fresh league sends: collapses runs of whitespace, keeps emoji and apostrophes, caps at the server limit. */
export function simCleanTeamName(raw: string): string {
  return Array.from(raw.split(/\s+/).filter(Boolean).join(" ")).slice(0, SIM_TEAM_NAME_MAX).join("");
}

/** The POST /v1/sim/games body for the form. "league" sends only what the league does not decide, and picks the team by roster_id. */
export function simSetupBody(state: SimSetupState): SimGameCreateBody {
  const watching = state.watch && state.start === "fresh" && state.mode !== "dynasty";
  const common = { difficulty: state.difficulty, auto_lineup: watching ? true : state.auto, tiebreaker: state.tiebreaker };
  const dynasty = state.mode === "dynasty";
  const reserves: SimGameCreateBody = {
    ...(state.irSlots != null ? { ir_slots: state.irSlots } : {}),
    ...(state.taxiSlots != null ? { taxi_slots: state.taxiSlots } : {}),
    ...(state.taxiYears != null ? { taxi_years: state.taxiYears } : {}),
  };
  if (state.start === "league") {
    return {
      ...common,
      start: "league",
      league_id: state.leagueId,
      ...(state.rosterId ? { roster_id: state.rosterId } : {}),
      ...(state.startPoint === "current" ? { start_point: "current" as const } : {}),
      ...(dynasty ? { mode: "dynasty" as const, seasons: state.seasons, rookie_rounds: state.rookieRounds } : {}),
      ...reserves,
    };
  }
  const custom = simCleanTeamName(state.name);
  const nameField =
    state.nameChoice === SIM_NAME_RANDOM
      ? { random_team_name: true }
      : state.nameChoice === SIM_NAME_CUSTOM
        ? custom
          ? { team_name: custom }
          : {}
        : { team_name: state.nameChoice };
  return {
    ...common,
    ...nameField,
    teams: state.teams,
    scoring: state.scoring,
    te_premium: state.tePremium,
    superflex: state.superflex,
    ...(state.flexType !== "flex" ? { flex_type: state.flexType } : {}), // the default is never sent, like the server never saves it
    ...(state.wrSlots !== 2 ? { wr_slots: state.wrSlots } : {}), // likewise: two WR is the default
    include_k: state.includeK,
    include_def: state.includeDef,
    bench: state.bench,
    mode: dynasty ? "dynasty" : "redraft",
    ...(watching ? { watch: true, watch_waivers: state.watchWaivers, watch_trades: state.watchTrades } : {}),
    ...(dynasty ? { seasons: state.seasons, rookie_rounds: state.rookieRounds } : {}),
    ...reserves,
    user_slot: state.slot ? Number(state.slot) : null,
  };
}

/** Why the form cannot be submitted, or null. */
export function simSetupBlock(state: SimSetupState): string | null {
  if (state.start === "league") {
    if (!state.leagueId) return "Pick one of your leagues to start from.";
    if (!state.rosterId) return "Pick which team is yours.";
    return null;
  }
  if (state.nameChoice === SIM_NAME_CUSTOM && !simCleanTeamName(state.name)) return "Type a team name, or pick one from the list.";
  return null;
}

/** The roster to preselect once a league's teams load: the account's own, else none (the player must choose). */
export function simPreselectedRosterId(res: Pick<SimLeagueTeamsResponse, "you_roster_id" | "teams"> | null | undefined): string {
  const teams = res?.teams ?? [];
  const id = res?.you_roster_id ?? teams.find((t) => t.is_you)?.roster_id ?? "";
  return id && teams.some((t) => t.roster_id === id) ? id : "";
}

/** One line for a league team in the picker: name, owner, record and rank. */
export function simLeagueTeamLabel(team: SimImportTeam): string {
  const record = simFmtRecord(team);
  const bits = [team.team_name];
  if (team.owner_name && team.owner_name !== team.team_name) bits.push(team.owner_name);
  bits.push(record === "0-0" ? "no games yet" : record);
  if (record !== "0-0" && team.rank) bits.push(`#${team.rank}`);
  return bits.join(" · ");
}

/** Label for the preset-name picker entries. */
export function simTeamNameChoices(options: SimGameOptionsResponse | null | undefined): { value: string; label: string }[] {
  const presets = options?.options?.team_names?.values ?? [];
  return [
    { value: SIM_NAME_RANDOM, label: "Random" },
    ...presets.map((name) => ({ value: name, label: name })),
    { value: SIM_NAME_CUSTOM, label: "Custom name..." },
  ];
}

/** Saved leagues the game can start from: Sleeper leagues only (imported platforms carry a prefix). */
export function simImportableLeagues<T extends { league_id: string }>(rows: T[] | null | undefined): T[] {
  return (rows ?? []).filter((row) => typeof row.league_id === "string" && row.league_id !== "" && !row.league_id.includes(":"));
}

/** Plain words for the saved league settings ("14 teams · Half PPR · TE premium · Superflex"). */
export function simSettingsSummary(settings: Partial<SimGameSettings> | undefined): string {
  if (!settings) return "";
  const parts: string[] = [];
  if (settings.teams) parts.push(`${settings.teams} teams`);
  if (settings.scoring) parts.push(SIM_SCORING_LABELS[settings.scoring] ?? settings.scoring);
  if (settings.te_premium) parts.push(`TE premium +${settings.te_premium}`);
  if (settings.superflex) parts.push("Superflex");
  if (settings.flex_type === "rb_wr") parts.push("RB/WR flex");
  if (settings.wr_slots === 3) parts.push("3 WR");
  if (settings.include_def) parts.push("DEF");
  if (settings.include_k === false) parts.push("No kickers");
  if (settings.tiebreaker === "head_to_head") parts.push("Head-to-head tiebreak");
  if (settings.mode === "dynasty") parts.unshift(settings.seasons ? `Dynasty (${settings.seasons} seasons)` : "Dynasty");
  if (settings.start === "league") parts.push(settings.start_week ? `From your league, Week ${settings.start_week}` : "From your league");
  return parts.join(" · ");
}

/**
 * Heads-up after a league game opens, or null. Only a league game that asked for "Current point" says anything: it either
 * opened mid-season (and says so, plus a passed trade deadline) or, with no regular season to pick up, started at Week 1.
 */
export function simStartNotice(
  game: { notes?: readonly string[]; settings?: Partial<SimGameSettings> } | null | undefined,
  body: Pick<SimGameCreateBody, "start" | "start_point">,
): string | null {
  if (body.start !== "league" || body.start_point !== "current" || !game) return null;
  const week = game.settings?.start_week;
  if (!week) {
    return "Your league is not in its regular season right now, so the game started at Week 1 of the preseason.";
  }
  const passed = (game.notes ?? []).includes("trade_deadline_passed");
  return `Started at Week ${week} with your league's real record and lineups.${passed ? " Your league's trade deadline has already passed, so trades are closed." : ""}`;
}

/** What the setup tells the player about the league they are about to start. */
export function simSetupSummary(state: SimSetupState, layoutHint?: SimGameOptionsResponse["layout"]): string {
  const dynasty = state.mode === "dynasty";
  if (state.start === "league") {
    const base =
      state.startPoint === "current"
        ? "Your league's size, lineup, scoring, rosters and record as of its current week, then the rest of the season. Nothing changes in your real league."
        : "Your league's size, lineup, scoring and current rosters. A new 14-week season; nothing changes in your real league.";
    return dynasty ? `${base} ${simDynastyLine(state.seasons, state.rookieRounds)}` : base;
  }
  const layout = simDeriveLayout(state, layoutHint?.base_slots, layoutHint?.draft_spare_spots);
  const base = `${state.teams} teams, ${layout.rounds}-round snake draft. Starters: ${layout.slots.join(", ")}. Roster ${layout.rosterLimit}.`;
  return dynasty ? `${base} ${simDynastyLine(state.seasons, state.rookieRounds)}` : base;
}

/** "Dynasty: 5 seasons, a 4-round rookie draft each offseason." */
export function simDynastyLine(seasons: number, rookieRounds: number): string {
  return `Dynasty: up to ${seasons} seasons, with a ${rookieRounds}-round rookie draft each offseason.`;
}

/** Plain note under the mode choice when a real league is imported as dynasty. */
export function simSetupDynastyNote(state: Pick<SimSetupState, "start" | "mode">): string | null {
  if (state.mode !== "dynasty") return null;
  const base =
    state.start === "league"
      ? "Starting from your league as dynasty brings its traded picks, taxi squad and IR along."
      : "Dynasty keeps your team going for several seasons. After each one: aging, retirements, a rookie draft and roster cuts.";
  return `${base} ${SIM_SETUP_ROOKIE_CLASS_NOTE}`;
}

/** One plain sentence for the dynasty setup: the rookie classes are not the real NFL draft. */
export const SIM_SETUP_ROOKIE_CLASS_NOTE = "Incoming rookie classes are simulated, with generated names and talent.";

/** The disclosure shown the first time a rookie draft opens and behind every "Generated class" info tap. */
export const SIM_GENERATED_CLASS_NOTICE =
  "These rookies are simulated, not the real NFL draft class. Names and talent are generated for the game.";

/** Short chip label for a generated rookie class. */
export const SIM_GENERATED_CLASS_LABEL = "Generated class";

/** "Generated class" or "Generated class - strong" when the strength is known. */
export function simGeneratedClassLabel(strength?: SimRookieClassStrength | string | null): string {
  return strength === "weak" || strength === "average" || strength === "strong" ? `${SIM_GENERATED_CLASS_LABEL} - ${strength}` : SIM_GENERATED_CLASS_LABEL;
}

/** The chip label for an offseason payload, or null when the class is not generated (older saves). */
export function simRookieClassChip(off: Pick<SimOffseason, "rookie_class"> | null | undefined): string | null {
  const rc = off?.rookie_class;
  return rc && rc.generated ? simGeneratedClassLabel(rc.strength) : null;
}

/** True for a rookie row that is simulated (draws the small per-row chip). */
export function simPlayerIsGenerated(player: Pick<SimGamePlayer, "generated">): boolean {
  return player.generated === true;
}

/** Storage key for "this game's generated-class popup was dismissed". */
export function simRookieNoticeKey(gameId: string): string {
  return `fgl:sim-rookie-notice:${gameId}`;
}

/** Mode choices the options say are playable ("Redraft" and, when available, "Dynasty"). */
export function simSetupModes(options: SimGameOptionsResponse | null | undefined): { value: SimMode; label: string }[] {
  const modes = options?.options?.mode;
  const labels: Record<SimMode, string> = { redraft: "Redraft", dynasty: "Dynasty" };
  const values = modes?.values ?? ["redraft"];
  return values.map((value) => ({ value, label: labels[value] ?? value }));
}

/** Is this mode Pro, for an account known to be on Free? False for Pro, and while the plan is not loaded (never a lock on a guess). */
export function simModeNeedsPro(options: SimGameOptionsResponse | null | undefined, mode: SimMode): boolean {
  if (options?.is_premium !== false) return false;
  return options?.options?.mode?.modes?.find((m) => m.id === mode)?.requires_pro === true;
}

/** The one line before starting: what Free includes and what Pro adds. Null for Pro or while the plan is not loaded. */
export function simFreeSeasonLine(options: SimGameOptionsResponse | null | undefined): string | null {
  if (options?.is_premium !== false) return null;
  const plan = options.free_plan;
  if (options.free_season_used) return `Your free season is used. Pro adds dynasty, more seasons and up to ${plan?.pro_games ?? 3} games.`;
  const seasons = plan?.seasons ?? 1;
  return `Free: ${seasons} season. Pro: dynasty, more seasons and up to ${plan?.pro_games ?? 3} games.`;
}

/** The engine default for taxi slots in this mode (0 in redraft, 4 in dynasty by default). */
export function simSetupTaxiDefault(options: SimGameOptionsResponse | null | undefined, mode: SimMode): number {
  const t = options?.options?.taxi_slots;
  if (mode === "dynasty") return t?.default_dynasty ?? SIM_DYNASTY_FALLBACK.taxiSlotsDynasty;
  return t?.default ?? SIM_DYNASTY_FALLBACK.taxiSlots;
}

/** Pill options for a "Default or 0..max" count (null = the default, labelled with its value when known). */
export function simSetupCountOptions(max: number, defaultValue: number | null, min = 0): { label: string; value: string }[] {
  const out = [{ label: defaultValue == null ? "Default" : `Default (${defaultValue})`, value: "" }];
  for (let n = min; n <= max; n += 1) out.push({ label: String(n), value: String(n) });
  return out;
}

/** Difficulty only changes the AI managers; your own dice are identical at every level. */
export const SIM_DIFFICULTY_COPY: Record<SimDifficulty, { label: string; blurb: string }> = {
  easy: { label: "Easy", blurb: "Looser AI managers: more passive, more trade-friendly, slower on waivers." },
  normal: { label: "Normal", blurb: "A mixed league of AI managers. The default." },
  hard: { label: "Hard", blurb: "Sharper AI managers: tighter trades and smarter waiver moves." },
};

/** "You have 3 of 3 saved games" (singular when the limit is 1). */
export function simSavedGamesCount(gameCount: number, maxGames: number): string {
  return `You have ${gameCount} of ${maxGames} saved game${maxGames === 1 ? "" : "s"}`;
}

/** Why the New game button is unavailable, or null when you can start one. */
export function simNewGameBlock(
  gameCount: number,
  maxGames: number,
  isPremium: boolean | undefined,
  freeSeasonUsed?: boolean,
): string | null {
  if (isPremium === false && freeSeasonUsed) {
    return "You have used your 1 free season. Go Pro for more seasons, dynasty and up to 3 saved games.";
  }
  if (gameCount < maxGames) return null;
  const count = simSavedGamesCount(gameCount, maxGames);
  if (isPremium === false) return `${count}. Free includes 1 season in 1 saved game. Go Pro for more seasons and up to 3 games.`;
  // Only a Pro account frees room by deleting. With the plan not loaded, do not promise that.
  if (isPremium === undefined) return `${count}. That is the most allowed on your plan.`;
  return `${count}. That is the most allowed, so delete one to start another.`;
}

/** Deleting a game frees a slot only for Pro. For Free the free season is used up for good, so offer no "delete one". */
export function simCanManageGames(isPremium: boolean | undefined): boolean {
  return isPremium === true;
}

/** Confirm text for the trash can on a saved game. Free accounts are told plainly that a delete gives no new free season. */
export function simGameDeletePrompt(isPremium: boolean | undefined, freeSeasonUsed?: boolean): string {
  const base = "Delete this game? It can't be undone.";
  if (isPremium === true) return base;
  if (isPremium === false) {
    return freeSeasonUsed === false ? base : `${base} Deleting it does not give you another free season.`;
  }
  // Plan not loaded yet: the server only reports a used free season for Free accounts.
  if (freeSeasonUsed === true) return `${base} Deleting it does not give you another free season.`;
  return `${base} If you are on Free, deleting it does not give you another free season.`;
}

/** Names a saved game in the delete confirm (the list has no team name): stage, grade, league shape. */
export function simGameDeleteName(game: Pick<SimGameLite, "status" | "current_week" | "grade_letter" | "settings">): string {
  const shape = simSettingsSummary(game.settings);
  const line = simGameLiteLine(game);
  return shape ? `${line} (${shape})` : line;
}

/** Inline confirm copy for deleting one saved game. */
export function simGameDeleteConfirm(game: Pick<SimGameLite, "status" | "current_week" | "grade_letter" | "settings">): string {
  return `Delete ${simGameDeleteName(game)}? This cannot be undone. The whole season and its grade are removed.`;
}

/**
 * What to do when deleting a saved game from the list fails. 404 means it is
 * already gone (drop it from the list); 409/503 are retryable; anything else
 * shows the message. `refresh` asks the caller to reload the list.
 */
export function simGameDeleteFailure(error: unknown): { message: string; tone: "success" | "warning" | "danger"; remove: boolean; refresh: boolean } {
  const e = (typeof error === "object" && error !== null ? error : {}) as { status?: number; code?: string; message?: string };
  if (e.status === 404) return { message: "That game was already deleted.", tone: "warning", remove: true, refresh: true };
  if (e.status === 409) return { message: "The game changed somewhere else. We reloaded your games. Try again.", tone: "warning", remove: false, refresh: true };
  if (e.status === 503 || e.code === "server_busy") return { message: "The simulator is busy right now. Try again in a few seconds.", tone: "warning", remove: false, refresh: false };
  const message = simErrorText(error, "Could not delete the game. Try again.");
  return { message, tone: "danger", remove: false, refresh: false };
}

/** One-line status for a saved game card. */
export function simGameLiteLine(game: Pick<SimGameLite, "status" | "current_week" | "grade_letter" | "settings">): string {
  if (game.status === "drafting") return "Draft in progress";
  if (game.status === "complete") return game.grade_letter ? `Finished · Grade ${game.grade_letter}` : "Finished";
  if (game.status === "playoffs") return `Playoffs · Week ${game.current_week}`;
  if (game.status === "offseason") return "Offseason · next: Rookie draft";
  const total = game.settings.regular_weeks;
  return total ? `Week ${game.current_week} of ${total}` : `Week ${game.current_week}`;
}

// ---------------------------------------------------------------------------
// Home dashboard and team scouting (GET /home, GET /teams/{id})

export interface SimTeamRef {
  team_id: string;
  name: string;
  persona_id?: string;
  is_you?: boolean;
}

export interface SimTeamRecord {
  wins: number;
  losses: number;
  ties: number;
  pf: number;
  pa: number;
  rank: number;
  streak?: string;
  seed?: number | null;
  playoff_status?: string;
}

export interface SimTeamProfile {
  team_id: string;
  name: string;
  owner?: string;
  is_you: boolean;
  persona: SimGamePersona;
  record: SimTeamRecord | null;
  power_rank: number;
  avg_age: number | null;
  roster_size: number;
}

/** One team in GET /league/rosters: the League tab's who-has-who row and the trade partner card. */
export interface SimLeagueRosterTeam extends SimTeamProfile {
  positions: SimPositionGrade[];
  strengths: SimPos[];
  needs: SimPos[];
  /** Positions with spare depth to trade from (two or more players beyond the starters). */
  surplus: SimPos[];
  /** Highest-value players held (roster, IR and taxi). */
  top_assets: SimGamePlayer[];
  /** Everyone the team holds, by value; `squad` says roster, ir or taxi. */
  players: SimGamePlayer[];
  /** This week's trade block of the team (null when it is not shopping); absent in a game without a block. */
  block?: { stance: "contending" | "rebuilding" | "balanced"; looking_for: SimPos | null; items: { id: string; why: string }[] } | null;
}

export interface SimBlockItem {
  asset: SimTradeAsset;
  why: string;
}

/** What one AI team is shopping this week and what it says it needs. */
export interface SimTeamBlock {
  team_id: string;
  name: string;
  /** Null for a person's team in a shared league (they set no stance). */
  stance: "contending" | "rebuilding" | "balanced" | null;
  /** Shared leagues: false for a person's team. Absent in a solo game (every team is AI). */
  is_ai?: boolean;
  looking_for: SimPos | null;
  needs: SimPos[];
  items: SimBlockItem[];
}

/** GET / PUT /block: your block, who is shopping around the league, and how many offers answered your block this week. */
export interface SimBlockResponse extends SimGameEnvelope {
  enabled?: boolean;
  mine?: { asset: SimTradeAsset; looking_for: SimPos | null; since_week: number | null }[];
  league?: SimTeamBlock[];
  max_items?: number;
  offers_from_block?: number;
}

export interface SimLeagueRostersResponse extends SimGameEnvelope {
  teams?: SimLeagueRosterTeam[];
  week?: number;
}

export type SimNeedLevel = "strength" | "ok" | "need";

export interface SimPositionGrade {
  pos: SimPos;
  rank: number;
  teams: number;
  level: SimNeedLevel;
  depth: number;
  starters: number;
  strength: number;
}

export interface SimTeamMove {
  week: number;
  type: string;
  text: string;
  players: SimTransactionPlayer[];
}

export interface SimHomeMatchupRow {
  slot: SimSlot;
  you: SimGamePlayer | null;
  opp: SimGamePlayer | null;
  /** A real league: their player for this slot stays hidden until his own game starts. */
  opp_hidden?: boolean;
}

export interface SimHomeMatchup {
  week: number;
  bye: boolean;
  kind: "regular" | "playoff";
  opponent: (SimTeamRef & { record: SimTeamRecord | null; persona: SimGamePersona }) | null;
  you_record?: SimTeamRecord | null;
  you_projection?: number;
  opp_projection?: number;
  /** Chance (0 to 1) you outscore the opponent, from the projection spread. */
  win_prob?: number;
  rows: SimHomeMatchupRow[];
  you_flagged?: number;
  opp_flagged?: number;
}

export type SimChecklistSeverity = "danger" | "warning" | "accent" | "ok";
export type SimTabTarget = "home" | "team" | "players" | "trades" | "league" | "more";

export interface SimChecklistItem {
  id: "cuts" | "lineup" | "waivers" | "byes" | "offers" | string;
  label: string;
  detail: string;
  done: boolean;
  target: SimTabTarget;
  severity: SimChecklistSeverity;
}

export interface SimHomeOffer {
  id: string;
  from: SimTeamRef;
  you_give: SimGamePlayer[];
  you_get: SimGamePlayer[];
  expires_week: number;
}

export interface SimWaiverSuggestion {
  player: SimGamePlayer;
  gain_now: number;
  gain_ros: number;
  reasons: string[];
  drop: SimGamePlayer | null;
  covers: SimGamePlayer | null;
  for_slot: string | null;
}

export interface SimByeAlert {
  week: number;
  weeks_away: number;
  slot: SimSlot;
  /** Your rank at the position, e.g. "WR1". */
  pos_label: string;
  player: SimGamePlayer;
  covered: boolean;
  covered_by: SimGamePlayer | null;
  replacements: SimGamePlayer[];
  message: string;
}

export interface SimHomeInjury {
  player: SimGamePlayer;
  out_weeks: number;
  starting: boolean;
  note: string;
}

export interface SimTrendRow {
  player: SimGamePlayer;
  last_week: number;
  /** Last week's points minus the player's preseason projection. */
  delta: number;
  avg: number;
  /** A real league measures the swing from the player's own season average (it has no projection). */
  basis?: "season_average";
}

export interface SimHomeStandings {
  rows: SimStandingRow[];
  playoff_spots: number;
  games_left: number;
  your_rank: number | null;
  /** Wins ahead of (positive) or behind (negative) the playoff cut line. */
  margin: number | null;
  in_playoffs: boolean;
}

/** One weekly award, derived by the engine from that week's own results. */
export interface SimWeekAward {
  key: "player_of_week" | "best_manager" | "upset" | "hard_luck";
  team_id: string;
  team_name: string;
  pts?: number;
  player?: SimGamePlayer | null;
  efficiency?: number;
  optimal_pts?: number;
  opponent_id?: string;
  opponent_name?: string;
  opp_pts?: number;
  rank_gap?: number;
  margin?: number;
}

export interface SimArcWeek {
  week: number;
  ranks: Record<string, number>;
  wins: Record<string, number>;
}

export interface SimArcTeam {
  rank: number;
  team_id: string;
  name: string;
  persona_id?: string | null;
  is_you: boolean;
  wins: number;
  losses: number;
  ties: number;
  pf: number;
  seed: number | null;
  playoff_status: string;
  /** Wins ahead of (positive) or behind (negative) the cut line; null with no cut. */
  cut_margin: number | null;
  clinch: "clinched" | "eliminated" | null;
  /** The engine's playoff-odds estimate, 0 to 1. */
  odds: number | null;
  bye: boolean;
  games_left: number;
}

export interface SimArcPathGame {
  week: number;
  bye: boolean;
  team_id?: string;
  name?: string;
  persona_id?: string | null;
  rank?: number;
  wins?: number;
  losses?: number;
  ties?: number;
}

export interface SimArcRival {
  team_id: string;
  name: string;
  persona_id?: string | null;
  w: number;
  l: number;
  t: number;
  games: number;
  /** [margin, season_no, week] of the closest meeting. */
  closest: [number, number, number] | null;
  last: [number, number, number, number] | null;
  rank: number | null;
}

/** GET /home `arc`: the rank history and the playoff picture, read off what the game stored (modules/sim/game_arc.py). */
export interface SimArc {
  season_no: number;
  week: number;
  regular_weeks: number;
  playoff_spots: number;
  bye_spots: number;
  weeks: SimArcWeek[];
  /** Played weeks whose standings table was never stored (the chart starts where the data does). */
  missing_weeks: number[];
  history_from: number | null;
  picture: SimArcTeam[];
  path: SimArcPathGame[];
  form: { week: number; result: "w" | "l" | "t"; pts: number; opp_pts: number; opponent_name: string }[];
  runs: { longest_w: number; longest_l: number; current: string };
  awards: { season_no: number; week: number; items: SimWeekAward[] }[];
  awards_since: { season_no: number; week: number } | null;
  rivals: SimArcRival[];
  rivals_since: { season_no: number; week: number } | null;
  odds_note?: string;
}

export interface SimHomeSpotlight {
  week: number;
  text: string;
  headline: string;
  team_a: SimTeamRef;
  team_b: SimTeamRef;
  players: SimTransactionPlayer[];
}

export interface SimHomeResponse extends SimGameEnvelope {
  achievements?: SimAchievementsPayload;
  week?: number;
  phase?: "regular_season" | "playoffs";
  matchup?: SimHomeMatchup | null;
  checklist?: SimChecklistItem[];
  inbox?: { count: number; open: boolean; items: SimHomeOffer[] };
  waiver_suggestions?: SimWaiverSuggestion[];
  bye_alerts?: SimByeAlert[];
  injuries?: SimHomeInjury[];
  hot_cold?: { hot: SimTrendRow[]; cold: SimTrendRow[]; wire: SimTrendRow[] };
  standings?: SimHomeStandings;
  /** Rank by week, the playoff picture and the path ahead (older servers omit it). */
  arc?: SimArc | null;
  league?: { recent: (SimTransaction & { team_id: string; text: string })[]; spotlight: SimHomeSpotlight | null };
  /** IR / taxi usage (reserve games only). */
  reserves?: { ir_used: number; ir_slots: number; taxi_used: number; taxi_slots: number };
  /** Dynasty games only: where you are and what you hold. `next_pick` is a pick id "season:round:team". */
  dynasty?: { season_no: number; seasons: number; year?: number; season_label?: string; picks_held: number; next_pick: string | null };
  /** Cards the server could not build (card name to error class); the rest of the page is valid. */
  errors?: Record<string, string>;
}

/** One plain line for the Home dynasty/IR strip, or null when the game has neither. */
export function simHomeDynastyLine(home: Pick<SimHomeResponse, "reserves" | "dynasty"> | null | undefined): string | null {
  if (!home) return null;
  const parts: string[] = [];
  if (home.dynasty) {
    parts.push(`${simSeasonText(home.dynasty)} (${home.dynasty.season_no} of ${home.dynasty.seasons})`);
    parts.push(`${home.dynasty.picks_held} pick${home.dynasty.picks_held === 1 ? "" : "s"}`);
  }
  if (home.reserves) {
    if (home.reserves.ir_slots > 0) parts.push(`IR ${home.reserves.ir_used}/${home.reserves.ir_slots}`);
    if (home.reserves.taxi_slots > 0) parts.push(`Taxi ${home.reserves.taxi_used}/${home.reserves.taxi_slots}`);
  }
  return parts.length ? parts.join(" · ") : null;
}

/** Section glyph names shared by web (inline SVG) and the app (Ionicons map). */
export type SimGlyphName =
  | "matchup"
  | "checklist"
  | "waiver"
  | "bye"
  | "injury"
  | "trade"
  | "standings"
  | "hot"
  | "cold"
  | "league"
  | "team"
  | "check"
  | "alert"
  | "trophy"
  | "clock"
  | "calendar"
  | "people"
  | "shuffle"
  | "helmet"
  | "shield"
  | "gavel"
  | "scoring"
  | "bench"
  | "lock"
  | "link"
  | "settings"
  | "draft";

export function simWinChanceLabel(prob: number | null | undefined): string {
  if (prob == null || Number.isNaN(prob)) return "-";
  const pct = Math.round(prob * 100);
  return `${Math.min(99, Math.max(1, pct))}%`;
}

export function simWinChanceTone(prob: number | null | undefined): SimGameTone {
  return prob == null ? "muted" : bandSimNoRedTone(probabilityBand(prob));
}

/** Green up / amber down trend text, e.g. "+6.1" with a matching arrow. A decline is never red. */
export function simTrendText(delta: number | null | undefined): { text: string; arrow: string; tone: SimGameTone } {
  if (delta == null || Math.abs(delta) < 0.05) return { text: "0.0", arrow: "", tone: "muted" };
  const up = delta > 0;
  return { text: `${up ? "+" : "-"}${Math.abs(delta).toFixed(1)}`, arrow: up ? "\u25B2" : "\u25BC", tone: up ? "success" : "warning" };
}

export function simChecklistTone(severity: SimChecklistSeverity): SimGameTone {
  if (severity === "ok") return "success";
  // Newer engines may add severities: show them as a plain to-do instead of an unstyled row.
  return severity === "danger" || severity === "warning" || severity === "accent" ? severity : "warning";
}

const CHECKLIST_TARGETS: readonly string[] = ["home", "team", "players", "trades", "league", "more"];

/** The tab a checklist row opens, or null for a target this build does not know (the row is then not a link). */
export function simChecklistTarget(item: Pick<SimChecklistItem, "target">): SimTabTarget | null {
  return CHECKLIST_TARGETS.includes(item.target) ? item.target : null;
}

export function simChecklistProgress(items: Pick<SimChecklistItem, "done">[] | undefined): { done: number; total: number } {
  const list = items ?? [];
  return { done: list.filter((i) => i.done).length, total: list.length };
}

export function simLevelTone(level: SimNeedLevel): SimGameTone {
  return level === "strength" ? "success" : level === "need" ? "warning" : "muted";
}

export function simLevelLabel(level: SimNeedLevel): string {
  return level === "strength" ? "Strength" : level === "need" ? "Need" : "Solid";
}

/** "Strong at RB, WR. Needs TE." (empty when nothing stands out). */
export function simStrengthNeedLine(strengths: string[] | undefined, needs: string[] | undefined): string {
  const parts: string[] = [];
  if (strengths?.length) parts.push(`Strong at ${strengths.join(", ")}.`);
  if (needs?.length) parts.push(`Needs ${needs.join(", ")}.`);
  return parts.join(" ");
}

/** Which side a matchup row favors by projection ("even" within a point). */
export function simRowEdge(row: Pick<SimHomeMatchupRow, "you" | "opp">): "you" | "opp" | "even" {
  const diff = (row.you?.projection ?? 0) - (row.opp?.projection ?? 0);
  return Math.abs(diff) < 1 ? "even" : diff > 0 ? "you" : "opp";
}

/** Projection gap to show between a pair of slot players, signed from your side. */
export function simRowGap(row: Pick<SimHomeMatchupRow, "you" | "opp">): number {
  return Math.round(((row.you?.projection ?? 0) - (row.opp?.projection ?? 0)) * 10) / 10;
}

/** The standings rows around you (and always the playoff line), trimmed to `size`. */
export function simStandingsWindow(rows: SimStandingRow[], size = 6): SimStandingRow[] {
  if (rows.length <= size) return rows;
  const at = Math.max(0, rows.findIndex((r) => r.is_you));
  let start = Math.max(0, at - Math.floor(size / 2));
  start = Math.min(start, rows.length - size);
  return rows.slice(start, start + size);
}

export function simMarginLine(standings: Pick<SimHomeStandings, "margin" | "in_playoffs" | "playoff_spots" | "games_left"> | undefined): string {
  if (!standings || standings.margin == null) return "";
  const m = standings.margin;
  const wins = (n: number) => `${Math.abs(n) === 1 ? "1 win" : `${Math.abs(n)} wins`}`;
  const left = standings.games_left === 1 ? "1 game left" : `${standings.games_left} games left`;
  if (m === 0) return `Right on the cut line with ${left}.`;
  return m > 0
    ? `${wins(m)} clear of the cut line, ${left}.`
    : `${wins(m)} behind the cut line, ${left}.`;
}

/** Record line for a team ref with a record, "5-2". */
export function simTeamRecordLine(record: Pick<SimTeamRecord, "wins" | "losses" | "ties"> | null | undefined): string {
  return record ? simFmtRecord(record) : "";
}

/** Bye-week cover line for a dashboard row. */
export function simByeCoverLine(alert: Pick<SimByeAlert, "week" | "covered" | "pos_label">): string {
  return alert.covered ? `${alert.pos_label} covered in Week ${alert.week}` : `${alert.pos_label} needs a fill-in for Week ${alert.week}`;
}

/**
 * Fallback display name for tight phone layouts: "Elijah Stone Jr." becomes
 * "E. Stone Jr." only when the full name is long; short names are kept whole.
 */
export function simShortName(name: string, maxLength = 17): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (name.length <= maxLength || words.length < 2) return name;
  const suffix = /^(jr\.?|sr\.?|ii|iii|iv|v)$/i.test(words[words.length - 1]) && words.length > 2 ? ` ${words[words.length - 1]}` : "";
  const last = suffix ? words[words.length - 2] : words[words.length - 1];
  return `${words[0][0]}. ${last}${suffix}`;
}

// ---------------------------------------------------------------------------
// Dynasty: picks, offseason, rookie draft, summary (game engine 1.2.0)

export { simDynastyPaths } from "./simPaths.ts";

export type SimRookieClassStrength = "weak" | "average" | "strong";

export interface SimRookieClass {
  generated: boolean;
  strength: SimRookieClassStrength;
  size?: number;
}

export type SimOffseasonStage = "review" | "rookie_draft" | "cutdown";

export interface SimPicksTeam {
  team_id: string;
  name: string;
  is_you: boolean;
  picks: SimPickAsset[];
}

/** GET /games/{id}/picks (reason "not_dynasty" on a redraft game). */
export interface SimPicksResponse extends SimGameEnvelope {
  enabled?: boolean;
  draft_year?: number;
  rounds?: number;
  years?: number;
  you?: SimPickAsset[];
  teams?: SimPicksTeam[];
}

export interface SimTopScorer {
  id: string;
  name: string;
  pos: string;
  pts: number;
}

export interface SimSeasonArchiveYou {
  rank: number;
  wins: number;
  losses: number;
  ties: number;
  pf: number;
  pa?: number;
  seed?: number | null;
  playoff_result: string;
  made_playoffs: boolean;
  avg_age: number | null;
  top_scorers: SimTopScorer[];
}

export interface SimSeasonChampion {
  team_id: string;
  name: string;
  is_you: boolean;
}

/** One finished season, as stored in the dynasty archive (offseason.last_season). */
export interface SimSeasonArchive {
  season_no: number;
  year: number;
  champion: SimSeasonChampion | null;
  you: SimSeasonArchiveYou;
  standings?: { rank: number; team_id: string; name: string; is_you: boolean; wins: number; losses: number; ties: number; pf: number; playoff_result: string }[];
}

export interface SimOffseasonRetiree {
  id: string;
  name: string;
  pos: string;
  age: number | null;
  is_yours: boolean;
}

/** A player of yours with last season's and this season's age and expected points. */
export interface SimOffseasonMover extends SimGamePlayer {
  age_before: number | null;
  age_after: number | null;
  mean_before: number;
  mean_after: number;
  delta: number;
}

export interface SimRookieOrderRow {
  n: number;
  round: number;
  pick: string;
  orig_team_id: string;
  orig_team_name: string;
  team_id: string | null;
  team_name: string | null;
  is_yours: boolean;
  traded: boolean;
  made: { id: string; name: string; pos: string } | null;
}

export interface SimOffseasonRoster {
  size: number;
  limit: number;
  cuts_needed: number;
  limit_blocks?: boolean;
  ir: SimGamePlayer[];
  taxi: SimGamePlayer[];
  reserves: SimReserves;
}

export type SimOffseasonNextAction = "start_rookie_draft" | "finish_draft" | "start_season";

export interface SimOffseason {
  stage: SimOffseasonStage;
  /** Calendar year of the coming season. */
  year: number;
  /** The season just finished (the next one is season_no + 1). */
  season_no: number;
  /** The season about to start, "S3 2028", and the one just finished. */
  season_label?: string;
  last_season_label?: string;
  seasons: number;
  next_year?: number;
  last_season: SimSeasonArchive | null;
  retired: SimOffseasonRetiree[];
  movers: SimOffseasonMover[];
  your_picks_this_draft: SimRookieOrderRow[];
  draft: {
    round_count: number;
    total: number;
    pick_index: number;
    order: SimRookieOrderRow[];
    on_clock: SimRookieOrderRow | null;
    your_turn: boolean;
    available: SimGamePlayer[];
    available_count: number;
    /** Trading in the rookie draft (a game made with draft trades, the same block as the first draft's); absent on an older save. */
    trade?: SimDraftTradeBlock;
  };
  roster: SimOffseasonRoster;
  can_trade: boolean;
  next: SimOffseasonNextAction | null;
  picks_held: number;
  /** The incoming rookie class is simulated; strength is flavor (weak / average / strong). */
  rookie_class?: SimRookieClass;
}

/** One pick as the engine logs it (the `made` list of the draft calls). */
export interface SimRookiePickMade {
  n: number;
  round: number;
  pick: string;
  orig: string;
  team: string;
  pid: string;
  auto?: boolean;
}

export interface SimOffseasonResponse extends SimGameEnvelope {
  game?: SimGame;
  offseason?: SimOffseason;
  made?: SimRookiePickMade[];
}

export interface SimDynastyYear {
  season_no: number;
  year: number;
  season_label?: string;
  rank: number;
  record: string;
  pf: number;
  playoff_result: string;
  champion: SimSeasonChampion | null;
  avg_age: number | null;
  top_scorers: SimTopScorer[];
}

export interface SimDynastySummary {
  mode: "dynasty";
  seasons_total: number;
  seasons_played: number;
  start_year: number;
  complete: boolean;
  titles: number;
  playoff_trips: number;
  avg_finish: number | null;
  wins: number;
  losses: number;
  best_season: { year: number; season_label?: string; rank: number; record: string } | null;
  by_year: SimDynastyYear[];
  rookie_drafts?: { year: number; season_label?: string; picks: unknown[] }[];
  picks_held: number;
  /** Long dynasties (dynasty_v 3): the whole league's story, a few KB however many seasons were played. */
  history?: SimDynastyHistory;
}

export interface SimDynastyHistory {
  champions: { season_no: number; year: number; season_label?: string; team_id: string; name: string; is_you: boolean }[];
  title_leaders: { team_id: string; name: string; titles: number; is_you: boolean }[];
  best_record: { year: number; season_label?: string; team_id: string; name: string; record: string } | null;
  most_points: { year: number; season_label?: string; team_id: string; name: string; pf: number } | null;
}

export interface SimDynastyResponse extends SimGameEnvelope {
  achievements?: SimAchievementsPayload;
  dynasty?: SimDynastySummary;
  game?: SimGame;
}

// --- picks

const PICK_ID = /^pick:(\d{4}):(\d+):(.+)$/;

export function simIsPickId(id: string | null | undefined): boolean {
  return typeof id === "string" && PICK_ID.test(id);
}

/** Type guard for a trade asset that is a pick (kind "pick", or a pick id). */
export function simIsPick(asset: Pick<SimTradeAsset, "id"> & { kind?: string }): asset is SimPickAsset {
  return asset.kind === "pick" || simIsPickId(asset.id);
}

export function simParsePickId(id: string): { season: number; round: number; origTeamId: string } | null {
  const m = PICK_ID.exec(id);
  return m ? { season: Number(m[1]), round: Number(m[2]), origTeamId: m[3] } : null;
}

const HINT_WORD: Record<SimPickSlotHint, string> = { early: "early", mid: "mid", late: "late" };

/** "2027 Round 1 (early)": the slot hint is only known for the next draft. */
export function simPickLabelText(pick: Pick<SimPickAsset, "id"> & Partial<Pick<SimPickAsset, "draft" | "season" | "round" | "slot_hint" | "season_label">>): string {
  // A pick of the draft being run is named by its number: "Pick 4.05".
  if (pick.draft) return `Pick ${pick.draft.text}`;
  const parsed = simParsePickId(pick.id);
  const season = pick.season ?? parsed?.season;
  const round = pick.round ?? parsed?.round;
  if (season == null || round == null) return "Draft pick";
  const hint = pick.slot_hint ? ` (${HINT_WORD[pick.slot_hint]})` : "";
  return `${pick.season_label || season} Round ${round}${hint}`;
}

/**
 * "2027 Round 1 · Early": the short pick label that never clips at phone width (year, round, and early / mid / late only when
 * the engine knows the slot, which is the next draft). Without a slot hint it is just "2027 Round 1": no position is invented.
 */
export function simPickShortLabel(pick: Pick<SimPickAsset, "id"> & Partial<Pick<SimPickAsset, "draft" | "season" | "round" | "slot_hint">>): string {
  // A pick of the draft being run is named by its number: "Pick 4.05".
  if (pick.draft) return `Pick ${pick.draft.text}`;
  const parsed = simParsePickId(pick.id);
  const season = pick.season ?? parsed?.season;
  const round = pick.round ?? parsed?.round;
  if (season == null || round == null) return "Draft pick";
  const hint = pick.slot_hint ? ` · ${HINT_WORD[pick.slot_hint][0].toUpperCase()}${HINT_WORD[pick.slot_hint].slice(1)}` : "";
  return `${season} Round ${round}${hint}`;
}

/** "2029 R3 (early)": the compact form for a trade-side chip, where the full label gets cut off at phone width. */
export function simPickChipText(pick: Pick<SimPickAsset, "id"> & Partial<Pick<SimPickAsset, "draft" | "season" | "round" | "slot_hint" | "season_label">>): string {
  // A pick of the draft being run is named by its number: "Pick 4.05".
  if (pick.draft) return `Pick ${pick.draft.text}`;
  const parsed = simParsePickId(pick.id);
  const season = pick.season ?? parsed?.season;
  const round = pick.round ?? parsed?.round;
  if (season == null || round == null) return "Draft pick";
  const hint = pick.slot_hint ? ` (${HINT_WORD[pick.slot_hint]})` : "";
  return `${pick.season_label || season} R${round}${hint}`;
}

/**
 * The ONE readable label for a pick's slot: "2027 · 4.08" (season, round, pick in the round) or "R4 P8" when the season is
 * implied (inside that season's own draft). Never a raw "pick:2027:4:8" id: anything that shows a pick goes through here
 * (`simPickLabelText` / `simPickChipText` for an asset without a slot, this for a made or on-the-clock pick).
 */
export function simPickSlotText(slot: { season?: number | null; round: number; slot: number }): string {
  return slot.season != null ? `${slot.season} · ${slot.round}.${String(slot.slot).padStart(2, "0")}` : `R${slot.round} P${slot.slot}`;
}

/** Plain explanation of the early / mid / late hint ("Projected near the top of the round"). */
export function simPickSlotHint(pick: Pick<SimPickAsset, "slot_hint" | "season">, draftYear?: number | null): string {
  if (pick.slot_hint === "early") return "Projected near the top of the round.";
  if (pick.slot_hint === "late") return "Projected near the bottom of the round.";
  if (pick.slot_hint === "mid") return "Projected in the middle of the round.";
  if (draftYear != null && pick.season > draftYear) return "Slot is set after that season.";
  return "Slot not set yet.";
}

/** "via Rivals" when a pick came from another team, else null. */
export function simPickViaLine(pick: Pick<SimPickAsset, "orig_team_id" | "orig_team_name" | "own" | "owner">): string | null {
  if (pick.own === true) return null;
  if (pick.own === false) return `via ${pick.orig_team_name}`;
  const holder = pick.owner?.team_id;
  return holder && holder !== pick.orig_team_id ? `via ${pick.orig_team_name}` : null;
}

export interface SimPickYearGroup {
  season: number;
  /** "S3 2028" when the server named it, else the bare year. */
  label: string;
  rounds: { round: number; picks: SimPickAsset[] }[];
  count: number;
}

/** Picks grouped by year, then round (oldest year first, round 1 first). */
export function simPickGroups(picks: SimPickAsset[] | null | undefined): SimPickYearGroup[] {
  const byYear = new Map<number, Map<number, SimPickAsset[]>>();
  const labels = new Map<number, string>();
  for (const pick of picks ?? []) {
    if (pick.season_label) labels.set(pick.season, pick.season_label);
    const rounds = byYear.get(pick.season) ?? new Map<number, SimPickAsset[]>();
    rounds.set(pick.round, [...(rounds.get(pick.round) ?? []), pick]);
    byYear.set(pick.season, rounds);
  }
  return [...byYear.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([season, rounds]) => {
      const list = [...rounds.entries()].sort((a, b) => a[0] - b[0]).map(([round, ps]) => ({ round, picks: ps }));
      return { season, label: labels.get(season) ?? String(season), rounds: list, count: list.reduce((n, r) => n + r.picks.length, 0) };
    });
}

/** The picks a team holds, from GET /picks. */
export function simPicksOf(res: Pick<SimPicksResponse, "teams" | "you"> | null | undefined, teamId: string | null | undefined): SimPickAsset[] {
  if (!res) return [];
  if (!teamId) return res.you ?? [];
  return res.teams?.find((t) => t.team_id === teamId)?.picks ?? res.you?.filter((p) => p.owner?.team_id === teamId) ?? [];
}

/** One line for the collapsed "Your picks" summary: "6 picks: 2027 (2), 2028 (2), 2029 (2)". */
export function simPicksSummaryLine(picks: SimPickAsset[] | null | undefined): string {
  const groups = simPickGroups(picks);
  const total = groups.reduce((n, g) => n + g.count, 0);
  if (total === 0) return "No picks";
  return `${total} pick${total === 1 ? "" : "s"}: ${groups.map((g) => `${g.label} (${g.count})`).join(", ")}`;
}

/** Display fields for any trade asset (player or pick) in a chip or list. */
export function simAssetTitle(asset: SimTradeAsset): string {
  return simIsPick(asset) ? simPickLabelText(asset) : asset.name;
}

// --- IR and taxi

export interface SimMoveCheck {
  ok: boolean;
  /** The backend reason code this would be refused with (when not ok). */
  reason?: "ir_full" | "ir_ineligible" | "taxi_full" | "taxi_ineligible" | "roster_full" | "reserves_unavailable";
}

export interface SimMoveContext {
  reserves: SimReserves | null | undefined;
  rosterSize?: number | null;
  rosterLimit?: number | null;
}

/** True when the game has an IR or taxi squad (older saves and redraft games without slots do not). */
export function simReservesOn(settings: Partial<SimGameSettings> | null | undefined, reserves?: SimReserves | null): boolean {
  if (reserves) return Boolean(reserves.enabled) && (reserves.ir_slots > 0 || reserves.taxi_slots > 0);
  return Boolean(settings?.reserve_v) && ((settings?.ir_slots ?? 0) > 0 || (settings?.taxi_slots ?? 0) > 0);
}

function squadOf(player: Pick<SimGamePlayer, "squad">): SimSquad {
  return player.squad ?? "roster";
}

/** Mirrors the engine's check order for a move to IR (modules/sim/game_actions.py check_move). */
export function simCanMoveToIr(player: Pick<SimGamePlayer, "squad" | "status" | "out_weeks">, ctx: SimMoveContext): SimMoveCheck {
  const r = ctx.reserves;
  if (!r || !r.enabled) return { ok: false, reason: "reserves_unavailable" };
  if (squadOf(player) === "ir") return { ok: false };
  if (r.ir_slots <= 0 || r.ir_used >= r.ir_slots) return { ok: false, reason: "ir_full" };
  if (squadOf(player) !== "roster") return { ok: false, reason: "ir_ineligible" };
  if (!(player.out_weeks > 0 || player.status === "out")) return { ok: false, reason: "ir_ineligible" };
  return { ok: true };
}

export function simCanMoveToTaxi(player: Pick<SimGamePlayer, "squad" | "pos" | "taxi_eligible">, ctx: SimMoveContext): SimMoveCheck {
  const r = ctx.reserves;
  if (!r || !r.enabled) return { ok: false, reason: "reserves_unavailable" };
  if (squadOf(player) === "taxi") return { ok: false };
  if (r.taxi_slots <= 0 || r.taxi_used >= r.taxi_slots) return { ok: false, reason: "taxi_full" };
  if (squadOf(player) !== "roster") return { ok: false, reason: "taxi_ineligible" };
  if (!player.taxi_eligible || !simTradable(player.pos)) return { ok: false, reason: "taxi_ineligible" };
  return { ok: true };
}

/**
 * Activate (from IR) or promote (from taxi) is always allowed, hurt or not. A full roster is not a refusal: the move asks which
 * player to cut or move to make room (`simMoveNeedsRoom`) and the server does both in one call.
 */
export function simCanMoveToRoster(player: Pick<SimGamePlayer, "squad">, ctx: SimMoveContext): SimMoveCheck {
  if (!ctx.reserves || !ctx.reserves.enabled) return { ok: false, reason: "reserves_unavailable" };
  if (squadOf(player) === "roster") return { ok: false };
  return { ok: true };
}

/** True when moving onto the active roster would overfill it, so the player must choose someone to cut or move first. */
export function simMoveNeedsRoom(ctx: Pick<SimMoveContext, "rosterSize" | "rosterLimit">): boolean {
  return ctx.rosterSize != null && ctx.rosterLimit != null && ctx.rosterSize >= ctx.rosterLimit;
}

/**
 * How many open roster spots accepting an AI offer needs that you do not have (0 = fine). The same rule as the server
 * (game_actions.check_roster_room, soft limit saves only): the trade is refused when it ends past the limit AND adds to the
 * active roster. IR and taxi players and picks never count. `rosterSize` is the active roster before the trade.
 */
export function simOfferRoomSpots(
  item: { you_give: readonly (Pick<SimTradeAsset, "id"> & { kind?: string; squad?: string | null })[]; you_get: readonly (Pick<SimTradeAsset, "id"> & { kind?: string })[] },
  rosterSize: number | null | undefined,
  rosterLimit: number | null | undefined,
  soft: boolean,
): number {
  if (!soft || rosterSize == null || rosterLimit == null) return 0;
  const giving = item.you_give.filter((a) => !simIsPick(a) && (a.squad ?? "roster") === "roster").length;
  const getting = item.you_get.filter((a) => !simIsPick(a)).length;
  const after = rosterSize - giving + getting;
  return after > rosterLimit && after > rosterSize ? after - rosterLimit : 0;
}

export type SimMakeRoomTo = "cut" | "ir" | "taxi";

/** What can be done with one active player to open the spot: always a cut, plus IR / taxi when he is eligible and there is a slot. */
export function simMakeRoomOptions(player: SimGamePlayer, ctx: SimMoveContext): SimMakeRoomTo[] {
  const out: SimMakeRoomTo[] = ["cut"];
  if (simCanMoveToIr(player, ctx).ok) out.push("ir");
  if (simCanMoveToTaxi(player, ctx).ok) out.push("taxi");
  return out;
}

export interface SimSwapTarget {
  index: number;
  label: string;
  /** Who starts there now (null = an empty slot). */
  current: SimGamePlayer | null;
}

/**
 * Where a bench player can start: every lineup slot his position fits, with who holds it now. The bench's swap control
 * (the same two arrows the lineup rows use) lists these; picking one is `simAssignSlot`. A slot already holding him is skipped.
 */
export function simBenchSwapTargets(player: Pick<SimGamePlayer, "id" | "pos">, slots: SimLineupSlot[], labels: string[]): SimSwapTarget[] {
  const out: SimSwapTarget[] = [];
  slots.forEach((s, index) => {
    if (s.player?.id === player.id || !simSlotAccepts(s.slot, player.pos)) return;
    out.push({ index, label: labels[index] ?? s.slot, current: s.player ?? null });
  });
  return out;
}

/**
 * Whether a bench row offers the IR / taxi move at all. It used to show on every bench row as a "+" nobody could explain;
 * now only a player who could actually go to IR (out) or the taxi squad has it.
 */
export function simBenchOffersReserveMove(
  player: Pick<SimGamePlayer, "squad" | "status" | "out_weeks" | "pos" | "taxi_eligible">,
  ctx: SimMoveContext,
): boolean {
  return simCanMoveToIr(player, ctx).ok || simCanMoveToTaxi(player, ctx).ok;
}

export type SimReserveMoveTo = "roster" | "ir" | "taxi";

export interface SimReserveAction {
  to: SimReserveMoveTo;
  label: string;
  check: SimMoveCheck;
}

/** The menu for one player: only moves that make sense from where he sits, each with its legality. */
export function simReserveActions(player: SimGamePlayer, ctx: SimMoveContext): SimReserveAction[] {
  const squad = squadOf(player);
  if (squad === "ir") return [{ to: "roster", label: "Activate", check: simCanMoveToRoster(player, ctx) }];
  if (squad === "taxi") return [{ to: "roster", label: "Promote", check: simCanMoveToRoster(player, ctx) }];
  return [
    { to: "ir", label: "Move to IR", check: simCanMoveToIr(player, ctx) },
    { to: "taxi", label: "Move to taxi", check: simCanMoveToTaxi(player, ctx) },
  ];
}

const RESERVE_SHORT_REASON: Record<string, string> = {
  ir_full: "IR full",
  ir_ineligible: "Not injured",
  taxi_full: "Taxi full",
  taxi_ineligible: "Not eligible",
  roster_full: "Roster full",
  reserves_unavailable: "Not available",
};

/** Button label for a move: a disabled move carries its reason ("Move to taxi · Taxi full") instead of a floating sentence. */
export function simReserveButtonLabel(action: SimReserveAction): string {
  if (action.check.ok || !action.check.reason) return action.label;
  return `${action.label} \u00b7 ${RESERVE_SHORT_REASON[action.check.reason] ?? "Not available"}`;
}

/**
 * The likely action when a move to the taxi squad is refused only because it is full: swap him with a
 * taxi player (promote that one, then move him). Empty unless the refusal is exactly taxi_full.
 */
export function simTaxiSwapCandidates(
  player: Pick<SimGamePlayer, "pos" | "taxi_eligible" | "squad">,
  action: SimReserveAction,
  taxi: readonly SimGamePlayer[],
): SimGamePlayer[] {
  if (action.to !== "taxi" || action.check.reason !== "taxi_full") return [];
  if (squadOf(player) !== "roster" || !player.taxi_eligible || !simTradable(player.pos)) return [];
  return [...taxi];
}

/** Why a move is not allowed, in plain words (the backend `message` wins when there is one). */
export function simReserveReasonText(reason: string | null | undefined, message?: string | null): string {
  if (message) return message;
  return simGameReasonMessage(reason ?? "");
}

/** "IR 1 of 2" / "Taxi 3 of 4". */
export function simReserveUsedLine(kind: "ir" | "taxi", reserves: SimReserves | null | undefined): string {
  if (!reserves) return "";
  const used = kind === "ir" ? reserves.ir_used : reserves.taxi_used;
  const slots = kind === "ir" ? reserves.ir_slots : reserves.taxi_slots;
  return `${kind === "ir" ? "IR" : "Taxi"} ${used} of ${slots}`;
}

export interface SimPlayerChipSpec {
  key: "ir" | "taxi" | "rookie";
  label: string;
  tone: SimGameTone;
}

/**
 * Squad chips for a roster row: IR, TAXI, ROOKIE. The injury ("Out 2w") is NOT here: SimPlayerLine already shows it
 * as its one status chip (simDraftRowChips), and a second "OUT 2 WKS" chip next to it read as a duplicate tag
 * (coridian_, 2026-11-14: "why are there two tags saying that he's out"). One owner, one chip.
 */
export function simPlayerChips(player: Pick<SimGamePlayer, "squad" | "rookie" | "status" | "out_weeks">): SimPlayerChipSpec[] {
  const chips: SimPlayerChipSpec[] = [];
  const squad = squadOf(player);
  if (squad === "ir") chips.push({ key: "ir", label: "IR", tone: "danger" });
  if (squad === "taxi") chips.push({ key: "taxi", label: "TAXI", tone: "accent" });
  if (player.rookie) chips.push({ key: "rookie", label: "ROOKIE", tone: "success" });
  return chips;
}

// --- offseason

const OFFSEASON_STAGES: SimOffseasonStage[] = ["review", "rookie_draft", "cutdown"];

export function simOffseasonStageLabel(stage: SimOffseasonStage | null | undefined): string {
  switch (stage) {
    case "review":
      return "Review";
    case "rookie_draft":
      return "Rookie draft";
    case "cutdown":
      return "Roster check";
    default:
      return "Offseason";
  }
}

/** The three offseason steps with which is done, current or still ahead. */
export function simOffseasonSteps(stage: SimOffseasonStage | null | undefined): { key: SimOffseasonStage; label: string; state: "done" | "current" | "todo" }[] {
  const at = stage ? OFFSEASON_STAGES.indexOf(stage) : 0;
  return OFFSEASON_STAGES.map((key, i) => ({ key, label: simOffseasonStageLabel(key), state: i < at ? "done" : i === at ? "current" : "todo" }));
}

export interface SimOffseasonCta {
  /** Which call the button makes; null when nothing is left to press (the draft is the work). */
  action: SimOffseasonNextAction | null;
  label: string;
  /** Plain reason the button is disabled. */
  blocked: string | null;
  /** A non-blocking heads-up shown next to the button (over the limit in a soft-limit save). */
  note?: string | null;
}

/** The one big button for the current stage. */
export function simOffseasonCta(off: Pick<SimOffseason, "stage" | "season_no" | "roster"> & Partial<Pick<SimOffseason, "season_label" | "year">> | null | undefined): SimOffseasonCta {
  if (!off) return { action: null, label: "", blocked: null };
  if (off.stage === "review") return { action: "start_rookie_draft", label: "Start rookie draft", blocked: null };
  if (off.stage === "rookie_draft") return { action: "finish_draft", label: "Auto-draft the rest", blocked: null };
  const cuts = off.roster?.cuts_needed ?? 0;
  if (cuts > 0 && !simLimitBlocks(off.roster)) {
    // Madden / 2K rule: no deadline to get under the limit, you just cannot add anyone until you are.
    return { action: "start_season", label: `Start season ${off.season_no + 1}`, blocked: null, note: simOverLimitNote(cuts) };
  }
  return {
    action: "start_season",
    label: cuts > 0 ? "Finish cut-down" : `Start ${off.season_label || simSeasonLabel(off.season_no + 1, off.year)}`,
    blocked: cuts > 0 ? `Cut ${cuts} player${cuts === 1 ? "" : "s"} to get to the roster limit first.` : null,
    note: null,
  };
}

/** "Offseason after 2026" heading for the screen. */
export function simOffseasonHeading(off: Pick<SimOffseason, "last_season" | "season_no" | "seasons"> & Partial<Pick<SimOffseason, "last_season_label">> | null | undefined): string {
  if (!off) return "Offseason";
  const label = off.last_season_label || simSeasonLabel(off.season_no, off.last_season?.year);
  return `Offseason after ${label}`;
}

/** "Season 2 of 5 is next" style line. */
export function simOffseasonProgressLine(off: Pick<SimOffseason, "season_no" | "seasons" | "year"> & Partial<Pick<SimOffseason, "season_label">> | null | undefined): string {
  if (!off) return "";
  const next = off.season_no + 1;
  return `${off.season_label || simSeasonLabel(next, off.year)} is next (${next} of ${off.seasons}).`;
}

/** The draft clock as a banner line. */
export function simRookieClockLine(draft: Pick<SimOffseason["draft"], "on_clock" | "your_turn" | "total" | "pick_index">): string {
  if (!draft.on_clock) return draft.pick_index >= draft.total && draft.total > 0 ? "Rookie draft complete." : "Rookie draft not started.";
  const c = draft.on_clock;
  if (draft.your_turn) return `You are on the clock: round ${c.round}, pick ${c.n} of ${draft.total}.`;
  return `${c.team_name ?? "An AI team"} is on the clock: round ${c.round}, pick ${c.n} of ${draft.total}.`;
}

/** "Round 1, pick 4" for one of your picks in the order. */
export function simRookiePickLine(row: Pick<SimRookieOrderRow, "round" | "n" | "traded" | "orig_team_name" | "made">): string {
  const base = `Round ${row.round}, pick ${row.n}`;
  const via = row.traded ? ` (via ${row.orig_team_name})` : "";
  return row.made ? `${base}${via}: ${row.made.name}` : `${base}${via}`;
}

export function simAgeDeltaTone(delta: number): SimGameTone {
  if (delta >= 0.5) return "success";
  if (delta <= -0.5) return "warning";
  return "muted";
}

/** Aging arrow and signed points change for a mover row. */
export function simMoverText(row: Pick<SimOffseasonMover, "delta" | "age_before" | "age_after" | "mean_before" | "mean_after">): {
  arrow: string;
  delta: string;
  age: string;
  tone: SimGameTone;
} {
  const tone = simAgeDeltaTone(row.delta);
  const arrow = tone === "success" ? "▲" : tone === "warning" ? "▼" : "–";
  const sign = row.delta > 0 ? "+" : row.delta < 0 ? "-" : "";
  const age = row.age_before != null && row.age_after != null ? `${row.age_before} to ${row.age_after}` : "";
  return { arrow, delta: `${sign}${Math.abs(row.delta).toFixed(1)}`, age, tone };
}

/** Your retirees first, then the oldest (the sim carries no rating to order them by). */
export function simRetireesSorted(rows: SimOffseasonRetiree[] | null | undefined): SimOffseasonRetiree[] {
  return [...(rows ?? [])].sort((a, b) => Number(b.is_yours) - Number(a.is_yours) || (b.age ?? 0) - (a.age ?? 0) || a.name.localeCompare(b.name));
}

// --- dynasty summary

export function simOrdinal(n: number): string {
  return `${n}${simOrdinalSuffix(n)}`;
}

/** "5 of 5 seasons" style progress for a dynasty game. */
export function simDynastyProgressLine(d: Pick<SimDynastyBlock, "season_no" | "seasons" | "year"> & { season_label?: string } | null | undefined): string {
  if (!d) return "";
  return `${d.season_label || simSeasonLabel(d.season_no, d.year)} (${d.season_no} of ${d.seasons})`;
}

export interface SimDynastyYearView {
  year: number;
  /** "S3 2028": what the row is headed with. */
  label: string;
  seasonNo: number;
  record: string;
  finish: string;
  result: string;
  resultTone: SimGameTone;
  champion: string;
  youWon: boolean;
  scorers: string;
}

/** One per-year row, ready to render (every field a string). */
export function simDynastyYearView(y: SimDynastyYear): SimDynastyYearView {
  const youWon = Boolean(y.champion?.is_you);
  return {
    year: y.year,
    label: simSeasonText(y),
    seasonNo: y.season_no,
    record: y.record,
    finish: simOrdinal(y.rank),
    result: simPlayoffResultLabel(y.playoff_result),
    resultTone: simPlayoffOutcomeTone(y.playoff_result),
    champion: y.champion ? `${y.champion.name}${youWon ? " (you)" : ""}` : "No champion",
    youWon,
    scorers: (y.top_scorers ?? []).map((s) => `${s.name} ${s.pts.toFixed(1)}`).join(", "),
  };
}

export interface SimDynastySummaryView {
  titles: number;
  titlesLine: string;
  avgFinish: string;
  bestSeason: string;
  trips: string;
  record: string;
  years: SimDynastyYearView[];
  seasonsLine: string;
  history: SimDynastyHistoryView;
}

export interface SimDynastyHistoryView {
  /** Newest first: "S6 2031: Rivals" / "S5 2030: My Team (you)". */
  champions: { key: string; label: string; you: boolean }[];
  /** "Rivals 4 titles" ... */
  leaders: string[];
  /** Single-season records, as display lines. */
  records: string[];
  summary: string;
}

/** The league-history block of a long dynasty, shaped for display; empty for saves that carry none. */
export function simDynastyHistoryView(h: SimDynastyHistory | null | undefined): SimDynastyHistoryView {
  const champions = [...(h?.champions ?? [])]
    .sort((a, b) => b.season_no - a.season_no)
    .map((c) => ({ key: `${c.season_no}`, label: `${simSeasonText(c)}: ${c.name}${c.is_you ? " (you)" : ""}`, you: Boolean(c.is_you) }));
  const leaders = (h?.title_leaders ?? []).map((t) => `${t.name}${t.is_you ? " (you)" : ""} ${t.titles} title${t.titles === 1 ? "" : "s"}`);
  const records: string[] = [];
  if (h?.best_record) records.push(`Best record: ${h.best_record.name} ${h.best_record.record} (${h.best_record.season_label || h.best_record.year})`);
  if (h?.most_points) records.push(`Most points: ${h.most_points.name} ${Math.round(h.most_points.pf)} (${h.most_points.season_label || h.most_points.year})`);
  return { champions, leaders, records, summary: champions.length ? `${champions.length} champion${champions.length === 1 ? "" : "s"}` : "No champions yet" };
}

/** The dynasty result card, shaped: nothing crashes on a missing summary or empty year list. */
export function simDynastySummaryView(d: SimDynastySummary | null | undefined): SimDynastySummaryView {
  const years = (d?.by_year ?? []).map(simDynastyYearView);
  const titles = d?.titles ?? 0;
  return {
    titles,
    titlesLine: titles === 0 ? "No titles yet" : `${titles} title${titles === 1 ? "" : "s"}`,
    avgFinish: d?.avg_finish != null ? d.avg_finish.toFixed(1) : "-",
    bestSeason: d?.best_season ? `${d.best_season.season_label || d.best_season.year}: ${simOrdinal(d.best_season.rank)} at ${d.best_season.record}` : "-",
    trips: d ? `${d.playoff_trips} of ${d.seasons_played}` : "-",
    record: d ? `${d.wins}-${d.losses}` : "-",
    years,
    seasonsLine: d ? `${d.seasons_played} of ${d.seasons_total} seasons played` : "",
    history: simDynastyHistoryView(d?.history),
  };
}

/** A finished season's archive as a per-year row (the offseason strip uses the same shape as the summary). */
export function simArchiveToYear(a: SimSeasonArchive): SimDynastyYear {
  const you = a.you;
  return {
    season_no: a.season_no,
    year: a.year,
    season_label: simSeasonLabel(a.season_no, a.year),
    rank: you.rank,
    record: `${you.wins}-${you.losses}${you.ties ? `-${you.ties}` : ""}`,
    pf: you.pf,
    playoff_result: you.playoff_result,
    champion: a.champion,
    avg_age: you.avg_age,
    top_scorers: you.top_scorers ?? [],
  };
}

/** True when the result payload is a dynasty one (grade and review are null there). */
export function simIsDynastyResult(result: SimGameResult | null | undefined): boolean {
  return result?.mode === "dynasty" || Boolean(result?.dynasty);
}

/** The "Auto-manage my lineup" switch row: what it does now (a lineup set by hand this week is kept). */
export function simAutoManageNote(on: boolean, editedThisWeek: boolean): string {
  if (!on) return "Off. You set the lineup yourself each week.";
  return editedThisWeek
    ? "On. This week's lineup is yours; auto-manage resumes next week."
    : "On. Each week the best healthy lineup is set for you unless you edit it first.";
}
