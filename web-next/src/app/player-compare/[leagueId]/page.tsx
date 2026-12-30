"use client";

import { useParams, useRouter } from "next/navigation";
import { useSearchParams } from "@/lib/useSearchParams";
import { useEffect, useState } from "react";

import { useAuth } from "@/context/AuthContext";
import { useValuationLens } from "@/context/ValuationLensContext";
import { api, type LeagueRankingsResponse } from "@/lib/api";
import { fetchMissingPlayersById, mergeSearchMatches } from "@/lib/leaguePlayerSearch";
import { PlayerCompareContent } from "@/components/PlayerCompareContent";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState, reloadPage } from "@/components/ErrorState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";

/**
 * Route for Player Compare (Revision 12). Takes both player IDs as query
 * params (`a` required, `b` optional — omitting it shows the same opponent
 * picker app.py/mobile show) rather than a path segment, since a comparison
 * isn't a single addressable resource the way a league is — this mirrors
 * how mobile's PlayerCompareScreen takes its base `player` object via route
 * params from wherever the user triggered "Compare" (currently any link
 * into this page), re-resolved here from the league's own rankings pool
 * rather than trusting an unverified object shape in the URL. Ids are
 * resolved by exact lookup over the whole pool too, so a player ranked below
 * the rankings window still opens.
 */
export default function PlayerComparePage() {
  const params = useParams<{ leagueId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();

  const leagueId = decodeURIComponent(params.leagueId);
  const leagueName = searchParams.get("name") || UNNAMED_LEAGUE;
  const playerAId = searchParams.get("a") || "";
  const playerBId = searchParams.get("b") || "";

  const { lens, lensReady } = useValuationLens(leagueId);
  const [rankings, setRankings] = useState<LeagueRankingsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (authLoading) return;
    if (!session) {
      router.replace("/");
      return;
    }
    if (!playerAId || !lensReady) return;
    let cancelled = false;

    api
      .getLeagueRankings(leagueId, lens)
      .then(async (result) => {
        const extras = await fetchMissingPlayersById(leagueId, lens, [playerAId, playerBId], result.players);
        if (!cancelled) setRankings({ ...result, players: mergeSearchMatches(result.players, extras) });
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load Player Compare.");
      });

    return () => {
      cancelled = true;
    };
  }, [authLoading, session, leagueId, lens, lensReady, playerAId, playerBId, router]);

  if (!playerAId) {
    return (
      <main className="flex-1 flex flex-col px-4 py-3 max-w-3xl w-full mx-auto">
        <EmptyState
          title="No player selected to compare"
          subtitle="Pick a player from the list, then tap Compare."
          actionLabel="Browse players"
          onAction={() => router.push(`/players/${encodeURIComponent(leagueId)}`)}
        />
      </main>
    );
  }

  if (authLoading || (!rankings && !error)) {
    return (
      <LoadingScreen label="Player Compare" layout="detail" />
    );
  }

  if (error || !rankings) {
    return (
      <ErrorState message={error || "Could not load Player Compare."} onRetry={reloadPage} />
    );
  }

  const playerA = rankings.players.find((p) => p.player_id === playerAId) ?? null;
  if (!playerA) {
    return (
      <ErrorState message="That player isn't on the current rankings board." />
    );
  }

  const initialPlayerB = playerBId ? (rankings.players.find((p) => p.player_id === playerBId) ?? null) : null;

  return (
    <PlayerCompareContent leagueId={leagueId} leagueName={leagueName} playerA={playerA} initialPlayerB={initialPlayerB} pool={rankings.players} lens={lens} />
  );
}
