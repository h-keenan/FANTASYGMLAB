/**
 * Pure logic for the Player quick view's injury chip and its one expandable panel. Byte-identical twin of
 * mobile/src/lib/injuryChip.ts. coridian_ (product owner, 2026-12-18): one chip next to the player name, red for
 * IR / PUP / Out / Doubtful and yellow for Questionable, tap to open ONE panel that replaces the old black
 * availability block and the "Injury history" card. Red is allowed for this chip and its glyph only.
 *
 * Honesty rules: the server has no expected return date, so it is "?" until `expected_return` carries a value (never
 * invented); a week we hold no snapshot for is UNKNOWN, never healthy.
 */

import type { InjuryRecordData } from "./playerDepthInjury";

export type InjuryChipTone = "danger" | "warning";
export type InjuryChipKind = "ir" | "pup" | "out" | "doubtful" | "questionable";

export interface InjuryChipView {
  kind: InjuryChipKind;
  tone: InjuryChipTone;
  /** Chip text, e.g. "IR | ? wks", "Out", "Doubtful", "Questionable". */
  text: string;
  /** Full status word for the panel and the accessible label. */
  statusLabel: string;
  /** Accessible label: status, body part, return when known. */
  ariaLabel: string;
  /** Out, IR, PUP and Doubtful pulse; Questionable stays still. */
  pulse: boolean;
}

export interface InjuryChipInput {
  /** Raw status ("IR", "Questionable", "Injured Reserve") from the row or the server's availability block. */
  status: string | null | undefined;
  bodyPart?: string | null;
  /** `current_season_snapshots.expected_return`; null/undefined = unknown. */
  expectedReturn?: string | null;
}

const KINDS: Record<string, InjuryChipKind> = {
  ir: "ir",
  "injured reserve": "ir",
  pup: "pup",
  "physically unable to perform": "pup",
  out: "out",
  doubtful: "doubtful",
  d: "doubtful",
  questionable: "questionable",
  q: "questionable",
};

const STATUS_LABEL: Record<InjuryChipKind, string> = {
  ir: "Injured reserve",
  pup: "Physically unable to perform",
  out: "Out",
  doubtful: "Doubtful",
  questionable: "Questionable",
};

const SHORT: Record<InjuryChipKind, string> = { ir: "IR", pup: "PUP", out: "Out", doubtful: "Doubtful", questionable: "Questionable" };

export function injuryChipKind(status: string | null | undefined): InjuryChipKind | null {
  const key = (status ?? "").trim().toLowerCase();
  return key ? (KINDS[key] ?? null) : null;
}

/** The chip's text where there is no room for the word: the letter roster rows use. Null = the word already is short. */
export function injuryChipLetter(kind: InjuryChipKind): string | null {
  return kind === "questionable" ? "Q" : kind === "doubtful" ? "D" : null;
}

/** The chip for a status, or null for healthy / unknown / non-injury statuses (a suspension is not an injury chip). */
export function injuryChipView(input: InjuryChipInput): InjuryChipView | null {
  const kind = injuryChipKind(input.status);
  if (!kind) return null;
  const longTerm = kind === "ir" || kind === "pup";
  const expected = (input.expectedReturn ?? "").trim();
  const text = longTerm ? `${SHORT[kind]} | ${expected || "? wks"}` : SHORT[kind];
  const parts = [STATUS_LABEL[kind], input.bodyPart?.trim() || null, expected ? `expected return ${expected}` : longTerm ? "return date unknown" : null].filter(Boolean);
  return {
    kind,
    tone: kind === "questionable" ? "warning" : "danger",
    text,
    statusLabel: STATUS_LABEL[kind],
    ariaLabel: `Injury: ${parts.join(", ")}`,
    pulse: kind !== "questionable",
  };
}

/** [10, 11, 12, 14] -> "Wk 10-12, 14". */
export function weekRangesLabel(weeks: readonly number[]): string {
  const sorted = [...new Set(weeks)].sort((a, b) => a - b);
  const out: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
    out.push(j > i ? `${sorted[i]}-${sorted[j]}` : String(sorted[i]));
    i = j + 1;
  }
  return out.length ? `Wk ${out.join(", ")}` : "";
}

export interface InjuryPanelNews {
  title: string;
  link: string | null;
}

export interface InjuryPanelSeason {
  key: string;
  label: string;
  games: string;
  /** Weeks listed, when we hold them (current season snapshots). */
  weeks: string | null;
}

export interface InjuryPanelView {
  statusLabel: string;
  bodyPart: string | null;
  practice: string | null;
  report: string | null;
  /** "?" when unknown (never invented). */
  expectedReturn: string;
  /** "5 games so far in 2026", or a plain not-counted line. */
  currentSeasonLine: string | null;
  /** "Not tracked: Wk 1-9 (unknown, not healthy)". Null when none or no snapshots. */
  unknownWeeksLine: string | null;
  seasons: InjuryPanelSeason[];
  careerLine: string | null;
  method: string | null;
  news: InjuryPanelNews | null;
}

function gamesText(n: number): string {
  return `${n} ${n === 1 ? "game" : "games"}`;
}

/** The panel's content. Pass the current-injury fields from the server's availability block (or the history record's `current`). */
export function injuryPanelView(args: {
  chip: InjuryChipView;
  bodyPart?: string | null;
  practice?: string | null;
  report?: string | null;
  record: InjuryRecordData | null | undefined;
  news?: { title?: string | null; link?: string | null } | null;
}): InjuryPanelView {
  const { chip, record } = args;
  const ok = record?.ok ? record : null;
  const snap = ok?.current_season_snapshots ?? null;
  const currentSeason = ok?.current_season ?? null;
  const expected = (snap?.expected_return ?? "").trim();
  const untracked = ok != null && ok.current_season_tracked === false && snap == null;

  let currentSeasonLine: string | null = null;
  if (ok && currentSeason != null) {
    if (snap) currentSeasonLine = `${gamesText(snap.games_missed)} missed so far in ${currentSeason}`;
    else if (untracked) currentSeasonLine = `${currentSeason} games not counted yet`;
    else {
      const n = ok.seasons.find((s) => s.season === currentSeason)?.games_missed ?? 0;
      currentSeasonLine = `${gamesText(n)} missed so far in ${currentSeason}`;
    }
  }
  const unknownWeeks = snap?.unknown_weeks ?? [];
  const missedWeeks = snap?.missed_weeks.map((w) => w.week) ?? [];
  const seasons: InjuryPanelSeason[] = (ok?.seasons ?? []).map((s) => ({
    key: String(s.season),
    label: s.season_label || String(s.season),
    games: gamesText(s.games_missed),
    weeks: snap && s.season === currentSeason && missedWeeks.length ? weekRangesLabel(missedWeeks) : null,
  }));
  const title = (args.news?.title ?? "").trim();
  return {
    statusLabel: chip.statusLabel,
    bodyPart: args.bodyPart?.trim() || ok?.current?.body_part || null,
    practice: args.practice?.trim() || ok?.current?.practice || null,
    report: args.report?.trim() || ok?.current?.report || null,
    expectedReturn: expected || "?",
    currentSeasonLine,
    unknownWeeksLine: unknownWeeks.length ? `Not tracked: ${weekRangesLabel(unknownWeeks)} (unknown, not healthy)` : null,
    seasons,
    careerLine: ok && ok.career_games_missed > 0 ? `${gamesText(ok.career_games_missed)} missed in career` : null,
    method: ok?.method ?? null,
    news: title ? { title, link: args.news?.link ?? null } : null,
  };
}
