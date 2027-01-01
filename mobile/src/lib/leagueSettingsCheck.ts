// "Check your league settings": the pure logic shared by the import step, the one-time Today card and the League settings page.
// Byte-identical on web and mobile (scripts/check_lib_twins.mjs IDENTICAL). No imports, no platform code.

/** One value the server can read, guess or take from the person. Options carry the same type. */
export type SettingValue = string | number | boolean;

export interface SettingOption {
  value: SettingValue;
  label: string;
}

export type SettingSource = "read" | "guess" | "you";

export interface SettingRow {
  key: string;
  label: string;
  question?: string;
  value: SettingValue | null;
  value_label: string;
  source: SettingSource;
  source_text: string;
  /** null: shown, never changed here (teams, starters). */
  options: SettingOption[] | null;
  help: string | null;
}

/** GET/POST /v1/leagues/{id}/settings-check. The import preview carries the same body without `league_id`. */
export interface SettingsCheck {
  ok?: boolean;
  league_id?: string;
  platform_label: string;
  ask: boolean;
  needs: string[];
  rows: SettingRow[];
}

/** The picks so far, by row key. A missing key (or null) is "not answered". */
export type SettingPicks = Record<string, SettingValue | null | undefined>;

const NUMBER_WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];

/** A body that is not a usable check (an older server answers 404 or leaves the field out) is treated as no check at all. */
export function usableCheck(value: unknown): SettingsCheck | null {
  if (!value || typeof value !== "object") return null;
  const check = value as Partial<SettingsCheck>;
  if (!Array.isArray(check.rows) || !Array.isArray(check.needs)) return null;
  return {
    ok: check.ok,
    league_id: check.league_id,
    platform_label: typeof check.platform_label === "string" ? check.platform_label : "",
    ask: check.ask === true,
    needs: check.needs.filter((key): key is string => typeof key === "string"),
    rows: check.rows,
  };
}

/** The rows to ask about, in the server's row order. Only keys listed in `needs` with options to choose from. */
export function questionRows(check: SettingsCheck | null): SettingRow[] {
  if (!check) return [];
  const needed = new Set(check.needs);
  return check.rows.filter((row) => needed.has(row.key) && Array.isArray(row.options) && row.options.length > 0);
}

/** Whether the one-time card shows: the server asks and there is something to ask. */
export function shouldAskOnToday(check: SettingsCheck | null): boolean {
  return Boolean(check && check.ask && questionRows(check).length > 0);
}

/** "One thing to check", "Two things to check", ... (a count past nine reads "Several things to check"). */
export function thingsToCheckTitle(count: number): string {
  if (count <= 0) return "";
  if (count === 1) return "One thing to check";
  const word = NUMBER_WORDS[count];
  return word ? `${word} things to check` : "Several things to check";
}

/** The one line under the import title. */
export function importIntro(platformLabel: string): string {
  const who = platformLabel.trim() || "This site";
  return `${who} did not tell us these. They change player values and trade advice.`;
}

/** The plain counts we read (rows with nothing to choose): "Read from MFL: 12 teams, 9 starters". Null when there is nothing to say. */
export function readOnlyLine(check: SettingsCheck | null): string | null {
  if (!check) return null;
  const parts = check.rows
    .filter((row) => row.options === null && row.source === "read" && row.value_label.trim() !== "")
    .map((row) => `${row.value_label} ${row.label.toLowerCase()}`);
  if (parts.length === 0) return null;
  const who = check.platform_label.trim();
  return `${who ? `Read from ${who}` : "Read from your league"}: ${parts.join(", ")}`;
}

/** The first picks: nothing preselected for a guess; a value the server says it read is kept. */
export function initialPicks(rows: SettingRow[]): SettingPicks {
  const picks: SettingPicks = {};
  for (const row of rows) {
    picks[row.key] = row.source === "read" && row.value !== null && optionFor(row, row.value) ? row.value : null;
  }
  return picks;
}

function optionFor(row: SettingRow, value: SettingValue | null | undefined): SettingOption | null {
  if (value === null || value === undefined) return null;
  return row.options?.find((option) => String(option.value) === String(value)) ?? null;
}

/** The row's options as segments: the key is the option value as text (a segment key is always a string). */
export function segmentOptions(row: SettingRow): Array<{ key: string; label: string }> {
  return (row.options ?? []).map((option) => ({ key: String(option.value), label: option.label }));
}

