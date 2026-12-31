/**
 * Shared presentation helpers for the static prose pages (Legal, How We Evaluate): which existing characters of a bullet
 * render bold, and which registry icon heads a section. Byte-identical on web and mobile (scripts/check_lib_twins.mjs).
 * Pure presentation: it never adds, removes or rewrites a word of the source copy (modules/legal_pages.py).
 */
import type { TabIconName } from "./tabIcons";

/**
 * A handful of bullets already read as a "label - description" or "Label (44%): description" pair. Bolding the lead-in makes
 * those scannable without touching a word of the copy. Conservative on purpose: a "label:" lead-in only counts within the first
 * 70 characters, a "label - description" lead-in (spaced em dash, written as an escape) only when the label is short
 * (<= 40 chars) or ends in "?" (an FAQ question).
 */
export function splitBulletLeadIn(text: string): { lead: string; sep: string; rest: string } | null {
  const colonIdx = text.indexOf(": ");
  if (colonIdx > 0 && colonIdx <= 70) {
    return { lead: text.slice(0, colonIdx), sep: ": ", rest: text.slice(colonIdx + 2) };
  }
  const dash = " " + String.fromCharCode(8212) + " ";
  const dashIdx = text.indexOf(dash);
  if (dashIdx > 0) {
    const lead = text.slice(0, dashIdx);
    if (lead.length <= 40 || lead.endsWith("?")) {
      return { lead, sep: dash, rest: text.slice(dashIdx + dash.length) };
    }
  }
  return null;
}

/** First matching rule wins; the last row is the fallback. Matched against the section title, lower-cased. */
const SECTION_ICON_RULES: readonly (readonly [RegExp, TabIconName])[] = [
  [/refund|pricing|(premium|pro) includes|auto-renew/, "money"],
  [/cancel|managing|rights|controls|delete/, "settings"],
  [/analytics/, "trends"],
  [/third-party names|third-party services/, "compare"],
  [/retention|security|children|governing law|affiliation|endorsement|independent/, "core"],
  [/data the app|collect/, "stats"],
  [/how data is used/, "insights"],
  [/availability/, "alerts"],
  [/user-generated/, "feed"],
  [/advice|informational|responsibility/, "suggested"],
  [/using the app/, "today"],
  [/related terms|about/, "info"],
];

/** The registry icon for a legal section's header chip. */
export function legalSectionIcon(title: string): TabIconName {
  const t = title.toLowerCase();
  for (const [re, icon] of SECTION_ICON_RULES) if (re.test(t)) return icon;
  return "info";
}

/** A stable DOM / test id for a section: lower-case words joined with dashes. */
export function legalSectionId(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
