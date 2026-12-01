"use client";

import { useParams, useRouter } from "next/navigation";
import { useSearchParams } from "@/lib/useSearchParams";
import { useEffect, useState } from "react";

import { useAuth } from "@/context/AuthContext";
import { useValuationLens } from "@/context/ValuationLensContext";
import { trackFeatureUse } from "@/lib/analytics";
import { api, type WaiversResponse } from "@/lib/api";
import { useSiblingTabPrefetch } from "@/lib/useSiblingTabPrefetch";
import { WaiversContent } from "@/components/WaiversContent";
import { parseWaiverTab } from "@/lib/pageTabs";
import { ErrorState, reloadPage } from "@/components/ErrorState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";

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

  const [waivers, setWaivers] = useState<WaiversResponse | null>(null);
  useSiblingTabPrefetch(leagueId, lens, "waivers", lensReady && waivers !== null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!session) {
      router.replace("/");
      return;
    }
    // Hold the first fetch until the league type is known (see ValuationLensContext), so a redraft
    // league is requested once as Non-Dynasty, not once as Dynasty and again after detection.
    if (!lensReady) return;
    let cancelled = false;

    api
      .getLeagueWaivers(leagueId, lens)
      .then((result) => {
        if (!cancelled) setWaivers(result);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load Waivers.");
      });

    return () => {
      cancelled = true;
    };
  }, [authLoading, session, leagueId, lens, lensReady, router]);

  if (authLoading || (!waivers && !error)) {
    return (
      <LoadingScreen label="Waivers" layout="list" family="team" />
    );
  }

  if (error || !waivers) {
    return (
      <ErrorState message={error || "Could not load Waivers."} onRetry={reloadPage} />
    );
  }

  return <WaiversContent leagueName={leagueName} data={waivers} highlightPlayerId={highlightPlayerId} initialTab={parseWaiverTab(searchParams.get("tab"))} leagueId={leagueId} />;
}
