import { useCallback, useRef, useState } from 'react';

import { api, type SharedCommunityTrade } from './api';
import { reactOptimistically } from './communityTrades';

/**
 * Reactions on shared trades for a screen that owns the list: the optimistic flip, the undo on failure and the
 * one-request-per-emoji rule all live in communityTrades.reactOptimistically (the same code the website uses).
 */
export function useSharedTradeReactions(
  trades: SharedCommunityTrade[],
  setTrades: (change: (list: SharedCommunityTrade[]) => SharedCommunityTrade[]) => void,
) {
  const inFlight = useRef<Set<string>>(new Set());
  const [error, setError] = useState(false);
  const onReact = useCallback(
    (tradeId: string, emoji: string) => {
      setError(false);
      void reactOptimistically({
        list: trades,
        id: tradeId,
        emoji,
        inFlight: inFlight.current,
        update: setTrades,
        send: (action) => api.reactToSharedCommunityTrade(tradeId, emoji, action),
      }).then((outcome) => {
        if (outcome === 'undone') setError(true);
      });
    },
    [trades, setTrades],
  );
  return { onReact, error, clearError: () => setError(false) };
}
