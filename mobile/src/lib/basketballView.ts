/**
 * Basketball "My week": every word and number the week screen and the pick sheet show, as pure functions of the
 * API payload (lib/basketball.ts). Byte-identical twin of mobile/src/lib/basketballView.ts, so web and app cannot drift.
 * Nothing here assumes a team count, a squad size or a number of games per week: all of it comes from the response.
 * v1 is a personal weekly score: no projections, no opponents' scores.
 */
import { injuryChipView, type InjuryChipView } from "./injuryChip.ts";
import type { BasketballGame, BasketballPick, BasketballPickResult, BasketballPeriod, BasketballWeek, BasketballResponse } from "./basketball.ts";

/** Basketball's own accent (orange). The rest of the app keeps its cyan; money stays green, injuries stay red or yellow. */
export const BB_ACCENT = { accent: "#ff8a50", strong: "#f26a1b", ink: "#1a0f00", soft: "rgba(255, 138, 80, 0.14)", rim: "rgba(255, 138, 80, 0.45)" } as const;

export const BB_PATH = "/basketball";

export const BB_COPY = {
  title: "My week",
  entry: "My week (basketball)",
  entryHint: "Your basketball picks for this week",
  infoTitle: "How My week works",
  infoLines: [
    "We choose one game for each player. Only that game counts toward your week.",
    "Change a pick any time before that game tips off. After tip-off it is locked.",
    "If a player is ruled out before tip-off, we move the pick to another game that has not started.",
  ],
  introBeginner: "We chose one game for each player. Change any pick before it locks.",
  introAdvanced: "One game per player counts. Picks lock at tip-off.",
  change: "Change",
  choose: "Choose a game",
  keepOurPick: "Keep our pick",
  useMyChoice: "Use my choice",
  pickOneGame: "Pick one game. Only it counts.",
  ourPick: "Our pick",
  yourPick: "Your pick",
  auto: "Auto",
  manual: "Manual",
  homeGame: "Home game",
  awayGame: "Away game",
  noGame: "No game this week",
  locked: "Locked",
  voided: "Pick moved",
  loadFailed: "We could not load your week.",
  actionFailed: "That change did not go through. Try again.",
  emptyTitle: "No players on your squad yet",
  emptyBody: "Add players to your squad and their picks show up here.",
  noSeasonTitle: "No week to pick yet",
  noSeasonBody: "Your picks show up as soon as the next week is set.",
  skipTitle: "No games this week",
  skipBody: "There is nothing to pick. Your picks return with the next week.",
  unavailableTitle: "Basketball is not available yet",
  unavailableBody: "This feature is not turned on for your account.",
  signIn: "Sign in to see your week",
  tipUnknown: "time to be set",
} as const;

export type BasketballLevel = "new_to_fantasy" | "beginner" | "advanced" | null | undefined;

/** Beginner copy and the one-button card for everyone but an explicit "advanced" (never answered counts as beginner). */
export function bbIsAdvanced(level: BasketballLevel): boolean {
  return level === "advanced";
}

export function bbIntro(level: BasketballLevel): string {
  return bbIsAdvanced(level) ? BB_COPY.introAdvanced : BB_COPY.introBeginner;
}

function parts(iso: string | null | undefined, tz?: string): { day: string; dayLong: string; time: string } | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const base: Intl.DateTimeFormatOptions = tz ? { timeZone: tz } : {};
  const day = d.toLocaleDateString("en-US", { ...base, weekday: "short" });
  const dayLong = d.toLocaleDateString("en-US", { ...base, weekday: "long" });
  const time = d.toLocaleTimeString("en-US", { ...base, hour: "numeric", minute: "2-digit" }).replace(/\s?([AP])M$/i, (_m, c: string) => ` ${c.toLowerCase()}m`);
  return { day, dayLong, time };
}

/** The label for a team. The API sends team ids; they are shown as sent until it sends abbreviations. */
export function bbTeamLabel(teamId: string): string {
  return teamId;
}

/** "Wed at DEN, 9:00 pm" or "Thu vs CHI, 7:30 pm". */
export function bbGameLine(game: BasketballGame, tz?: string): string {
  const p = parts(game.tip_utc, tz);
  const who = `${game.is_home ? "vs" : "at"} ${bbTeamLabel(game.opponent_team_id)}`;
  return p ? `${p.day} ${who}, ${p.time}` : `${game.is_home ? "Vs" : "At"} ${bbTeamLabel(game.opponent_team_id)}, ${BB_COPY.tipUnknown}`;
}

