"use client";

import { useParams } from "next/navigation";
import { useSearchParams } from "@/lib/useSearchParams";
import { useEffect } from "react";

import { useAuth } from "@/context/AuthContext";
import { useValuationLens, type ValuationLens } from "@/context/ValuationLensContext";
import { api, type LeagueRankingsResponse } from "@/lib/api";
import { fetchMissingPlayersById, mergeSearchMatches } from "@/lib/leaguePlayerSearch";
import { PlayerCompareContent } from "@/components/PlayerCompareContent";
import { EmptyState } from "@/components/EmptyState";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import { ErrorState } from "@/components/ErrorState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import { useRouter } from "@/lib/useAppRouter";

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

  useEffect(() => {
    if (!authLoading && !session) router.replace("/");
  }, [authLoading, session, router]);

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
  if (authLoading || !session || !lensReady) return <LoadingScreen label="Player Compare" layout="detail" wide />;
  return <PlayerCompareLoader leagueId={leagueId} leagueName={leagueName} lens={lens} playerAId={playerAId} playerBId={playerBId} />;
}

function PlayerCompareLoader({
  leagueId,
  leagueName,
  lens,
  playerAId,
  playerBId,
}: {
  leagueId: string;
  leagueName: string;
  lens: ValuationLens;
  playerAId: string;
  playerBId: string;
}) {
  // The league is the subject; a new value view or a new pair is a "read again", so the comparison stays on screen while the new
  // values load. The pool carries the lens it was read under, and the comparison re-reads its two players from it by id.
  const load = useRefreshableLoad<{ lens: ValuationLens; rankings: LeagueRankingsResponse }>(
    async () => {
      const result = await api.getLeagueRankings(leagueId, lens);
      const extras = await fetchMissingPlayersById(leagueId, lens, [playerAId, playerBId], result.players);
      return { lens, rankings: { ...result, players: mergeSearchMatches(result.players, extras) } };
    },
    leagueId,
    `${lens}|${playerAId}|${playerBId}`,
    (err) => toUserErrorMessage(err, "Couldn't load Player Compare."),
  );

  if (load.state.status === "loading") return <LoadingScreen label="Player Compare" layout="detail" wide />;
  if (load.state.status === "error") return <ErrorState message={load.state.message} onRetry={load.retry} />;

  const { rankings } = load.state.data;
  const playerA = rankings.players.find((p) => p.player_id === playerAId) ?? null;
  if (!playerA) {
    return <ErrorState message="That player isn't on the current rankings board." />;
  }

  const initialPlayerB = playerBId ? (rankings.players.find((p) => p.player_id === playerBId) ?? null) : null;

  return (
    <>
      {load.state.refreshFailed ? (
        <div className="px-4 pt-2">
          <RefreshFailedStrip onRetry={load.retry} />
        </div>
      ) : null}
      <PlayerCompareContent leagueId={leagueId} leagueName={leagueName} playerA={playerA} initialPlayerB={initialPlayerB} pool={rankings.players} lens={load.state.data.lens} />
    </>
  );
}
