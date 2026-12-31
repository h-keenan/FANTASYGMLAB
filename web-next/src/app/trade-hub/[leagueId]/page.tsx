"use client";

import { useParams } from "next/navigation";
import { useSearchParams } from "@/lib/useSearchParams";
import { useEffect } from "react";

import { useAuth } from "@/context/AuthContext";
import { useValuationLens, type ValuationLens } from "@/context/ValuationLensContext";
import { trackFeatureUse } from "@/lib/analytics";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import { api, type TradeHubResponse } from "@/lib/api";
import { TradeHubContent } from "@/components/TradeHubContent";
import { ErrorState } from "@/components/ErrorState";
import { TradeHubSkeleton } from "@/components/TradeHubFilters";
import { TradesTabBar } from "@/components/TradesTabBar";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import { isEspnLeagueId } from "@/lib/leaguePlatform";
import { useRouter } from "@/lib/useAppRouter";

export default function TradeHubPage() {
  const params = useParams<{ leagueId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();

  const leagueId = decodeURIComponent(params.leagueId);
  const leagueName = searchParams.get("name") || UNNAMED_LEAGUE;
  // Recommendation-compliance audit, Check 3 — a GM Plan/Dashboard trade
  // tile's CTA now threads the headline idea's receive-side player through
  // here (see gamePlanTileHref/resolveGamePlanTargetPlayerId) instead of
  // landing on this generic board with no way to tell which idea it meant.
  const highlightPlayerId = searchParams.get("playerId") || undefined;
  const { lens, lensReady } = useValuationLens(leagueId);

  useEffect(() => {
    if (!session) return;
    trackFeatureUse("trade_hub_opened", { leagueId });
    // Deliberately NOT depending on `lens` -- a lens change re-renders this
    // page but isn't a new "open" of Trade Hub, and `once_key` (leagueId)
    // already dedupes a genuine remount for the same league anyway.
  }, [session, leagueId]);

  useEffect(() => {
    if (!authLoading && !session) router.replace("/");
  }, [authLoading, session, router]);

  // First fetch waits only for the league type, so a redraft league is requested once (as Non-Dynasty), not once as Dynasty and again.
  if (authLoading || !session || !lensReady) {
    return (
      <main className="page-shell page-shell-desk">
        <TradesTabBar leagueId={leagueId} leagueName={leagueName} active="trade_hub" />
        <TradeHubSkeleton />
      </main>
    );
  }
  return <TradeHubLoader leagueId={leagueId} leagueName={leagueName} lens={lens} highlightPlayerId={highlightPlayerId} />;
}

function TradeHubLoader({ leagueId, leagueName, lens, highlightPlayerId }: { leagueId: string; leagueName: string; lens: ValuationLens; highlightPlayerId?: string }) {
  // Recommendation-compliance audit finding: this page used to hardcode "retool" regardless of the caller's declared Team
  // Situation. The strategy now comes from the declared stance, but the server resolves it (strategy=auto, the same mapping
  // GET .../team-stance returns), so the idea request no longer waits for a stance round trip first. A server that predates "auto"
  // echoes it back unresolved; that case falls back to the old stance-then-ideas sequence.
  // The league is the subject and the lens a "read again": the board stays on screen while the new one loads, stamped with the
  // lens it was made under (its share cards and sections ask for that lens, never the live one).
  const load = useRefreshableLoad<{ lens: ValuationLens; hub: TradeHubResponse }>(
    async (signal) => {
      // The 3-team ideas and Buy low / Sell high sections mount only after the hub renders and then fetch; start both now so
      // they run beside the hub request (coalesced + briefly reused by lib/requestCache.ts) instead of after it.
      if (!isEspnLeagueId(leagueId)) void api.getMultiTeamTradeIdeas(leagueId, lens).catch(() => undefined);
      void api.getPlayerValueSignals().catch(() => undefined);
      let hub = await api.getTradeHub(leagueId, "auto", lens);
      if (hub.team_strategy === "auto") {
        const stance = await api.getTeamStance(leagueId).catch(() => null);
        hub = await api.getTradeHub(leagueId, stance?.strategy || "retool", lens);
      }
      if (signal.aborted) throw new Error("aborted");
      return { lens, hub };
    },
    leagueId,
    lens,
    (err) => toUserErrorMessage(err, "Couldn't load Trade Hub."),
  );

  if (load.state.status === "loading") {
    return (
      <main className="page-shell page-shell-desk">
        <TradesTabBar leagueId={leagueId} leagueName={leagueName} active="trade_hub" />
        <TradeHubSkeleton />
      </main>
    );
  }
  if (load.state.status === "error") return <ErrorState message={load.state.message} onRetry={load.retry} />;
  return (
    <TradeHubContent
        leagueId={leagueId}
        leagueName={leagueName}
        data={load.state.data.hub}
        lens={load.state.data.lens}
        highlightPlayerId={highlightPlayerId}
        refreshNotice={load.state.refreshFailed ? <RefreshFailedStrip onRetry={load.retry} /> : null}
      />
  );
}