/** "at DEN, 9:00 pm" for a row whose weekday sits in its own column. */
export function bbGameRest(game: BasketballGame, tz?: string): string {
  const p = parts(game.tip_utc, tz);
  const who = `${game.is_home ? "vs" : "at"} ${bbTeamLabel(game.opponent_team_id)}`;
  return p ? `${who}, ${p.time}` : `${who}, ${BB_COPY.tipUnknown}`;
}

export function bbDayShort(game: BasketballGame, tz?: string): string {
  return parts(game.tip_utc, tz)?.day ?? "TBD";
}

/** "Locks in 1d 4h", "Locks in 22h", "Locks in 40m". */
export function bbLocksIn(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return "";
  const s = Math.max(0, Math.floor(seconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  if (days > 0) return hours > 0 ? `Locks in ${days}d ${hours}h` : `Locks in ${days}d`;
  if (hours > 0) return `Locks in ${hours}h`;
  if (mins > 0) return `Locks in ${mins}m`;
  return "Locks in under a minute";
}

/** "Locks Wed at 9:00 pm." for the sheet footer. */
export function bbLockNote(game: BasketballGame | null, tz?: string): string {
  const p = parts(game?.tip_utc, tz);
  return p ? `Locks ${p.day} at ${p.time}.` : "";
}

/** "Jan 5 to Jan 11" from the period bounds (the end bound is exclusive, so the last day is one millisecond earlier). */
export function bbDateRange(period: Pick<BasketballPeriod, "start_utc" | "end_utc">, tz?: string): string {
  const fmt = (d: Date) => d.toLocaleDateString("en-US", { ...(tz ? { timeZone: tz } : {}), month: "short", day: "numeric" });
  const a = new Date(period.start_utc);
  const b = new Date(new Date(period.end_utc).getTime() - 1);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return "";
  return `${fmt(a)} to ${fmt(b)}`;
}

export function bbWeekLabel(period: BasketballPeriod | undefined, tz?: string): string {
  if (!period) return "";
  const range = bbDateRange(period, tz);
  return range ? `${period.label} · ${range}` : period.label;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "6 players, 6 picks": both numbers come from the response. */
export function bbHeadline(picks: readonly BasketballPick[]): string {
  const chosen = picks.filter((p) => p.game && p.state !== "no_pick" && p.state !== "no_game").length;
  return `${plural(picks.length, "player", "players")}, ${plural(chosen, "pick", "picks")}`;
}

/** The week's screen state: what to draw instead of the list, or "list". */
export type BbScreen = "unavailable" | "no_season" | "skip" | "empty" | "list";

export function bbScreen(body: BasketballResponse<BasketballWeek> | null | undefined): BbScreen {
  if (!body || body.ok !== true) return "unavailable";
  if (body.reason === "no_season") return "no_season";
  if (body.period?.kind === "skip") return "skip";
  return body.picks.length === 0 ? "empty" : "list";
}

export function bbInjuryChip(pick: Pick<BasketballPick, "availability">): InjuryChipView | null {
  if (pick.availability === "questionable") return injuryChipView({ status: "Questionable" });
  if (pick.availability === "out") return injuryChipView({ status: "Out" });
  return null;
}

export interface BbCardView {
  playerId: string;
  name: string;
  meta: string;
  chip: InjuryChipView | null;
  /** The pick's game ("Wed at DEN, 9:00 pm"), or what to show when there is none. */
  headline: string;
  reason: string;
  countdown: string;
  /** Advanced only: "Auto" or "Manual", from the pick's source. */
  sourceTag: string;
  /** Settled points ("+38.4"), shown in money green. */
  points: string;
  action: string;
  canAct: boolean;
}

function pointsLabel(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "";
  const r = Math.round(n * 10) / 10;
  return `${r >= 0 ? "+" : ""}${r}`;
}

export function bbCardView(pick: BasketballPick, level: BasketballLevel, tz?: string): BbCardView {
  const advanced = bbIsAdvanced(level);
  const hasGame = pick.game != null && pick.state !== "no_pick" && pick.state !== "no_game";
  const final = pick.state === "locked" || pick.state === "settled";
  let headline: string = BB_COPY.noGame;
  if (hasGame && pick.game) headline = bbGameLine(pick.game, tz);
  else if (pick.state === "no_pick") headline = BB_COPY.choose;
  let reason = "";
  if (pick.state === "voided") reason = pick.void_reason;
  else if (hasGame && !final) reason = pick.reason_text;
  const sourceTag = advanced && hasGame && pick.source ? (pick.source === "user" ? BB_COPY.manual : BB_COPY.auto) : "";
  return {
    playerId: pick.player_id,
    name: pick.name,
    meta: `${pick.pos} · ${bbTeamLabel(pick.team_id)}`,
    chip: bbInjuryChip(pick),
    headline,
    reason,
    countdown: pick.state === "open" ? bbLocksIn(pick.locks_in_seconds) : pick.state === "locked" ? BB_COPY.locked : "",
    sourceTag,
    points: pick.state === "settled" ? pointsLabel(pick.points) : "",
    action: pick.state === "no_pick" ? BB_COPY.choose : BB_COPY.change,
    canAct: pick.can_change,
  };
}

export interface BbOptionRow {
  gameId: string;
  day: string;
  rest: string;
  note: string;
  isCurrent: boolean;
  canPick: boolean;
  /** "Our pick" or "Your pick" on the current game. */
  badge: string;
}

export function bbOptionRows(pick: BasketballPick, tz?: string): BbOptionRow[] {
  const current = pick.game?.game_id ?? null;
  return pick.options.map((g) => ({
    gameId: g.game_id,
    day: bbDayShort(g, tz),
    rest: bbGameRest(g, tz),
    note: g.is_home ? BB_COPY.homeGame : BB_COPY.awayGame,
    isCurrent: g.game_id === current,
    canPick: g.can_pick,
    badge: g.game_id === current ? (pick.source === "user" ? BB_COPY.yourPick : BB_COPY.ourPick) : "",
  }));
}

export interface BbSheetView {
  name: string;
  meta: string;
  chip: InjuryChipView | null;
  /** "Why we picked Wednesday", only for a pick the app chose. */
  whyTitle: string;
  why: string;
  rows: BbOptionRow[];
  /** "Keep our pick" is offered for an open automatic pick that was not confirmed yet. */
  canKeep: boolean;
  lockNote: string;
}

export function bbSheetView(pick: BasketballPick, tz?: string): BbSheetView {
  const p = parts(pick.game?.tip_utc, tz);
  const auto = pick.source === "auto";
  const n = pick.options.length;
  return {
    name: pick.name,
    meta: `${pick.pos} · ${bbTeamLabel(pick.team_id)} · ${plural(n, "game", "games")} this week`,
    chip: bbInjuryChip(pick),
    whyTitle: auto && p ? `Why we picked ${p.dayLong}` : "",
    why: auto ? pick.reason_text : "",
    rows: bbOptionRows(pick, tz),
    canKeep: auto && pick.state === "open" && !pick.confirmed && pick.can_change,
    lockNote: bbLockNote(pick.game, tz),
  };
}

/** The error sentence for a refused or failed pick change (the server's own words when it sent them). */
export function bbActionMessage(error: unknown): string {
  const msg = error && typeof error === "object" ? (error as { message?: unknown }).message : null;
  return typeof msg === "string" && msg.trim() && msg.length < 160 ? msg : BB_COPY.actionFailed;
}

/** The refreshed pick from a successful change or keep, or the sentence to show. */
export function bbPickOutcome(body: BasketballResponse<BasketballPickResult>): { pick: BasketballPick } | { message: string } {
  if (body && body.ok === true) return { pick: body.pick };
  const failure = body as { error?: unknown } | null;
  return { message: typeof failure?.error === "string" && failure.error ? failure.error : BB_COPY.actionFailed };
}

/** Swap one refreshed pick into the week, keeping the order and the week score from the last read. */
export function bbReplacePick(week: BasketballWeek, pick: BasketballPick): BasketballWeek {
  return { ...week, picks: week.picks.map((p) => (p.player_id === pick.player_id ? pick : p)) };
}
