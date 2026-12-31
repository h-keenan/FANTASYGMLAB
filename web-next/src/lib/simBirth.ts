/**
 * The "When were you born?" step, month and year only (league chat now, real NFL leagues next). Byte-identical lib twin of
 * mobile/src/lib/simBirth.ts. The server turns the pair into one answer ("13 or older" or not) and keeps nothing else, so this file asks
 * neutrally: every month, every year back a long way, no hint of which answer passes, and it never stores or logs what was picked.
 */

export const BIRTH_TITLE = "When were you born?";
export const BIRTH_NOTE = "We only keep whether you're 13 or older, never your birthday.";
export const BIRTH_MONTH_LABEL = "Month";
export const BIRTH_YEAR_LABEL = "Year";

export const BIRTH_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

export interface BirthPick {
  /** 1 to 12, or null while nothing is picked. */
  month: number | null;
  year: number | null;
}

export const EMPTY_BIRTH: BirthPick = { month: null, year: null };

export interface BirthOption {
  value: number;
  label: string;
}

export function birthMonthOptions(): BirthOption[] {
  return BIRTH_MONTHS.map((label, i) => ({ value: i + 1, label }));
}

/** The current year first, then back 110 years. Nothing about which of them is allowed. */
export function birthYearOptions(nowMs: number): BirthOption[] {
  const top = new Date(nowMs).getUTCFullYear();
  return Array.from({ length: 111 }, (_, i) => ({ value: top - i, label: String(top - i) }));
}

export function birthComplete(p: BirthPick): p is { month: number; year: number } {
  return Number.isInteger(p.month) && Number.isInteger(p.year) && (p.month as number) >= 1 && (p.month as number) <= 12 && (p.year as number) >= 1900;
}

/** The fields the server wants, as whole numbers; null until both are picked. */
export function birthBody(p: BirthPick): { birth_month: number; birth_year: number } | null {
  return birthComplete(p) ? { birth_month: p.month, birth_year: p.year } : null;
}

export function birthMonthLabel(month: number | null): string {
  return month && month >= 1 && month <= 12 ? BIRTH_MONTHS[month - 1]! : "";
}
