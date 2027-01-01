"use client";

import { useEffect, useMemo, useState } from "react";

import { ErrorState } from "@/components/ErrorState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { NflGamesContent } from "@/components/NflGamesContent";
import { useAuth } from "@/context/AuthContext";
import { gameViews } from "@/lib/deskView";
import { sendSignedOutVisitorToSignIn } from "@/lib/landingEntry";
import { loadData } from "@/lib/loadState";
import { useDeskLive } from "@/lib/useDeskLive";
import { useRouter } from "@/lib/useAppRouter";

/** This week's NFL games (the phone app's games list): GET /v1/desk/live, each game a link to its own page. */
export default function NflGamesPage() {
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();
  useEffect(() => {
    if (!authLoading && !session) sendSignedOutVisitorToSignIn(router);
  }, [authLoading, session, router]);

  const feed = useDeskLive(!authLoading && Boolean(session));
  const live = loadData(feed.state);
  // Kickoff times read against the moment the page opened (a day boundary passing while it is open is not worth a re-render).
  const [now] = useState(() => Date.now());
  const games = useMemo(() => (live ? gameViews(live, null, now) : []), [live, now]);

  if (authLoading || !session || feed.state.status === "loading") return <LoadingScreen label="NFL games" layout="list" app />;
  if (feed.state.status === "error" || !live) {
    return <ErrorState message={feed.state.status === "error" ? feed.state.message : "Could not load the games."} onRetry={feed.retry} />;
  }
  return <NflGamesContent games={games} week={live.week} message={live.message} refreshFailed={feed.state.refreshFailed} onRefresh={feed.retry} />;
}
