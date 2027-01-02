"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

import dynamic from "next/dynamic";
import { useParams } from "next/navigation";

// Perf audit 2026-10: this provider wraps every page from the root layout, so a
// static import dragged recharts (~114 KB gz) onto the landing page and every
// other route. The modal only mounts after a tap, so load it on demand.
const PlayerQuickView = dynamic(() => import("@/components/PlayerQuickView").then((m) => m.PlayerQuickView), {
  ssr: false,
});
import { trackFeatureUse } from "@/lib/analytics";

/**
 * Minimal player-identity summary a caller already has in hand (every page
 * that renders OvrGauge/PositionBadge already holds a row shaped like this
 * — RankedPlayer and its page-local siblings all share these field names).
 * GET .../quick-view is league-independent and doesn't return name/team/
 * photo (the client already has that from whatever list fetched this
 * player — see lib/api.ts's QuickViewResponse docstring), so the trigger
 * must pass it in rather than the modal re-deriving it.
 */
export interface PlayerQuickViewIdentity {
  player_id: string;
  name?: string | null;
  position?: string | null;
  team?: string | null;
  age?: number | null;
  status?: string | null;
  injury_status?: string | null;
  tier?: string | null;
  score?: number | null;
  /** Why the Value tile is empty, when the caller knows (Fantasy Sim: below replacement in this league). */
  value_note?: string | null;
  /** Caption for the Value tile when it is not the real market value (Fantasy Sim: "Trade value"). */
  value_label?: string | null;
  overall_rank?: number | null;
  position_rank?: number | null;
  rank_unavailable_reason?: string | null;
  opportunity_label?: string | null;
  /** Status tags for the header (Fantasy Sim: the same tags the list row shows). When present they replace the separate "Health" chip, so an injury shows once. */
  tags?: { key: string; label: string; tone: "success" | "accent" | "warning" | "danger" | "muted" }[];
  overall_rating?: number | null;
  /** Where this open came from (e.g. "My Team", "Trade Hub") — shown as a
   * small source label, same provenance app.py's open_player_quick_view
   * threads through via source_label. Purely cosmetic. */
  sourceLabel?: string;
  /** League context, so the modal's optional "Compare" quick action can
   * deep-link to /player-compare/{leagueId} pre-selecting this player
   * (matches the ?a=<playerId> convention PlayerRow's own "Compare" link
   * already uses). Omit on pages with no active league (e.g. College
   * Scouting) to hide that action. */
  leagueId?: string;
  leagueName?: string;
}

interface PlayerQuickViewContextValue {
  openPlayer: (identity: PlayerQuickViewIdentity) => void;
  closePlayer: () => void;
}

const PlayerQuickViewContext = createContext<PlayerQuickViewContextValue | undefined>(undefined);

export function PlayerQuickViewProvider({ children }: { children: ReactNode }) {
  const [identity, setIdentity] = useState<PlayerQuickViewIdentity | null>(null);

  // Callers on league-scoped pages (/news/[leagueId], /alerts/[leagueId], ...)
  // often pass a bare player row. Fall back to the league in the route so the
  // quick view's league actions (Add to Trade, Find trades, Compare, Full
  // Profile) show everywhere it opens, not only where a caller remembered to
  // thread leagueId through. Pages with no league in the route stay league-less.
  const params = useParams<{ leagueId?: string }>();
  const routeLeagueId = params?.leagueId ? decodeURIComponent(params.leagueId) : null;

  const openPlayer = useCallback(
    (given: PlayerQuickViewIdentity) => {
      if (!given?.player_id) return;
      let next = given;
      if (!given.leagueId && routeLeagueId) {
        let nameParam = "";
        try {
          nameParam = new URLSearchParams(window.location.search).get("name") || "";
        } catch {
          nameParam = "";
        }
        next = { ...given, leagueId: routeLeagueId, leagueName: given.leagueName || nameParam || routeLeagueId };
      }
      setIdentity(next);
      // Every real open is its own meaningful interaction (not a reached-
      // once-ever milestone), so no dedup here — see lib/analytics.ts's
      // trackFeatureUse doc.
      trackFeatureUse("pqv_opened", { leagueId: next.leagueId, dedupe: false });
    },
    [routeLeagueId],
  );
  const closePlayer = useCallback(() => setIdentity(null), []);

  const value = useMemo<PlayerQuickViewContextValue>(() => ({ openPlayer, closePlayer }), [openPlayer, closePlayer]);

  return (
    <PlayerQuickViewContext.Provider value={value}>
      {children}
      {identity ? (
        // key={identity.player_id} forces a fresh mount per player (not just
        // a re-render), so PlayerQuickView's fetch effect starts from a
        // clean initial loading/detail/awards state instead of needing to
        // reset that state imperatively on every identity change.
        <PlayerQuickView key={identity.player_id} identity={identity} onClose={closePlayer} />
      ) : null}
    </PlayerQuickViewContext.Provider>
  );
}

const NOOP_VALUE: PlayerQuickViewContextValue = {
  openPlayer: () => {},
  closePlayer: () => {},
};

/** `openPlayer(identity)` opens the shared quick-view modal for any player
 * row on any page — the one tap-trigger every "player identity" row in the
 * app should call instead of hand-rolling its own popup. See
 * PlayerQuickViewIdentity above for the shape to pass.
 *
 * `RootLayout` always wraps the real app in `PlayerQuickViewProvider`, so
 * every page gets a working modal. Outside that tree (a component test
 * that renders e.g. `<MyTeamContent .../>` directly, with no app shell)
 * this degrades to a harmless no-op rather than throwing, so existing
 * per-page tests don't need to know this modal exists just to keep
 * rendering their own unrelated assertions. */
export function usePlayerQuickView(): PlayerQuickViewContextValue {
  const ctx = useContext(PlayerQuickViewContext);
  return ctx ?? NOOP_VALUE;
}

/**
 * Holds the quick view shut under `children`: a player tap calls `onOpen` instead of opening the sheet. The signed-out sample
 * league uses it, because its made-up players have no player page and the sheet would ask the server for one.
 */
export function PlayerQuickViewHold({ onOpen, children }: { onOpen: () => void; children: ReactNode }) {
  const value = useMemo<PlayerQuickViewContextValue>(() => ({ openPlayer: () => onOpen(), closePlayer: () => {} }), [onOpen]);
  return <PlayerQuickViewContext.Provider value={value}>{children}</PlayerQuickViewContext.Provider>;
}