/** The picked segment key for a row, or null when it has not been answered. */
export function pickedKey(row: SettingRow, picks: SettingPicks): string | null {
  const option = optionFor(row, picks[row.key]);
  return option ? String(option.value) : null;
}

/** A segment key back to the option's own value (a number stays a number, a boolean a boolean). */
export function withPick(picks: SettingPicks, row: SettingRow, key: string): SettingPicks {
  const option = row.options?.find((candidate) => String(candidate.value) === key);
  return option ? { ...picks, [row.key]: option.value } : picks;
}

/** True when every question has an answer. */
export function allAnswered(rows: SettingRow[], picks: SettingPicks): boolean {
  return rows.length > 0 && rows.every((row) => optionFor(row, picks[row.key]) !== null);
}

/** The answers to send: only questions that were answered. An unanswered one is left out, so the server keeps its guess. */
export function answersBody(rows: SettingRow[], picks: SettingPicks): Record<string, SettingValue> {
  const body: Record<string, SettingValue> = {};
  for (const row of rows) {
    const option = optionFor(row, picks[row.key]);
    if (option) body[row.key] = option.value;
  }
  return body;
}

/** The import save call's `settings_answers`: undefined when nothing was answered, so the request is unchanged for older servers. */
export function importAnswers(rows: SettingRow[], picks: SettingPicks): Record<string, SettingValue> | undefined {
  const body = answersBody(rows, picks);
  return Object.keys(body).length > 0 ? body : undefined;
}

/** The settings page row: value on the right, where it came from underneath. */
export function settingRowView(row: SettingRow): { title: string; value: string; source: string; canChange: boolean } {
  return {
    title: row.label,
    value: row.value_label,
    source: row.source_text,
    canChange: Array.isArray(row.options) && row.options.length > 0,
  };
}

/** The picker's extra choice when the person's own answer is in force: go back to what the server had before. */
export function resetChoice(row: SettingRow, check: SettingsCheck | null): { label: string } | null {
  if (row.source !== "you") return null;
  // A setting the server had to ask about (it could not read it) goes back to its guess; one it read goes back to the read value.
  const guessed = Boolean(check && check.needs.includes(row.key));
  return { label: guessed ? "Use our guess" : "Use what we read" };
}

/** The picker sheet's title for a row. */
export function pickerTitle(row: SettingRow): string {
  return row.question?.trim() || row.label;
}

/** The sentence on the Today card: what we are assuming. Falls back to the rows' own question text. */
export function todayCardSentence(check: SettingsCheck | null): string {
  const rows = questionRows(check);
  if (rows.length === 0) return "";
  const who = check?.platform_label.trim() || "Your league site";
  return `${who} does not tell us everything. For now we are using ${joinPlain(rows.map(assumedWords))}.`;
}

/** One assumed setting in plain words: "a dynasty league", "1 point per catch", "no tight end bonus". */
function assumedWords(row: SettingRow): string {
  const value = row.value_label.trim();
  if (row.key === "league_type") return `a ${value.toLowerCase()} league`;
  if (row.key === "points_per_catch") return Number(row.value) === 0 ? "no points per catch" : value === "Half" ? "half a point per catch" : `${value} ${value === "1" ? "point" : "points"} per catch`;
  if (row.key === "te_bonus") return Number(row.value) === 0 ? "no tight end bonus" : `a tight end bonus of ${value.toLowerCase()}`;
  if (row.key === "two_qbs") return row.value === true ? "two quarterbacks" : "one quarterback";
  return `${row.label.toLowerCase()}: ${value}`;
}

function joinPlain(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export const SETTINGS_COPY = {
  todayTitle: "Check your league settings",
  save: "Save",
  notNow: "Not now",
  addLeague: "Add this league",
  guessAnyway: "I'm not sure, use your best guess",
  pageTitle: "League settings",
  change: "Change",
  footnote: "Changes apply only to your account. Player values and advice update right away.",
  saveFailed: "Could not save your answers. Try again.",
  loadFailed: "Could not load your league settings. Try again.",
  tryAgain: "Try again",
  lockedLeague: "This league is read only for now, so its settings cannot be changed here.",
  signedOut: "Sign in to check your league settings.",
} as const;
