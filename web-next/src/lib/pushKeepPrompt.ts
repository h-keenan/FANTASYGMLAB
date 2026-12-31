/**
 * "Keep getting these alerts?" prompt shown on the page a push tap opens. Pure logic, byte-identical on web and app
 * (the SW / tap handler passes the push `category`; the component reads and writes the SAME per-category preference the
 * account / More screen toggles use: GET and POST /v1/push/preferences).
 *
 * Rules: at most once per alert type per local day on this device; never when that type is already off; nothing for a
 * category with no toggle. Every toggleable category, including the time-critical ones (injury, lineup lock, trade
 * deadline), is switchable through that endpoint, so every mapped category is offered.
 */

import type { PushCategory } from "./api";

/** The payload `category` -> the preference key that gates it (modules/push_triggers.py PREFERENCE_KEY_BY_CATEGORY). */
const PREF_KEY_BY_PUSH_CATEGORY: Record<string, PushCategory> = {
  top_priority: "top_priority",
  watch: "watch",
  recap: "recap",
  injury: "injury",
  team_situation: "team_situation",
  gm_stance_reminder: "team_situation",
  trade_followup: "trade_followup",
  lineup_lock: "lineup_lock",
  waiver_reminder: "waiver_reminder",
  waiver_steal: "waiver_reminder",
  trade_deadline: "trade_deadline",
  weekly_roundup: "weekly_roundup",
  sim_week_ready: "sim_week_ready",
  bb_pick_voided: "sim_week_ready",
  bb_lock_soon: "sim_week_ready",
  bb_week_ready: "sim_week_ready",
};

const ALERT_NAME: Record<PushCategory, string> = {
  top_priority: "top priority alerts",
  watch: "watch alerts",
  recap: "recap alerts",
  injury: "injury alerts",
  team_situation: "team situation reminders",
  trade_followup: "trade follow-ups",
  lineup_lock: "lineup lock reminders",
  waiver_reminder: "waiver alerts",
  trade_deadline: "trade deadline alerts",
  weekly_roundup: "weekly roundups",
  sim_week_ready: "Fantasy Sim reminders",
  sim_leagues: "Fantasy Sim league alerts",
};

export const KEEP_PROMPT_KEEP_LABEL = "Keep them";
export const KEEP_PROMPT_OFF_LABEL = "Turn off";
export const KEEP_PROMPT_OFF_FAILED = "Could not turn that off. Try again in Settings.";

/** The preference key for a push payload category, or null when there is nothing to toggle. */
export function keepPromptPrefKey(category: unknown): PushCategory | null {
  if (typeof category !== "string") return null;
  return PREF_KEY_BY_PUSH_CATEGORY[category] ?? null;
}

export function keepPromptTitle(prefKey: PushCategory): string {
  return `Keep getting ${ALERT_NAME[prefKey]}?`;
}

/** Local calendar day, YYYY-MM-DD. */
export function localDayKey(now: Date): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

export function keepPromptStorageKey(prefKey: PushCategory): string {
  return `keep_alerts_prompt_shown:${prefKey}`;
}

export interface KeepPromptDeps {
  /** The push payload category from the tapped notification. */
  category: unknown;
  /** Current per-category toggles (GET /v1/push/preferences). Rejects when unavailable. */
  loadCategories: () => Promise<Partial<Record<PushCategory, boolean>>>;
  readShownDay: (prefKey: PushCategory) => Promise<string | null>;
  writeShownDay: (prefKey: PushCategory, day: string) => Promise<void>;
  now: Date;
}

/**
 * Decides whether to show the prompt for a tap and, when it will show, records today as the shown day. Returns the
 * preference key to prompt for, or null (no toggle, already shown today, already off, or the state could not be read).
 */
export async function claimKeepPrompt(deps: KeepPromptDeps): Promise<PushCategory | null> {
  const prefKey = keepPromptPrefKey(deps.category);
  if (!prefKey) return null;
  const today = localDayKey(deps.now);
  try {
    if ((await deps.readShownDay(prefKey)) === today) return null;
    const categories = await deps.loadCategories();
    if (categories[prefKey] !== true) return null;
    await deps.writeShownDay(prefKey, today);
    return prefKey;
  } catch {
    return null;
  }
}
