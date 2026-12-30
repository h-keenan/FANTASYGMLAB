/**
 * AUTO DRAFT: the pure rules shared by the sim draft (web and app) and the read-only Sleeper draft room.
 *
 * One switch, usable at any time. When the pick clock runs out, or the switch is on and it is your turn, the pick is:
 *   1. the top player still available in your queue, else
 *   2. the chosen mode: "Best for my team" (the biggest roster need first, then best value, the default) or
 *      "Best value" (the highest value left, ignoring need).
 * The sim server makes the real pick (modules/sim/game_draft.py best_for_user); this file mirrors the same order for the
 * preview we show and for Sleeper drafts, where we cannot submit a pick and only ever show what we would pick.
 * Byte-identical in web-next/src/lib and mobile/src/lib.
 */

export type AutoDraftMode = "team" | "value";

export const AUTO_DRAFT_DEFAULT_MODE: AutoDraftMode = "team";

export const AUTO_DRAFT_MODES: { value: AutoDraftMode; label: string; note: string }[] = [
  { value: "team", label: "Best for my team", note: "Fills your biggest roster need first, then takes the best value." },
  { value: "value", label: "Best value", note: "Takes the highest value left and ignores roster need." },
];

/** Seconds on the pick clock in a sim draft (a mock draft has no real opponents waiting). */
export const SIM_PICK_CLOCK_SECONDS = 90;
/** Pause before an AUTO DRAFT pick, so the pick is seen and the switch can be turned off in time. */
export const AUTO_DRAFT_STEP_MS = 1200;

export const AUTO_DRAFT_COPY = {
  title: "Auto draft",
  on: "On. Every pick is made for you. You can still pick by hand.",
  off: "Off. You make every pick.",
  order: "When the clock runs out, your queue goes first, then your chosen mode.",
  sleeper:
    "This is a preview. Sleeper drafts are read-only, so we cannot make the pick for you. Auto draft only shows who we would take.",
  sleeperNote: "Make this pick in Sleeper.",
} as const;

export function autoDraftModeLabel(mode: AutoDraftMode): string {
  return AUTO_DRAFT_MODES.find((m) => m.value === mode)?.label ?? AUTO_DRAFT_MODES[0].label;
}

export interface AutoPickCandidate {
  id: string;
  pos: string;
  /** Dynasty value: higher is better. */
  value: number;
  /** Lower is better; breaks value ties. */
  adp?: number | null;
}

export interface AutoPickNeed {
  pos: string;
  have: number;
  starters: number;
}

