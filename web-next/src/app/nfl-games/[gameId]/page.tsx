"use client";

import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { NflGameContent, type NflGameHeader } from "@/components/NflGameContent";
import { useAuth } from "@/context/AuthContext";
import { gameViews, keyPlayersGameId } from "@/lib/deskView";
import { keyPlayersPlan, startersLeagues } from "@/lib/gameKeyPlayers";
import { sendSignedOutVisitorToSignIn } from "@/lib/landingEntry";
import { loadData } from "@/lib/loadState";
import { NFL_GAMES_PATH, findGameView, parseGameRef } from "@/lib/nflGames";
import { useDeskLive } from "@/lib/useDeskLive";
import { useGameKeyPlayers } from "@/lib/useGameKeyPlayers";
import { useRouter } from "@/lib/useAppRouter";

/** One NFL game: the score, which of your players are in it and the key players of both teams (the phone app's game page). */
export default function NflGamePage() {
  const params = useParams<{ gameId: string }>();
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();
  const ref = useMemo(() => parseGameRef(params.gameId), [params.gameId]);
  useEffect(() => {
    if (!authLoading && !session) sendSignedOutVisitorToSignIn(router);
  }, [authLoading, session, router]);

  const feed = useDeskLive(!authLoading && Boolean(session) && ref !== null);
  const live = loadData(feed.state);
  const [now] = useState(() => Date.now());
  const found = useMemo(() => (live && ref ? findGameView(gameViews(live, null, now), ref) : null), [live, ref, now]);
  // Only a real server id can be read; a made-up one sends nothing and the section stays hidden.
  const keyId = keyPlayersGameId(found?.id) ?? keyPlayersGameId(ref?.id);
  const keys = useGameKeyPlayers(live ? keyId : null, found?.game.state ?? undefined);
  const starters = found?.game.your_starters;
  const yoursIds = useMemo(() => new Set((starters ?? []).map((s) => s.player_id)), [starters]);
  const plan = keyPlayersPlan({ data: keys.data, pending: keys.pending, error: keys.error, yoursIds, yourLeagues: startersLeagues(starters ?? []) });

  const backToGames = () => router.push(NFL_GAMES_PATH);
  if (!ref) {
    return (
      <main className="page-shell page-shell-app">
        <EmptyState title="We can't find that game" subtitle="The link may be out of date." actionLabel="See this week's games" onAction={backToGames} />
      </main>
    );
  }
  if (authLoading || !session || feed.state.status === "loading") return <LoadingScreen label="NFL game" layout="detail" app />;
  if (feed.state.status === "error" || !live) {
    return <ErrorState message={feed.state.status === "error" ? feed.state.message : "This game didn't load."} onRetry={feed.retry} />;
  }
  if (!found && !keyId) {
    return (
      <main className="page-shell page-shell-app">
        <EmptyState title="This game is not on this week's schedule" subtitle="It may be from another week." actionLabel="See this week's games" onAction={backToGames} />
      </main>
    );
  }
  const header: NflGameHeader = found
    ? { away: found.away, home: found.home, awayScore: found.awayScore, homeScore: found.homeScore, status: found.status, live: found.live }
    : { away: ref.away, home: ref.home, awayScore: null, homeScore: null, status: null, live: false };
  return (
    <NflGameContent
      header={header}
      starters={starters}
      plan={plan}
      onRetryKeyPlayers={keys.retry}
      refreshFailed={feed.state.refreshFailed}
      onRefresh={feed.retry}
    />
  );
}
