"use client";

import { useParams } from "next/navigation";
import { useSearchParams } from "@/lib/useSearchParams";
import { useEffect } from "react";

import { useAuth } from "@/context/AuthContext";
import { useValuationLens } from "@/context/ValuationLensContext";
import { trackFeatureUse } from "@/lib/analytics";
import { api, type WaiversResponse } from "@/lib/api";
import { useSiblingTabPrefetch } from "@/lib/useSiblingTabPrefetch";
import { WaiversContent } from "@/components/WaiversContent";
import { parseWaiverTab } from "@/lib/pageTabs";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import { ErrorState } from "@/components/ErrorState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import { useRouter } from "@/lib/useAppRouter";
import type { ValuationLens } from "@/lib/valuationLens";

export default function WaiversPage() {
  const params = useParams<{ leagueId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();

  const leagueId = decodeURIComponent(params.leagueId);
  const leagueName = searchParams.get("name") || UNNAMED_LEAGUE;
  // Recommendation-compliance audit, Check 3 — a GM Plan/Dashboard waiver
  // tile's CTA now threads the specific player it's about through here (see
  // gamePlanTileHref) instead of landing on this generic board with no way
  // to tell which free agent the tile meant.
  const highlightPlayerId = searchParams.get("playerId") || undefined;
  const { lens, lensReady } = useValuationLens(leagueId);

  useEffect(() => {
    if (!session) return;
    trackFeatureUse("waivers_opened", { leagueId });
  }, [session, leagueId]);

  useEffect(() => {
    if (!authLoading && !session) router.replace("/");
  }, [authLoading, session, router]);

  // Hold the first fetch until the league type is known (see ValuationLensContext), so a redraft
  // league is requested once as Non-Dynasty, not once as Dynasty and again after detection.
  if (authLoading || !session || !lensReady) {
    return <LoadingScreen label="Waivers" layout="list" family="team" wide />;
  }
  return (
    <WaiversLoader
      leagueId={leagueId}
      leagueName={leagueName}
      lens={lens}
      highlightPlayerId={highlightPlayerId}
      initialTab={parseWaiverTab(searchParams.get("tab"))}
    />
  );
}

/** One read per league and lens: a later success clears an earlier failure, and Retry reads again in place. */
function WaiversLoader({ leagueId, leagueName, lens, highlightPlayerId, initialTab }: { leagueId: string; leagueName: string; lens: ValuationLens; highlightPlayerId?: string; initialTab?: ReturnType<typeof parseWaiverTab> }) {
  const { state, retry } = useRefreshableLoad<WaiversResponse>(
    (signal) => api.getLeagueWaivers(leagueId, lens, undefined, signal),
    `${leagueId}|${lens}`,
    0,
    "Couldn't load Waivers.",
  );
  useSiblingTabPrefetch(leagueId, lens, "waivers", state.status === "ready");
  if (state.status === "loading") return <LoadingScreen label="Waivers" layout="list" family="team" wide />;
  if (state.status === "error") return <ErrorState message={state.message} onRetry={retry} />;
  return <WaiversContent leagueName={leagueName} data={state.data} highlightPlayerId={highlightPlayerId} initialTab={initialTab} leagueId={leagueId} lens={lens} />;
}
