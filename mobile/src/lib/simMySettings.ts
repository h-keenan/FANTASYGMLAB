// "My team settings" in a friends league: the person's own choices (three, and a fourth, Autosub, in a league that has it) for their seat (the server keeps them in the league log, only while one is off).
// Pure and byte-identical web/mobile (scripts/check_lib_twins.mjs). The screens draw `mySettingsRows` and nothing else.
import type { SimGlyphName } from "./simGame";

export type SimMyChoice = "ai_cover" | "ai_trades" | "best_lineup" | "autosub";

export interface SimMyChoiceState {
  on: boolean;
  /** The Commissioner turned this off for the whole league: it is off here too and cannot be changed. */
  by_commissioner: boolean;
}

/** What the league's own-seat read says (capabilities.my_settings). `ai_running`: an AI GM is running this seat right now. */
export interface SimMySettings {
  ai_cover: SimMyChoiceState;
  ai_trades: SimMyChoiceState;
  best_lineup: SimMyChoiceState;
  /** Autosub: only when the league has it (absent in a league that predates it and in a real NFL league). */
  autosub?: SimMyChoiceState;
  ai_running: boolean;
  /** The players this person marked Untouchable (absent when none). */
  untouchable?: string[];
}

export const MY_SETTINGS_TITLE = "My team settings";
export const MY_SETTINGS_LINK = "Change what the AI does for you";
export const MY_SETTINGS_FAILED = "Could not save that. Try again.";
export const MY_SETTINGS_CLOSED = "Moves are closed until game time passes. Change these after the game.";
export const UNTOUCHABLE_ON = "Mark Untouchable";
export const UNTOUCHABLE_OFF = "Take Untouchable off";
export const UNTOUCHABLE_HELP = "Untouchable players are never cut, never traded by the AI and cannot be asked for in an offer. Everyone in the league can see the shield.";

/** "3 untouchable players" (or "1 untouchable player"); empty when none. */
export function untouchableLine(settings: Pick<SimMySettings, "untouchable">): string {
  const n = settings.untouchable?.length ?? 0;
  return n === 0 ? "" : `${n} untouchable ${n === 1 ? "player" : "players"}`;
}

/** One short line over the trade builder when the team has marked players, so a missing name is explained: "2 players are untouchable". */
export function untouchableBuilderNote(players: ReadonlyArray<{ untouchable?: boolean | null }>): string {
  const n = players.filter((p) => p.untouchable).length;
  return n === 0 ? "" : n === 1 ? "1 player is untouchable" : `${n} players are untouchable`;
}

export const MY_SETTINGS_WHEN = "A change counts from the next game that runs.";
export const MY_SETTINGS_AWAY_NO_AI = "You were away. Your team stays as you left it, because the AI does not run it while you are away. Take back control to make moves.";

const COPY: { key: SimMyChoice; glyph: SimGlyphName; label: string; note: string }[] = [
  {
    key: "ai_cover",
    glyph: "helmet",
    label: "AI runs my team when I'm away",
    note: "If you miss weeks, an AI GM sets your lineup and makes pickups. Off: your team stays as you left it.",
  },
  {
    key: "ai_trades",
    glyph: "shuffle",
    label: "AI can trade my players while I'm away",
    note: "Off: the AI still sets your lineup and makes pickups, but never makes or accepts a trade for you.",
  },
  {
    key: "best_lineup",
    glyph: "bench",
    label: "Fix my lineup before games",
    note: "If you set no lineup for a week, the best healthy players start. Off: your last lineup stays.",
  },
  {
    key: "autosub",
    glyph: "shield",
    label: "Autosub when a starter does not play",
    note: "If a starter is out, on a bye or inactive, a bench player steps in. Off: that spot scores 0.",
  },
];

export interface SimMyRow {
  key: SimMyChoice;
  glyph: SimGlyphName;
  label: string;
  note: string;
  checked: boolean;
  disabled: boolean;
  /** Why the switch cannot be changed, in a few words; empty when it can. */
  reason: string;
}

const BY_COMMISSIONER = "The Commissioner turned this off for the whole league.";
const NEEDS_COVER = "Needs AI runs my team when I'm away.";

/** The rows as drawn; the AI trades row only where AI teams trade at all (`aiTrades`, the league's own `ai_trades`: never in a real NFL league). `pending` holds a choice the person just flipped and the server has not confirmed (shown at once, rolled back on a failure). */
export function mySettingsRows(settings: SimMySettings, pending: Partial<Record<SimMyChoice, boolean>> = {}, closed = false, aiTrades = true): SimMyRow[] {
  const cover = pending.ai_cover ?? settings.ai_cover.on;
  return COPY.filter((c) => (aiTrades || c.key !== "ai_trades") && (c.key !== "autosub" || settings.autosub)).map((c) => {
    const state = settings[c.key] as SimMyChoiceState;
    const checked = pending[c.key] ?? state.on;
    let reason = "";
    if (state.by_commissioner) reason = BY_COMMISSIONER;
    else if (c.key === "ai_trades" && !cover) reason = NEEDS_COVER;
    else if (closed) reason = "Closed until game time passes.";
    return { ...c, checked, disabled: reason !== "", reason };
  });
}

/** One live line under the title: what the AI does for you now, e.g. "AI covers for you, no trades". */
export function mySettingsSummary(settings: SimMySettings, pending: Partial<Record<SimMyChoice, boolean>> = {}, aiTrades = true): string {
  const cover = pending.ai_cover ?? settings.ai_cover.on;
  const trades = pending.ai_trades ?? settings.ai_trades.on;
  const lineup = pending.best_lineup ?? settings.best_lineup.on;
  const head = !cover ? "Nobody runs your team while you are away" : !aiTrades ? "AI covers for you" : trades ? "AI covers for you and can trade" : "AI covers for you, no trades";
  const base = lineup ? head : `${head}, last lineup stays`;
  if (!settings.autosub) return base;
  return (pending.autosub ?? settings.autosub.on) ? `${base}, subs on` : `${base}, subs off`;
}

/** Is the card worth showing: only when the league sent the own-seat settings. */
export function hasMySettings(raw: SimMySettings | null | undefined): raw is SimMySettings {
  return Boolean(raw && raw.ai_cover && raw.ai_trades && raw.best_lineup);
}

/**
 * The one quiet line under This week's buttons, in words that are true for this person: what happens to their lineup if they are away.
 * Empty when an AI GM already runs the seat (the seat note says it). `settings` null: the league defaults (the lineup sets itself).
 */
export function seatAwayLine(settings: Pick<SimMySettings, "best_lineup"> | null | undefined, closed: boolean, seatTaken = false): string {
  if (seatTaken) return "";
  if (closed) return "Moves are closed until the games are played.";
  return settings && !settings.best_lineup.on ? "Your last lineup stays if you are away." : "Your lineup sets itself if you are away.";
}
