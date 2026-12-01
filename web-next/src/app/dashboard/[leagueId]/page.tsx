"use client";

import { useParams, useRouter } from "next/navigation";
import { useSearchParams } from "@/lib/useSearchParams";
import { useEffect, useState } from "react";

import { useAuth } from "@/context/AuthContext";
import { KeyedByLens, useValuationLens } from "@/context/ValuationLensContext";
import type { TeamStatusPrefetch } from "@/lib/useTeamStatusData";
import { api, type DashboardResponse, type LeagueTeamRankingsResponse } from "@/lib/api";
import { useSiblingTabPrefetch } from "@/lib/useSiblingTabPrefetch";
import { DashboardContent } from "@/components/DashboardContent";
import { ErrorState } from "@/components/ErrorState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { SkeletonModule, SkeletonRegion, SkeletonStatusHeader } from "@/components/Skeleton";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import { clearLastLeague, writeLastLeague } from "@/lib/lastLeagueHint";

export default function DashboardPage() {
  const params = useParams<{ leagueId: string }>();
  return (
    <KeyedByLens leagueId={decodeURIComponent(params.leagueId)}>
      <DashboardPageBody />
    </KeyedByLens>
  );
}

function DashboardPageBody() {
  const params = useParams<{ leagueId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();

  const leagueId = decodeURIComponent(params.leagueId);
  const leagueName = searchParams.get("name") || UNNAMED_LEAGUE;
  const { lens, lensReady } = useValuationLens(leagueId);
  // The effect below needs to know WHO is signed in, not which session object: the lazy auth client replaces the object (same
  // user, same token) when it loads on idle, and keying the fetches on the object re-sent the whole first-paint set a second
  // time once the first answers had already landed (api.ts reads the token itself, per request).
  const signedIn = Boolean(session);
  const userId = session?.user?.id;

  const [data, setData] = useState<DashboardResponse | null>(null);
  useSiblingTabPrefetch(leagueId, lens, "dashboard", lensReady && data !== null);
  // League Pulse's source, started in the same tick as the Dashboard request
  // (it used to start only after the Dashboard rendered, a full round trip
  // later). Handed down as a promise so the tile renders whenever it lands.
  const [teamRankings, setTeamRankings] = useState<Promise<LeagueTeamRankingsResponse> | null>(null);
  const [prefetch, setPrefetch] = useState<TeamStatusPrefetch | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Bumped by the "Try again" button below — included in the fetch effect's
  // deps so a retry re-runs it without a full page reload (see
  // ErrorState.tsx for why this exists: a backgrounded-Safari timeout
  // previously left no way back except reloading the whole page).
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    if (authLoading) return;
    if (!signedIn) {
      router.replace("/");
      return;
    }
    // The first fetch does NOT wait for lens detection (a cold first visit used to idle a whole round trip, and a cold
    // /leagues/{id}, before anything left): it goes out with the current lens at once. A Dynasty league (the common case)
    // keeps that lens and the data stands; a redraft league flips the lens, KeyedByLens remounts this body, and the page
    // fetches again. The skeleton below holds until `lensReady`, so speculative data never paints on the wrong lens.
    let cancelled = false;
    // Remember this league for the next cold start (landing redirect + early fetch); cleared below if it fails to load.
    if (userId) writeLastLeague(userId, leagueId, new URLSearchParams(window.location.search).get("name") ?? "");
    const rankings = api.getTeamRankings(leagueId, lens);
    rankings.catch(() => {
      /* the tile renders nothing on failure; avoid an unhandled rejection */
    });
    // Handed down right away so League Pulse can paint while the (slower)
    // Dashboard request is still running.
    // The hero's two other reads leave in the same tick too, so the whole
    // above-the-fold set is in flight at once instead of after the Dashboard.
    const matchup = api.getLeagueMatchup(leagueId, lens);
    const needs = api.getMyTeamNeeds(leagueId, lens);
    matchup.catch(() => {});
    needs.catch(() => {});
    void Promise.resolve().then(() => {
      if (cancelled) return;
      setTeamRankings(rankings);
      setPrefetch({ matchup, needs });
    });
    // Progressive load: the first call skips the trade-idea search so the
    // page paints sooner; the second (started only once the first lands, so
    // the two never compete for the server) fills in the trade tile.
    const loadFull = () =>
      api
        .getDashboard(leagueId, lens)
        .then((result) => {
          if (!cancelled) {
            setData(result);
            setError(null);
          }
        });
    api
      .getDashboard(leagueId, lens, { deferTradeIdeas: true })
      .then((result) => {
        if (cancelled) return;
        if (!result.trade_ideas_deferred) {
          setData(result);
          setError(null);
          return;
        }
        // Always paint the first pass: the trade rows keep their reserved
        // skeleton (TodayModule/DashboardBlocks key off trade_ideas_deferred)
        // and the "all quiet" state is suppressed while the trade check is
        // pending, so nothing flashes. Waiting for the full call used to leave
        // a blank skeleton for the whole trade-idea search.
        const painted = true;
        setData(result);
        setError(null);
        return loadFull().catch((err) => {
          // Keep an already-painted first pass if the follow-up fails.
          if (!cancelled && !painted) setError(err instanceof Error ? err.message : "Could not load Today.");
        });
      })
      .catch((err) => {
        if (!cancelled) clearLastLeague(leagueId);
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not load Today.");
      });
    return () => {
      cancelled = true;
    };
  }, [authLoading, signedIn, userId, leagueId, lens, router, retryToken]);

  if (authLoading) {
    return <LoadingScreen label="Today" layout="dashboard" />;
  }

  if ((!data && !error) || !lensReady) {
    // Show what is ready first: the page frame with height-reserving
    // skeletons, and League Pulse as soon as its own request lands, instead
    // of a splash until the slowest request finishes.
    return (
      <main className="page-shell page-shell-app" aria-busy="true">
        <h1 className="sr-only">{leagueName}</h1>
        {/* Same shape and order as the loaded page (status header, then compact modules) so nothing jumps when the data lands. */}
        <SkeletonRegion label="Today" className="flex flex-col gap-[var(--page-gap)]">
          <SkeletonStatusHeader />
          <SkeletonModule />
          <SkeletonModule />
          <SkeletonModule />
        </SkeletonRegion>
      </main>
    );
  }

  if (error || !data) {
    return (
      <ErrorState
        message={error || "Could not load Today."}
        onRetry={() => {
          setError(null);
          setRetryToken((token) => token + 1);
        }}
      />
    );
  }

  return (
    <DashboardContent
      leagueId={leagueId}
      leagueName={leagueName}
      data={data}
      teamRankings={teamRankings ?? undefined}
      prefetch={prefetch ?? undefined}
      lens={lens}
      userId={session?.user?.id}
      accountCreatedAt={session?.user?.created_at}
    />
  );
}
