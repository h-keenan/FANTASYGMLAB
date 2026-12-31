"use client";

import { useParams } from "next/navigation";
import { useSearchParams } from "@/lib/useSearchParams";
import { useEffect } from "react";

import { useAuth } from "@/context/AuthContext";
import { useValuationLens, type ValuationLens } from "@/context/ValuationLensContext";
import { api, type MyTeamResponse } from "@/lib/api";
import { TradeFinderContent } from "@/components/TradeFinderContent";
import { ErrorState } from "@/components/ErrorState";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { LoadingScreen } from "@/components/LoadingScreen";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import { useRouter } from "@/lib/useAppRouter";

export default function TradeFinderPage() {
  const params = useParams<{ leagueId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();

  const leagueId = decodeURIComponent(params.leagueId);
  const leagueName = searchParams.get("name") || UNNAMED_LEAGUE;
  // "Find trades" from Player Quick View / Player Profile.
  const initialPlayerId = searchParams.get("playerId") || undefined;
  const { lens, lensReady } = useValuationLens(leagueId);

  useEffect(() => {
    if (!authLoading && !session) router.replace("/");
  }, [authLoading, session, router]);

  // Hold the first fetch until the league type is known (see ValuationLensContext), so a redraft
  // league is requested once as Non-Dynasty, not once as Dynasty and again after detection.
  if (authLoading || !session || !lensReady) {
    return <LoadingScreen label="Trade Finder" layout="cards" family="trades" wide />;
  }
  return <TradeFinderLoader leagueId={leagueId} leagueName={leagueName} lens={lens} initialPlayerId={initialPlayerId} />;
}

function TradeFinderLoader({ leagueId, leagueName, lens, initialPlayerId }: { leagueId: string; leagueName: string; lens: ValuationLens; initialPlayerId?: string }) {
  // The league is the subject and the lens a "read again": the roster stays on screen while the new values load, and it carries the
  // lens it was read under, so the search below never mixes one lens's values with another's.
  const load = useRefreshableLoad<{ lens: ValuationLens; myTeam: MyTeamResponse }>(
    async (signal) => ({ lens, myTeam: await api.getMyTeam(leagueId, lens, signal) }),
    leagueId,
    lens,
    (err) => toUserErrorMessage(err, "Couldn't load Trade Finder."),
  );
  if (load.state.status === "loading") return <LoadingScreen label="Trade Finder" layout="cards" family="trades" wide />;
  if (load.state.status === "error") return <ErrorState message={load.state.message} onRetry={load.retry} />;
  return (
    <TradeFinderContent
      leagueId={leagueId}
      leagueName={leagueName}
      myTeam={load.state.data.myTeam}
      lens={load.state.data.lens}
      initialPlayerId={initialPlayerId}
      refreshNotice={load.state.refreshFailed ? <RefreshFailedStrip onRetry={load.retry} /> : null}
    />
  );
}
