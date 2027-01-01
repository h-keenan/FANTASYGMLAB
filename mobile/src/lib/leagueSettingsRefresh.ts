import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { useValuationLens } from '../context/ValuationLensContext';

/**
 * What to do once a league's settings answers are saved, so no number is stale: every cached read of that league (Today, Team,
 * Matchup, Waivers, values, advice) is marked old and read again where it is on screen, and the league's type is read again
 * (its valuation lens can change with it). Web counterpart: lib/useLeagueSettingsRefresh.ts (different mechanics, so not a byte twin).
 */
export function useAfterLeagueSettingsSaved(leagueId: string): () => void {
  const queryClient = useQueryClient();
  const { redetect } = useValuationLens(leagueId);
  return useCallback(() => {
    void queryClient.invalidateQueries({ predicate: (query) => query.queryKey.includes(leagueId) });
    redetect();
  }, [queryClient, leagueId, redetect]);
}
