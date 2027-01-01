/**
 * View logic for the Pro page, free pitch and subscriber state (web /premium and the app's Paywall). Byte-identical
 * to mobile/src/lib/proPageView.ts (twin check + test). Copy, grouping, labels and ordering live here; the platform
 * files only draw them.
 *
 * Nothing here invents a number or a feature: every row comes from the server's enforced Free-vs-Pro rows
 * (`premium_comparison`, built from the real gates in modules/premium_benefits.py), and a trial is mentioned only by
 * the caller, from the real purchase data, never from this file.
 */
export interface ProRowInput {
  key: string;
  label: string;
  free: string;
  pro: string;
}

export interface ProRowView {
  key: string;
  title: string;
  /** "Free: top 4" */
  freeLine: string;
  /** What Pro gives, shown as the accent tag and the subscriber's right-hand text. */
  proText: string;
}

export interface ProGroupView {
  key: "weekly" | "more";
  title: string;
  rows: ProRowView[];
}

export const PRO_PAGE_COPY = {
  eyebrow: "FantasyDesk Pro",
  heroTitle: "Make the right call every week",
  heroSub: "Free gives you real recommendations. Pro removes the caps.",
  unlocksTitle: "What Pro unlocks",
  unlocksHint: "Free, then Pro",
  moreTitle: "More with Pro",
  moreShow: "Show more",
  moreHide: "Show less",
  planTitle: "Choose your plan",
  haveTitle: "What you have",
  subscriberTitle: "You're on Pro",
  subscriberSubWeb: "Manage your plan, payment method, or cancel anytime.",
  subscriberSubApp: "Manage or cancel anytime in your device's subscription settings.",
  manageWeb: "Manage billing",
  manageApp: "Manage subscription",
  annualNote: (perMonth: string) => `About ${perMonth} a month, billed yearly`,
  monthlyNote: "Cancel anytime",
} as const;

/** A short "More with Pro" list is shown open (nothing worth a tap is hidden); a longer one folds behind "Show more". */
export const MORE_ROWS_OPEN_MAX = 3;

/** Whether the "More with Pro" rows start open: true while the list is short. */
export function moreRowsStartOpen(group: ProGroupView | undefined): boolean {
  return !!group && group.rows.length <= MORE_ROWS_OPEN_MAX;
}

/** The three weekly decisions every Pro pitch leads with, in this order. */
const WEEKLY_KEYS = ["next_moves", "trade_hub", "waivers"];

/** "Top 4" -> "top 4", "Priority Adds" -> "priority adds"; leaves all-caps words ("FAAB") and digits alone. */
export function lowerFirst(text: string): string {
  return text
    .trim()
    .split(" ")
    .map((word) => (/^[A-Z][a-z]/.test(word) ? word[0].toLowerCase() + word.slice(1) : word))
    .join(" ");
}

export function proRowView(row: ProRowInput): ProRowView {
  return { key: row.key, title: row.label, freeLine: `Free: ${lowerFirst(row.free)}`, proText: row.pro };
}

/** Pro's grouped rows: the weekly decisions first, then everything else the server gates, in the server's order. */
export function proGroups(rows: ProRowInput[]): ProGroupView[] {
  const weekly = WEEKLY_KEYS.map((key) => rows.find((r) => r.key === key)).filter((r): r is ProRowInput => !!r);
  const more = rows.filter((r) => !WEEKLY_KEYS.includes(r.key));
  const groups: ProGroupView[] = [];
  if (weekly.length > 0) groups.push({ key: "weekly", title: PRO_PAGE_COPY.unlocksTitle, rows: weekly.map(proRowView) });
  if (more.length > 0) groups.push({ key: "more", title: PRO_PAGE_COPY.moreTitle, rows: more.map(proRowView) });
  return groups;
}

/** The subscriber's "What you have" list: the same rows, Pro side only. */
export function haveRows(rows: ProRowInput[]): ProRowView[] {
  return proGroups(rows).flatMap((g) => g.rows);
}

/** Plan option sub-line: the per-month equivalent for yearly (when computable), else the cancel note. */
export function planNote(isAnnual: boolean, perMonth: string | null): string {
  return isAnnual && perMonth ? PRO_PAGE_COPY.annualNote(perMonth) : PRO_PAGE_COPY.monthlyNote;
}

/** "Save 50%" when the yearly plan really is cheaper; "" otherwise (never a claim without a real saving). */
export function savingBadge(savingsPercent: number | null): string {
  return savingsPercent ? `Save ${savingsPercent}%` : "";
}
