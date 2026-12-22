/**
 * Bridge analytics: `feature_use` with fixed ids only (no names, no league). Twin of mobile/src/lib/beginnerBridgeAnalytics.ts.
 * Pure factory so it is testable; lib/beginnerAnalytics.ts binds it to trackUse. Rides the existing `feature_use` event and the
 * already-allowlisted `item_kind` prop, so no TRACKED_EVENTS / ALLOWED_PROP_KEYS change is needed.
 *   bridge_card viewed | tapped        item_kind = week3 | playoffs | season_done  (viewed once per milestone per session)
 *   experience_switch offered | accepted | dismissed   item_kind = the level the account had (new_to_fantasy | beginner)
 */
export type BridgeTrack = (feature: string, action: string, options?: { props: Record<string, unknown> }) => void;

export function createBridgeAnalytics(track: BridgeTrack) {
  let cardViewed: string | null = null;
  let offered = false;
  return {
    trackBridgeCardViewed(milestone: string): void {
      if (!milestone || cardViewed === milestone) return;
      cardViewed = milestone;
      track("bridge_card", "viewed", { props: { item_kind: milestone } });
    },
    trackBridgeCardTapped(milestone: string): void {
      if (!milestone) return;
      track("bridge_card", "tapped", { props: { item_kind: milestone } });
    },
    trackSwitchOffered(level: string): void {
      if (!level || offered) return;
      offered = true;
      track("experience_switch", "offered", { props: { item_kind: level } });
    },
    trackSwitchAccepted(level: string): void {
      if (!level) return;
      track("experience_switch", "accepted", { props: { item_kind: level } });
    },
    trackSwitchDismissed(level: string): void {
      if (!level) return;
      track("experience_switch", "dismissed", { props: { item_kind: level } });
    },
    reset(): void {
      cardViewed = null;
      offered = false;
    },
  };
}
