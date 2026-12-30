import type { QueryClient } from '@tanstack/react-query';

import type { DashboardResponse, ValuationLens } from './api';
import { queryKeys } from './queryKeys.ts';

/** The two server reads behind Today (api.getLeagueDashboard), injected so this module stays testable without the RN runtime. */
export type DashboardFetcher = (leagueId: string, options: { lens: ValuationLens; deferTradeIdeas?: boolean }) => Promise<DashboardResponse>;

/**
 * The Today read, progressive: a first call without the trade-idea search paints sooner, then the full call replaces it.
 * A cached full response is never overwritten by the lighter first pass, and an empty/quiet first pass is not painted
 * (it would flash the "all quiet" state). Shared by the Dashboard screen's query and the launch-time prefetch below,
 * so both fill the same cache entry the same way. Web twin: app/dashboard/[leagueId]/page.tsx.
 */
export async function loadDashboard(
  queryClient: QueryClient,
  fetchDashboard: DashboardFetcher,
  leagueId: string,
  lens: ValuationLens,
): Promise<DashboardResponse> {
  const firstPass = await fetchDashboard(leagueId, { lens, deferTradeIdeas: true });
  if (!firstPass.trade_ideas_deferred) return firstPass;
  const key = queryKeys.dashboard(leagueId, lens);
  if (!firstPass.quiet && firstPass.items.length > 0 && !queryClient.getQueryData(key)) {
    queryClient.setQueryData(key, firstPass);
  }
  try {
    return await fetchDashboard(leagueId, { lens });
  } catch (err) {
    const cached = queryClient.getQueryData<DashboardResponse>(key);
    if (cached) return cached;
    throw err;
  }
}

/**
 * How long a Today answer counts as fresh. A first pass (no trade ideas yet) that was left behind, by a failed full call or an app
 * closed half way, is never fresh: opening Today asks again instead of leaving "Couldn't check trade ideas" up.
 */
export function dashboardStaleTime(data: Pick<DashboardResponse, 'trade_ideas_deferred'> | undefined, normalMs: number): number {
  return data?.trade_ideas_deferred ? 0 : normalMs;
}

/**
 * Starts the Today read for the league the user last opened, as soon as the app knows it from device storage, instead of
 * after Home has finished its own /v1/me + saved-leagues round trips and navigated in (those used to run strictly before
 * Today's first request went out). Today's own useQuery then joins the in-flight request. A no-op when the entry is
 * already fresh, and never throws: a failed prefetch just leaves Today to fetch normally.
 */
export async function prefetchLastLeagueDashboard(
  queryClient: QueryClient,
  fetchDashboard: DashboardFetcher,
  leagueId: string | null | undefined,
  lens: ValuationLens | null | undefined,
): Promise<void> {
  // No remembered lens (first launch of this league): skip the warm-up rather than read with a guessed one.
  if (!leagueId || !lens) return;
  try {
    await queryClient.prefetchQuery({
      queryKey: queryKeys.dashboard(leagueId, lens),
      queryFn: () => loadDashboard(queryClient, fetchDashboard, leagueId, lens),
    });
  } catch {
    // Best-effort warm-up only.
  }
}
