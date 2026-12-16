/**
 * Beginner on-ramp analytics: `feature_use` with fixed ids only (no names, no roster, no league). Twin of
 * mobile/src/lib/beginnerWeeklyAnalytics.ts. Pure factory (no platform imports) so it is testable; the platform
 * files bind it to trackUse. Events ride the existing feature_use event and the already-allowlisted `item_kind`
 * prop, so no TRACKED_EVENTS / ALLOWED_PROP_KEYS change is needed (docs/analytics-coverage-2026-10.md).
 *   beginner_weekly viewed        once per page view of Today; item_kind = the shown item keys ("lineup,waivers,matchup")
 *   beginner_weekly item_tapped   item_kind = lineup | waivers | matchup
 *   term_help opened              item_kind = the glossary term key(s) shown in the sheet
 */
export type BeginnerTrack = (feature: string, action: string, options?: { props: Record<string, unknown> }) => void;

export function createBeginnerAnalytics(track: BeginnerTrack) {
  let viewedKey: string | null = null;
  return {
    /** Once per distinct set of items (Today re-renders often); a different set is a different view. */
    trackWeeklyViewed(keys: ReadonlyArray<string>): void {
      if (keys.length === 0) return;
      const joined = keys.join(",");
      if (viewedKey === joined) return;
      viewedKey = joined;
      track("beginner_weekly", "viewed", { props: { item_kind: joined } });
    },
    trackWeeklyItemTapped(key: string): void {
      if (!key) return;
      track("beginner_weekly", "item_tapped", { props: { item_kind: key } });
    },
    trackTermHelpOpened(termKeys: ReadonlyArray<string>): void {
      const clean = termKeys.filter(Boolean);
      if (clean.length === 0) return;
      track("term_help", "opened", { props: { item_kind: clean.join(",") } });
    },
    reset(): void {
      viewedKey = null;
    },
  };
}
