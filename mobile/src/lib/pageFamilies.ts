/**
 * Consolidated page families (docs/audits/2026-11-menu-consolidation.md): related pages are presented as tabs of one
 * page, with the tab strip at the top. Byte-identical lib twin (scripts/check_lib_twins.mjs): which pages belong to
 * which family, their tab labels/glyphs and the segment -> family lookup live here once, so web and app cannot drift.
 *
 * Each tab keeps its own route (`segment`), so every old URL keeps working and nothing needs a redirect; the strip is
 * simply rendered at the top of each member page. Platform adapters turn a tab into a URL / screen.
 * League Recaps is no longer a League tab: it became News > My League (2026-11-16 nav consolidation).
 * Pure data, no imports.
 */

export type PageTabFamilyKey = "trades" | "team" | "league";

export type PageTabDef = {
  /** Stable key, also the `active` value a page passes. */
  key: string;
  label: string;
  /** Short label for tight surfaces (the phone pill): "Hist." */
  short?: string;
  /** Tab glyph name (lib/tabIcons.ts). */
  glyph: string;
  /** Web route segment / nav-catalog page key that opens this tab. */
  segment: string;
  /** Paid tab: the pill shows the Pro marker (to anyone not on Pro) before the tap. */
  pro?: boolean;
};

export type PageTabFamily = {
  key: PageTabFamilyKey;
  /** Aria label of the strip. */
  label: string;
  /** The bottom-bar tab this family lights (lib/shellNav.ts keys). */
  shellTab: string;
  tabs: readonly PageTabDef[];
};

/* prettier-ignore */
export const PAGE_TAB_FAMILIES: readonly PageTabFamily[] = [
  { key: "trades", label: "Trades section", shellTab: "trades", tabs: [
    { key: "trade_hub", label: "Ideas", glyph: "hub", segment: "trade-hub" },
    { key: "trade_finder", label: "Finder", glyph: "finder", segment: "trade-finder", pro: true },
    { key: "trade_analyzer", label: "Grade a trade", short: "Grade", glyph: "analyzer", segment: "trade-analyzer" },
    { key: "trade_history", label: "History", glyph: "history", segment: "trade-history" },
  ] },
  { key: "team", label: "Team section", shellTab: "team", tabs: [
    { key: "roster", label: "Roster", glyph: "roster", segment: "my-team" },
    { key: "players", label: "Players", glyph: "players", segment: "players" },
    { key: "waivers", label: "Waivers", glyph: "recommended", segment: "waivers" },
    { key: "matchup", label: "Matchup", glyph: "scores", segment: "matchup" },
  ] },
  { key: "league", label: "League section", shellTab: "league", tabs: [
    { key: "rankings", label: "Rankings", glyph: "standings", segment: "league-rankings" },
    { key: "games", label: "Games", glyph: "scores", segment: "games" },
  ] },
];

export function pageTabFamily(key: PageTabFamilyKey): PageTabFamily {
  return PAGE_TAB_FAMILIES.find((f) => f.key === key) as PageTabFamily;
}

/** The family and tab a route segment belongs to (null when the page is not part of a family). */
export function pageTabForSegment(segment: string | null | undefined): { family: PageTabFamily; tab: PageTabDef } | null {
  if (!segment) return null;
  for (const family of PAGE_TAB_FAMILIES) {
    const tab = family.tabs.find((t) => t.segment === segment);
    if (tab) return { family, tab };
  }
  return null;
}

/** Tab keys that exist in a family, so a page passing an unknown `active` still renders with the first tab lit. */
export function activePageTab(family: PageTabFamily, active: string): string {
  return family.tabs.some((t) => t.key === active) ? active : (family.tabs[0]?.key ?? "");
}

/**
 * Tabs an imported (ESPN, Fleaflicker, MFL, Yahoo) league is never offered, on web and in the app: Trade Ideas and
 * Trade Finder read Sleeper-only league data, so their pages answer "Not available" for such a league. One list, so
 * neither platform shows a tab that opens onto a dead end. A deep link to one still lands on an explanation.
 */
export const IMPORTED_HIDDEN_TAB_KEYS: ReadonlySet<string> = new Set(["trade_hub", "trade_finder"]);

/** The family's tabs for a league: all of them for Sleeper, without the hidden ones for an imported league. */
export function familyTabsFor(family: PageTabFamily, imported: boolean): readonly PageTabDef[] {
  return imported ? family.tabs.filter((t) => !IMPORTED_HIDDEN_TAB_KEYS.has(t.key)) : family.tabs;
}

/** What the Trades page says when it is opened on Ideas or Finder for an imported league, and shows Grade a trade instead. */
export function importedTradesTabNotice(platformLabel: string): string {
  return `Trade Ideas and Trade Finder are not available for ${platformLabel} leagues yet. Grade a trade works for this league.`;
}

/** The nav-catalog page that is the Today tab of the bottom bar (it is not a family member). */
const TODAY_PAGE = "dashboard";

/** Nav-catalog page keys the bottom bar / pill already offers: Today plus every page that is a tab of a family. */
export function barPageKeys(): ReadonlySet<string> {
  const keys = new Set<string>([TODAY_PAGE]);
  for (const family of PAGE_TAB_FAMILIES) for (const tab of family.tabs) keys.add(tab.segment);
  return keys;
}

/**
 * Splits the More sheet's pages: `lead` are the pages the bar does NOT show (GM Plan, Draft, ...), listed
 * first; `sections` are the duplicates of the bar, folded into one "Sections" group. Derived from PAGE_TAB_FAMILIES, so a
 * page added to a family moves itself and the two lists cannot drift.
 */
export function splitMoreByBar<T extends { key: string }>(pages: readonly T[]): { lead: T[]; sections: T[] } {
  const bar = barPageKeys();
  return { lead: pages.filter((p) => !bar.has(p.key)), sections: pages.filter((p) => bar.has(p.key)) };
}
