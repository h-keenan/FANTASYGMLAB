"use client";

import { sendSignedOutVisitorToSignIn } from "@/lib/landingEntry";
import { useParams } from "next/navigation";
import { useSearchParams } from "@/lib/useSearchParams";
import { useEffect } from "react";

import { useAuth } from "@/context/AuthContext";
import { useValuationLens } from "@/context/ValuationLensContext";
import { api, type LeagueTeamRankingsResponse } from "@/lib/api";
import { LeagueRankingsContent } from "@/components/LeagueRankingsContent";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import { ErrorState } from "@/components/ErrorState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { SettleGate } from "@/components/SettleGate";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import { useRouter } from "@/lib/useAppRouter";

export default function LeagueRankingsPage() {
  const params = useParams<{ leagueId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();

  const leagueId = decodeURIComponent(params.leagueId);
  const leagueName = searchParams.get("name") || UNNAMED_LEAGUE;
  const { lens, lensReady } = useValuationLens(leagueId);

  useEffect(() => {
    if (!authLoading && !session) sendSignedOutVisitorToSignIn(router);
  }, [authLoading, session, router]);

  // Hold the first fetch until the league type is known (see ValuationLensContext), so a redraft
  // league is requested once as Non-Dynasty, not once as Dynasty and again after detection.
  if (authLoading || !session || !lensReady) {
    return <LoadingScreen label="League Rankings" layout="list" family="league" wide />;
  }
  return <RankingsLoader leagueId={leagueId} leagueName={leagueName} lens={lens} />;
}

function RankingsLoader({ leagueId, leagueName, lens }: { leagueId: string; leagueName: string; lens: string }) {
  const rankings = useRefreshableLoad<LeagueTeamRankingsResponse>(
    (signal) => api.getTeamRankings(leagueId, lens, signal),
    `${leagueId}|${lens}`,
    0,
    "Couldn't load League Rankings.",
  );
  // Only powers the "You" highlight: a failed lookup never blocks the page, but it says so and can be retried.
  const mine = useRefreshableLoad<string>(
    async (signal) => {
      const result = await api.getMyRoster(leagueId, signal);
      // No roster in the answer is a real "not linked yet", not a failure: nothing to highlight, nothing to retry.
      return result.roster ? String((result.roster as { roster_id?: unknown }).roster_id ?? "") : "";
    },
    leagueId,
    0,
    "Couldn't find your team.",
  );
  if (rankings.state.status === "loading") return <LoadingScreen label="League Rankings" layout="list" family="league" wide />;
  if (rankings.state.status === "error") return <ErrorState message={rankings.state.message} onRetry={rankings.retry} />;
  // Your team decides whether "Your standing" sits above Top 3, so the page waits for that answer (or the short deadline) and then shows once.
  return (
    <SettleGate ownAnswered={mine.state.status !== "loading"} skeleton={<LoadingScreen label="League Rankings" layout="list" family="league" wide />}>
      <LeagueRankingsContent
        leagueId={leagueId}
        leagueName={leagueName}
        data={rankings.state.data}
        lens={lens}
        myRosterId={mine.state.status === "ready" ? mine.state.data : ""}
        onRetryMyRoster={mine.state.status === "error" ? mine.retry : undefined}
        myRosterPending={mine.state.status === "loading"}
      />
    </SettleGate>
  );
}
