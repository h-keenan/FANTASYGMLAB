/**
 * GM Plan screen copy and view logic, one definition for web and app (byte-identical lib twin, registered in
 * scripts/check_lib_twins.mjs). The Overview is one hero (the single most important GM move, with its evidence behind a
 * "Why" disclosure), a "Your plan" list capped at the top 3 with a "See all N" row, and a "Protected core" list.
 * Colour rule: positive/value is green, flat, trailing or closed is a muted neutral; nothing here is ever red.
 * Sentence case, middle dots, never an em-dash. Pure and import-free: every figure is passed in from data the page already
 * has (declared stance, trade window, plan facts, focus areas), and a missing figure is left out, never invented.
 */

export const GM_PLAN_VIEW_COPY = {
  yourPlan: "Your plan",
  protectedCore: "Protected core",
  why: "Why",
  hideWhy: "Hide why",
  stanceNotSet: "Stance not set",
  setStanceHeadline: "Set your team situation to get a plan",
  setStanceSub: "Pick how you see this team and the plan follows it.",
  tradeWindowClosed: "Trade window closed",
  waiversLabel: "Open Waivers",
  tradeIdeasLabel: "See trade ideas",
  showFewer: "Show fewer",
} as const;

/** How many rows a plan list shows before its "See all" row. */
export const GM_PLAN_SHOWN = 3;

export type GmPlanHeroStance = "rebuilding" | "competing" | "balanced" | "";
export type GmPlanHeroTone = "positive" | "caution" | "neutral" | "accent";
export type GmPlanHeroTarget = "trades" | "waivers";

export interface GmPlanHeroChip {
  key: "stance" | "window";
  label: string;
  tone: GmPlanHeroTone;
}

export interface GmPlanHeroView {
  chips: GmPlanHeroChip[];
  headline: string;
  sub: string;
  /** The one hero button; null when there is nothing to open (no stance yet). */
  primary: { label: string; target: GmPlanHeroTarget } | null;
}

const STANCE_LABEL: Record<string, string> = { rebuilding: "Rebuilding", competing: "Competing", balanced: "Balanced" };
const STANCE_TONE: Record<string, GmPlanHeroTone> = { rebuilding: "caution", competing: "positive", balanced: "accent" };

export const OPEN_HEADLINE: Record<string, string> = {
  rebuilding: "Build for next year. Sell aging vets for picks.",
  competing: "Win now. Buy upgrades for the stretch run.",
  balanced: "Stay flexible. Make value-positive trades.",
};

const CLOSED_HEADLINE: Record<string, string> = {
  rebuilding: "Build for next year. Use waivers now, trade after the season.",
  competing: "Trades are closed. Win with waivers and your lineup.",
  balanced: "Trades are closed. Use waivers and plan ahead.",
};

export interface GmPlanHeroInput {
  stance: GmPlanHeroStance;
  deadlineWeek: number | null;
  pastDeadline: boolean;
  tradeCount: number;
  oddsPct: number | null;
  record: string | null;
  needs: number;
}

/** "0% playoff odds at 6-8", with whichever half exists. */
export function playoffLine(oddsPct: number | null, record: string | null): string {
  if (oddsPct !== null && record) return `${oddsPct}% playoff odds at ${record}`;
  if (oddsPct !== null) return `${oddsPct}% playoff odds`;
  if (record) return `Record ${record}`;
  return "";
}

/** The hero: stance + window chips, the one move in a sentence, the evidence line, and the one button. */
export function gmPlanHeroView(input: GmPlanHeroInput): GmPlanHeroView {
  const { stance, deadlineWeek, pastDeadline, tradeCount, oddsPct, record, needs } = input;
  const chips: GmPlanHeroChip[] = [
    stance
      ? { key: "stance", label: STANCE_LABEL[stance], tone: STANCE_TONE[stance] }
      : { key: "stance", label: GM_PLAN_VIEW_COPY.stanceNotSet, tone: "neutral" },
  ];
  if (pastDeadline) chips.push({ key: "window", label: GM_PLAN_VIEW_COPY.tradeWindowClosed, tone: "neutral" });
  else if (deadlineWeek !== null) chips.push({ key: "window", label: `Trades close Wk ${deadlineWeek}`, tone: "neutral" });

  const facts = playoffLine(oddsPct, record);
  const needLine = needs > 0 ? `${needs} need${needs === 1 ? "" : "s"} to address.` : "";

  if (!stance) {
    return { chips, headline: GM_PLAN_VIEW_COPY.setStanceHeadline, sub: [facts ? `${facts}.` : "", GM_PLAN_VIEW_COPY.setStanceSub].filter(Boolean).join(" "), primary: null };
  }
  if (pastDeadline) {
    return {
      chips,
      headline: CLOSED_HEADLINE[stance],
      sub: [facts ? `${facts}.` : "", needLine].filter(Boolean).join(" "),
      primary: { label: GM_PLAN_VIEW_COPY.waiversLabel, target: "waivers" },
    };
  }
  if (tradeCount > 0) {
    return {
      chips,
      headline: OPEN_HEADLINE[stance],
      sub: [facts ? `${facts}.` : "", `${tradeCount} trade idea${tradeCount === 1 ? "" : "s"} ready.`].filter(Boolean).join(" "),
      primary: { label: GM_PLAN_VIEW_COPY.tradeIdeasLabel, target: "trades" },
    };
  }
  return {
    chips,
    headline: "No strong trades right now. Work the waivers and your lineup.",
    sub: [facts ? `${facts}.` : "", needLine].filter(Boolean).join(" "),
    primary: { label: GM_PLAN_VIEW_COPY.waiversLabel, target: "waivers" },
  };
}

/** A plan list's visible head and its hidden rest (nothing hidden when the list fits). */
export function capList<T>(items: readonly T[], shown: number = GM_PLAN_SHOWN): { head: T[]; rest: T[] } {
  return { head: items.slice(0, shown), rest: items.slice(shown) };
}

/** "top 3 of 11", or "3" when the whole list fits. */
export function topOfLabel(total: number, shown: number = GM_PLAN_SHOWN): string {
  return total > shown ? `top ${shown} of ${total}` : String(total);
}

/** "See all 11 steps" / "Show fewer". */
export function seeAllLabel(total: number, noun: string, open: boolean): string {
  if (open) return GM_PLAN_VIEW_COPY.showFewer;
  return `See all ${total} ${noun}${total === 1 ? "" : "s"}`;
}

/** "8 more" beside the See all label. */
export function moreCountLabel(total: number, shown: number = GM_PLAN_SHOWN): string {
  return `${Math.max(0, total - shown)} more`;
}

/** "1 of 36" for the protected core count against the roster. */
export function coreCountLabel(protectedCount: number, rosterCount: number): string {
  return `${protectedCount} of ${rosterCount}`;
}

/** "35 more players on your roster". */
export function rosterMoreLabel(count: number): string {
  return `${count} more player${count === 1 ? "" : "s"} on your roster`;
}
