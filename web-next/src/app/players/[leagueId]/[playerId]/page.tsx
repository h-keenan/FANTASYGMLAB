"use client";

import { useParams } from "next/navigation";
import { useSearchParams } from "@/lib/useSearchParams";
import { useEffect } from "react";

import { useAuth } from "@/context/AuthContext";
import { useValuationLens, type ValuationLens } from "@/context/ValuationLensContext";
import { fetchMissingPlayersById, mergeSearchMatches } from "@/lib/leaguePlayerSearch";
import { api, type LeagueRankingsResponse } from "@/lib/api";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import { ErrorState } from "@/components/ErrorState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { PlayerProfileContent, profileTabFromParam } from "@/components/PlayerProfileContent";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import { useRouter } from "@/lib/useAppRouter";

/**
 * Route for the full Player Profile page (the "PQV parity gap" —
 * PlayerQuickView.tsx's own header doc comment flags mobile's
 * PlayerDetailScreen.tsx's 5 tabs — Stats/Trends/Schedule/Career/Model — as
 * never ported to web-next; coridian_, 2026-10-19: "the pqv on the app has
 * tabs that the site doesnt. Thats a consistency error"). Reached from
 * PlayerQuickView's "Open Full Profile" link, or directly by URL/refresh.
 *
 * GET .../quick-view is league-independent and doesn't return identity
 * (name/team/position/photo/rank — see QuickViewResponse's own docstring in
 * lib/api.ts), so identity is resolved here from this league's own GET
 * .../rankings pool — the same re-resolve-from-the-league's-rankings
 * pattern player-compare/[leagueId]/page.tsx already uses for the same
 * reason, rather than trusting an unverified shape in the URL or inventing
 * a second identity endpoint.
 */
export default function PlayerProfilePage() {
  const params = useParams<{ leagueId: string; playerId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();

  const leagueId = decodeURIComponent(params.leagueId);
  const playerId = decodeURIComponent(params.playerId);
  const leagueName = searchParams.get("name") || UNNAMED_LEAGUE;
  const { lens, lensReady } = useValuationLens(leagueId);

  useEffect(() => {
    if (!authLoading && !session) router.replace("/");
  }, [authLoading, session, router]);

  // Hold the first read until the league type is known, so a redraft league's first paint is not Dynasty values.
  if (authLoading || !session || !lensReady) return <LoadingScreen label="player profile" layout="detail" />;
  return <PlayerProfileLoader leagueId={leagueId} leagueName={leagueName} lens={lens} playerId={playerId} initialTab={profileTabFromParam(searchParams.get("tab"))} />;
}

function PlayerProfileLoader({
  leagueId,
  leagueName,
  lens,
  playerId,
  initialTab,
}: {
  leagueId: string;
  leagueName: string;
  lens: ValuationLens;
  playerId: string;
  initialTab: ReturnType<typeof profileTabFromParam>;
}) {
  // A different player is a different subject (starts over from loading); a new value view is a "read again" that keeps the page.
  const load = useRefreshableLoad<{ lens: ValuationLens; rankings: LeagueRankingsResponse }>(
    async () => {
      const result = await api.getLeagueRankings(leagueId, lens);
      // Exact id lookup: a player ranked below the window still has a profile.
      const extras = await fetchMissingPlayersById(leagueId, lens, [playerId], result.players);
      return { lens, rankings: { ...result, players: mergeSearchMatches(result.players, extras) } };
    },
    `${leagueId}|${playerId}`,
    lens,
    (err) => toUserErrorMessage(err, "Couldn't load this player's profile."),
  );

  if (load.state.status === "loading") return <LoadingScreen label="player profile" layout="detail" />;
  if (load.state.status === "error") return <ErrorState message={load.state.message} onRetry={load.retry} />;

  const player = load.state.data.rankings.players.find((candidate) => candidate.player_id === playerId) ?? null;
  if (!player) {
    return <ErrorState message="That player isn't on the current rankings board for this league." />;
  }

  return (
    <>
      {load.state.refreshFailed ? (
        <div className="px-4 pt-2">
          <RefreshFailedStrip onRetry={load.retry} />
        </div>
      ) : null}
      {/* Keyed by player: his stats, awards and trend never linger under another player's name. */}
      <PlayerProfileContent
        key={player.player_id}
        player={player}
        leagueId={leagueId}
        leagueName={leagueName}
        lens={load.state.data.lens}
        initialTab={initialTab}
      />
    </>
  );
}