function byValue(a: AutoPickCandidate, b: AutoPickCandidate): number {
  if (b.value !== a.value) return b.value - a.value;
  const adpA = a.adp ?? Number.POSITIVE_INFINITY;
  const adpB = b.adp ?? Number.POSITIVE_INFINITY;
  if (adpA !== adpB) return adpA - adpB;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** The position with the biggest starter shortage that still has a player on the board, or null. Ties keep the needs order. */
export function biggestNeedPosition(needs: readonly AutoPickNeed[], pool: readonly AutoPickCandidate[]): string | null {
  let best: { pos: string; gap: number } | null = null;
  for (const need of needs) {
    const gap = need.starters - need.have;
    if (gap <= 0 || !pool.some((p) => p.pos === need.pos)) continue;
    if (!best || gap > best.gap) best = { pos: need.pos, gap };
  }
  return best ? best.pos : null;
}

/**
 * The player an auto pick takes: queue first (the first queued player still in the pool), else by mode.
 * "team": best value at the biggest-need position, else best value overall. "value": best value overall.
 * Returns null for an empty pool.
 */
export function autoPick(input: {
  pool: readonly AutoPickCandidate[];
  queue?: readonly string[];
  needs?: readonly AutoPickNeed[];
  mode?: AutoDraftMode;
}): AutoPickCandidate | null {
  const { pool, queue = [], needs = [], mode = AUTO_DRAFT_DEFAULT_MODE } = input;
  if (pool.length === 0) return null;
  for (const id of queue) {
    const queued = pool.find((p) => p.id === id);
    if (queued) return queued;
  }
  const ranked = [...pool].sort(byValue);
  if (mode === "value") return ranked[0];
  const pos = biggestNeedPosition(needs, pool);
  return (pos ? ranked.find((p) => p.pos === pos) : null) ?? ranked[0];
}

/** Whether AUTO DRAFT should make the pick now: on, your turn, the draft running, nothing already in flight. */
export function shouldAutoDraftNow(s: { enabled: boolean; onClock: boolean; complete: boolean; busy: boolean }): boolean {
  return s.enabled && s.onClock && !s.complete && !s.busy;
}

/** Whole seconds left on a pick clock that started at `startedAt`, never below 0. */
export function clockSecondsLeft(startedAt: number, now: number, total: number = SIM_PICK_CLOCK_SECONDS): number {
  return Math.max(0, total - Math.floor((now - startedAt) / 1000));
}

/** Seconds of clock a player keeps when they come back to the draft after the app or tab was in the background. */
export const SIM_RETURN_GRACE_SECONDS = 20;

/**
 * A pick clock that kept counting while the app was away must not auto-pick the instant the player returns. Coming back, the
 * clock start moves forward just enough that at least the grace is left; a clock with more than the grace left is untouched.
 */
export function clockStartAfterReturn(startedAt: number, now: number, grace: number = SIM_RETURN_GRACE_SECONDS, total: number = SIM_PICK_CLOCK_SECONDS): number {
  if (clockSecondsLeft(startedAt, now, total) >= grace) return startedAt;
  return now - (total - grace) * 1000;
}

/**
 * When the pick on the clock started, on THIS device's clock, from the seconds the server says are left. The server clock is never
 * compared with the device clock, so a wrong device clock cannot shorten or stretch the pick clock. Null (no server clock: your
 * turn has no stamp, an older save) means the caller starts a fresh clock now, as before.
 */
export function clockStartFromServer(
  clock: { seconds_left: number; total?: number } | null | undefined,
  now: number,
  total: number = SIM_PICK_CLOCK_SECONDS,
): number | null {
  if (!clock || !Number.isFinite(clock.seconds_left)) return null;
  const whole = clock.total && clock.total > 0 ? clock.total : total;
  const left = Math.min(whole, Math.max(0, clock.seconds_left));
  return now - (whole - left) * 1000;
}

/** "01:12" for a clock reading. */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** The clock ran out on your turn: auto pick unless a pick is already in flight or the draft is over. */
export function clockExpired(s: { secondsLeft: number; onClock: boolean; complete: boolean; busy: boolean }): boolean {
  return s.secondsLeft <= 0 && s.onClock && !s.complete && !s.busy;
}

export interface LivePreviewRec {
  player_id: string;
  name: string;
  position: string;
  team: string;
}
export interface LivePreviewRanking extends LivePreviewRec {
  base_value: number | null;
  overall_rank: number | null;
}

/**
 * Sleeper draft room (read-only): who auto draft WOULD take. "team" is the room's top recommendation (it already
 * weighs your roster need and value); "value" is the highest base value on the board. Sleeper has no queue we can read.
 */
export function livePreviewPick(
  recs: readonly LivePreviewRec[],
  rankings: readonly LivePreviewRanking[],
  mode: AutoDraftMode,
): LivePreviewRec | null {
  if (mode === "team") return recs[0] ?? null;
  let best: LivePreviewRanking | null = null;
  for (const row of rankings) {
    if (row.base_value == null) continue;
    const rank = row.overall_rank ?? Number.POSITIVE_INFINITY;
    const bestRank = best?.overall_rank ?? Number.POSITIVE_INFINITY;
    if (!best || row.base_value > (best.base_value as number) || (row.base_value === best.base_value && rank < bestRank)) best = row;
  }
  return best ?? recs[0] ?? null;
}
