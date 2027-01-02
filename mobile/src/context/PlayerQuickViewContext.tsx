import React, { createContext, lazy, Suspense, useCallback, useContext, useMemo, useState } from 'react';

// Lazy: the sheet (32 KB) is only mounted on a player tap, so its module is evaluated then, not at app launch.
const PlayerQuickViewSheet = lazy(() => Promise.resolve(require('../components/PlayerQuickViewSheet')));
import type { RankedPlayer } from '../lib/api';
import { buildQuickViewRequest, type QuickViewRequest } from '../lib/playerQuickView';
import { SymbolKeyHost } from '../components/PlayerBadge';
import { createOnClosedQueue } from '../lib/onClosedQueue';
import HoldWhileClosing from '../components/HoldWhileClosing';

export interface OpenPlayerOptions {
  /** Omit on league-less surfaces (News): the sheet then shows only
   * league-independent data. */
  leagueId?: string | null;
  leagueName?: string | null;
  /** Small provenance label shown in the sheet, e.g. "Waivers". */
  sourceLabel?: string;
  /** Runs once when the sheet closes (a pop-up that hid itself to let this sheet present can come back). */
  onClosed?: () => void;
}

interface PlayerQuickViewContextValue {
  openPlayer: (player: RankedPlayer, options?: OpenPlayerOptions) => void;
  closePlayer: () => void;
}

const NOOP: PlayerQuickViewContextValue = { openPlayer: () => {}, closePlayer: () => {} };

const PlayerQuickViewContext = createContext<PlayerQuickViewContextValue>(NOOP);

/** Mounted once in RootNavigator. Every player tap in the app goes through
 * `usePlayerQuickView().openPlayer`, which opens the one shared sheet; the
 * sheet's "Full profile" action is the only path into PlayerDetail. */
export function PlayerQuickViewProvider({ children }: { children: React.ReactNode }) {
  const [request, setRequest] = useState<QuickViewRequest | null>(null);
  // Every opener's onClosed is held until the sheet closes (a second player opened over the first keeps the first's), then each runs once.
  const [closedQueue] = useState(() => createOnClosedQueue());

  const openPlayer = useCallback((player: RankedPlayer, options?: OpenPlayerOptions) => {
    const next = buildQuickViewRequest(player, options, options?.sourceLabel);
    if (next) {
      closedQueue.add(options?.onClosed);
      setRequest(next);
    } else if (options?.onClosed) {
      // Nothing opens: this opener's pop-up comes straight back; other openers' callbacks keep waiting for the real close.
      options.onClosed();
    }
  }, [closedQueue]);
  const closePlayer = useCallback(() => {
    setRequest(null);
    closedQueue.flush();
  }, [closedQueue]);
  const value = useMemo(() => ({ openPlayer, closePlayer }), [openPlayer, closePlayer]);

  return (
    <PlayerQuickViewContext.Provider value={value}>
      {children}
      {/* Held while its Modal dismisses, so the native dismissal is a real signal (components/HoldWhileClosing.tsx). */}
      <HoldWhileClosing>
        {request ? (
          <Suspense fallback={null}>
            <PlayerQuickViewSheet key={request.player.player_id} request={request} onClose={closePlayer} />
          </Suspense>
        ) : null}
      </HoldWhileClosing>
      <SymbolKeyHost />
    </PlayerQuickViewContext.Provider>
  );
}

export function usePlayerQuickView(): PlayerQuickViewContextValue {
  return useContext(PlayerQuickViewContext);
}

/**
 * Holds the quick view shut under `children`: a player tap calls `onOpen` instead of opening the sheet. The signed-out sample
 * league uses it, because its made-up players have no player page and the sheet would ask the server for one.
 */
export function PlayerQuickViewHold({ onOpen, children }: { onOpen: () => void; children: React.ReactNode }) {
  const value = useMemo<PlayerQuickViewContextValue>(() => ({ openPlayer: () => onOpen(), closePlayer: () => {} }), [onOpen]);
  return <PlayerQuickViewContext.Provider value={value}>{children}</PlayerQuickViewContext.Provider>;
}
