import { useIsRestoring, useQuery } from '@tanstack/react-query';

import { queryClient } from './queryClient';

import { readSavedLeagues, savedLeagueColumns } from './archivedLeagues';
import { queryKeys } from './queryKeys';
import { maskShowcaseFields } from './showcaseMode';
import { supabase } from './supabase';

export interface SavedLeagueRow {
  id: string;
  league_id: string;
  league_name: string;
}

/**
 * The person's active saved leagues, ONE shared read (queryKeys.savedLeagues). The league switcher in every tab's header and the
 * GM orb menu all use it, so a tab does not read the table again and opening the menu re-reads it only once the last answer
 * is a minute old. Screens that add, remove or rename a league call `invalidateSavedLeagues`.
 */
export function useSavedLeagues(options: { enabled?: boolean } = {}) {
  const isRestoring = useIsRestoring();
  const query = useQuery({
    queryKey: queryKeys.savedLeagues(),
    queryFn: async () => {
      const { data, error } = await readSavedLeagues<SavedLeagueRow>((withArchivedAt) =>
        supabase.from('saved_leagues').select(savedLeagueColumns('id, league_id, league_name', withArchivedAt)),
      );
      if (error || !data) throw error instanceof Error ? error : new Error("Couldn't read your saved leagues.");
      return data;
    },
    // The names are masked on the way out (straight from Supabase, so authorizedRequest's showcase masking never sees them).
    select: (rows) => maskShowcaseFields(rows),
    enabled: !isRestoring && (options.enabled ?? true),
    staleTime: 60 * 1000,
  });
  return { leagues: query.data ?? [], failed: query.isError && !query.data, refetch: query.refetch };
}

/** A league was added, removed, renamed, archived or restored: the shared list is stale, so every switcher re-reads it on its next look. */
export function invalidateSavedLeagues(): void {
  void queryClient.invalidateQueries({ queryKey: queryKeys.savedLeagues() });
}
