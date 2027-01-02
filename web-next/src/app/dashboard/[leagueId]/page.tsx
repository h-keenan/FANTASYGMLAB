"use client";

import { useParams } from "next/navigation";
import { useSearchParams } from "@/lib/useSearchParams";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useAuth } from "@/context/AuthContext";
import { KeyedByLens, useValuationLens } from "@/context/ValuationLensContext";
import type { TeamStatusPrefetch } from "@/lib/useTeamStatusData";
import { api, type DashboardResponse, type LeagueTeamRankingsResponse } from "@/lib/api";
import { useSiblingTabPrefetch } from "@/lib/useSiblingTabPrefetch";
import { useAfterFullDashboard } from "@/lib/useAfterFullDashboard";
import { DashboardContent } from "@/components/DashboardContent";
import { ErrorState } from "@/components/ErrorState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { SkeletonModule, SkeletonRegion, SkeletonStatusHeader } from "@/components/Skeleton";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import { clearLastLeague, writeLastLeague } from "@/lib/lastLeagueHint";
import { peekStoredSession } from "@/lib/supabase";
import { clearTodaySnapshot, readTodaySnapshot, writeTodaySnapshot, type TodaySnapshot } from "@/lib/todaySnapshot";
import { ApiError } from "@/lib/api";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { TodayUpdatingPill } from "@/components/TodayUpdatingPill";
import { OFFLINE_SNAPSHOT_MAX_AGE_MS, setTodayShownAt } from "@/lib/offlineToday";
import { useOnline } from "@/lib/useOnline";
import { useRouter } from "@/lib/useAppRouter";
import { usableCheck, type SettingsCheck } from "@/lib/leagueSettingsCheck";
import { isEspnLeagueId } from "@/lib/leaguePlatform";

/** The longest Today waits for the settings check before it paints without it. */
const SETTINGS_WAIT_MS = 2500;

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
  const { lens, lensReady, redetect } = useValuationLens(leagueId);
  // The effect below needs to know WHO is signed in, not which session object: the lazy auth client replaces the object (same
  // user, same token) when it loads on idle, and keying the fetches on the object re-sent the whole first-paint set a second
  // time once the first answers had already landed (api.ts reads the token itself, per request).
  const signedIn = Boolean(session);
  const userId = session?.user?.id;

  const [data, setData] = useState<DashboardResponse | null>(null);
  // Last-known Today from this device (lib/todaySnapshot.ts), painted at hydration while the live reads are in flight.
  // `refreshFailed`: the live refresh could not reach the server, so the last-known view stays up and says so.
  const [lastKnown, setLastKnown] = useState<TodaySnapshot | null>(null);
  const [refreshFailed, setRefreshFailed] = useState(false);
  // The second (full) pass failed: Today stays on the first pass, and the trades row says so instead of "Looking" forever.
  const [tradeIdeasFailed, setTradeIdeasFailed] = useState(false);
  // Mirrors "a last-known view is on screen" for the fetch callbacks below (state would lag a render behind them).
  const lastKnownShownRef = useRef(false);
  useLayoutEffect(() => {
    // Not gated on lens detection: the entry is keyed by lens, and the skeleton below still holds until the lens is ready.
    const uid = userId ?? peekStoredSession()?.user?.id;
    // Offline the stored copy is the whole screen, so it may be older than the online placeholder limit.
    const snap = readTodaySnapshot(uid, leagueId, lens, Date.now(), navigator.onLine ? undefined : OFFLINE_SNAPSHOT_MAX_AGE_MS);
    if (!snap) return;
    /* One read of this device's storage after hydration (SSR cannot see it); the layout effect runs before the first paint. */
    /* eslint-disable react-hooks/set-state-in-effect */
    lastKnownShownRef.current = true;
    setTodayShownAt(snap.at);
    setLastKnown(snap);
    setData((current) => current ?? snap.dashboard);
    /* eslint-enable react-hooks/set-state-in-effect */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leagueId, lens]);
  // One gate for everything below the fold (guillotine, waivers, alerts, season odds, sibling-tab prefetch): closed until the
  // FULL dashboard pass has settled (success or error), or 8 s after the first pass painted. See lib/afterFullDashboard.ts.
  const { open: belowFoldOpen, arm: armBelowFold, settle: settleBelowFold } = useAfterFullDashboard(`${leagueId}|${lens}`);
  useSiblingTabPrefetch(leagueId, lens, "dashboard", lensReady && data !== null && belowFoldOpen);
  // League Pulse's source, started in the same tick as the Dashboard request
  // (it used to start only after the Dashboard rendered, a full round trip
  // later). Handed down as a promise so the tile renders whenever it lands.
  const [teamRankings, setTeamRankings] = useState<Promise<LeagueTeamRankingsResponse> | null>(null);
  const [prefetch, setPrefetch] = useState<TeamStatusPrefetch | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The one-time "Check your league settings" read, started with the page's other reads. Today waits for it (at most
  // SETTINGS_WAIT_MS) so the card is there with the rest of the page and never pushes it down seconds later. An older server
  // (404) or a failed read means no card. Only an imported league can have a guessed setting: a Sleeper league never asks or waits.
  const [settings, setSettings] = useState<{ leagueId: string; check: SettingsCheck | null } | null>(null);
  const mayAskSettings = isEspnLeagueId(leagueId);
  const settingsSettled = !mayAskSettings || settings?.leagueId === leagueId;
  // Bumped by the "Try again" button below — included in the fetch effect's
  // deps so a retry re-runs it without a full page reload (see
  // ErrorState.tsx for why this exists: a backgrounded-Safari timeout
  // previously left no way back except reloading the whole page).
  const [retryToken, setRetryToken] = useState(0);
  const online = useOnline();
  // The age line in the shared OfflineBanner belongs to this page's data: gone when the page is.
  useEffect(() => () => setTodayShownAt(null), []);
  // A refresh that failed while offline runs again by itself when the connection returns.
  useEffect(() => {
    if (online && refreshFailed) {
      const retry = setTimeout(() => {
        setRefreshFailed(false);
        setRetryToken((token) => token + 1);
      }, 0);
      return () => clearTimeout(retry);
    }
    return undefined;
  }, [online, refreshFailed]);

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
    rankings.then((value) => writeTodaySnapshot(userId, leagueId, lens, { rankings: value })).catch(() => {
      /* the tile renders nothing on failure; avoid an unhandled rejection */
    });
    // Handed down right away so League Pulse can paint while the (slower)
    // Dashboard request is still running.
    // The hero's two other reads leave in the same tick too, so the whole
    // above-the-fold set is in flight at once instead of after the Dashboard.
    const matchup = api.getLeagueMatchup(leagueId, lens);
    const needs = api.getMyTeamNeeds(leagueId, lens);
    matchup.then((value) => writeTodaySnapshot(userId, leagueId, lens, { matchup: value })).catch(() => {});
    needs.then((value) => writeTodaySnapshot(userId, leagueId, lens, { needs: value })).catch(() => {});
    let settingsTimer: ReturnType<typeof setTimeout> | undefined;
    if (mayAskSettings) {
      const settingsRead = new Promise<SettingsCheck | null>((resolve) => {
        settingsTimer = setTimeout(() => resolve(null), SETTINGS_WAIT_MS);
        Promise.resolve()
          .then(() => api.getLeagueSettingsCheck(leagueId))
          .then(resolve, () => resolve(null));
      });
      void settingsRead.then((check) => {
        clearTimeout(settingsTimer);
        if (!cancelled) setSettings({ leagueId, check: usableCheck(check) });
      });
    }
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
            setTradeIdeasFailed(false);
            setError(null);
            lastKnownShownRef.current = false;
            setLastKnown(null);
            setRefreshFailed(false);
            writeTodaySnapshot(userId, leagueId, lens, { dashboard: result });
            setTodayShownAt(Date.now());
          }
        })
        .finally(() => {
          if (!cancelled) settleBelowFold();
        });
    api
      .getDashboard(leagueId, lens, { deferTradeIdeas: true })
      .then((result) => {
        if (cancelled) return;
        if (!result.trade_ideas_deferred) {
          setData(result);
          setError(null);
          lastKnownShownRef.current = false;
          setLastKnown(null);
          setRefreshFailed(false);
          writeTodaySnapshot(userId, leagueId, lens, { dashboard: result });
            setTodayShownAt(Date.now());
          settleBelowFold();
          return;
        }
        // Always paint the first pass: the trade rows keep their reserved
        // skeleton (TodayModule keys off trade_ideas_deferred)
        // and the "all quiet" state is suppressed while the trade check is
        // pending, so nothing flashes. Waiting for the full call used to leave
        // a blank skeleton for the whole trade-idea search.
        setData(result);
        setError(null);
        lastKnownShownRef.current = false;
        setLastKnown(null);
        setRefreshFailed(false);
        // The first pass is stored too (trade tile pending); the full read below replaces it when it lands.
        writeTodaySnapshot(userId, leagueId, lens, { dashboard: result });
            setTodayShownAt(Date.now());
        // The full pass starts now; the below-the-fold reads wait for it (or the safety timeout).
        armBelowFold();
        return loadFull().catch(() => {
          // The first pass stays; the trades row and the refresh pill say the second pass failed and offer Retry.
          if (!cancelled) {
            setTradeIdeasFailed(true);
            setRefreshFailed(true);
          }
        });
      })
      .catch((err) => {
        if (cancelled) return;
        settleBelowFold();
        // A last-known Today stays up when the server just could not be reached (offline, timeout, 5xx); any other answer
        // (league gone, access ended) is the truth, so the stored copy is dropped and the error shows.
        const unreachable = err instanceof ApiError && (err.status === 0 || err.status >= 500);
        if (unreachable && lastKnownShownRef.current) {
          setRefreshFailed(true);
          return;
        }
        clearLastLeague(leagueId);
        clearTodaySnapshot(userId, leagueId, lens);
        lastKnownShownRef.current = false;
        setLastKnown(null);
        setData(null);
        setError(toUserErrorMessage(err, "Couldn't load Today. Try again."));
      });
    return () => {
      cancelled = true;
    };
  }, [authLoading, signedIn, userId, leagueId, lens, router, retryToken, armBelowFold, settleBelowFold, mayAskSettings]);

  if (authLoading && !data) {
    return <LoadingScreen label="Today" layout="dashboard" app />;
  }

  if ((!data && !error) || !lensReady || (!settingsSettled && !error && !lastKnown)) {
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
        message={error || "Couldn't load Today."}
        onRetry={() => {
          setError(null);
          setTradeIdeasFailed(false);
          setRetryToken((token) => token + 1);
        }}
      />
    );
  }

  return (
    <>
      <DashboardContent
        leagueId={leagueId}
        leagueName={leagueName}
        data={data}
        teamRankings={teamRankings ?? undefined}
        prefetch={prefetch ?? undefined}
        lastKnown={lastKnown ?? undefined}
        lens={lens}
        belowFoldOpen={belowFoldOpen}
        tradeIdeasFailed={tradeIdeasFailed}
        userId={session?.user?.id}
        accountCreatedAt={session?.user?.created_at}
        settingsCheck={settings?.leagueId === leagueId ? settings.check : null}
        onSettingsSaved={() => {
          // The answers change values and advice: drop the stored copies of Today, read the league's type again, and load Today again.
          clearTodaySnapshot(userId, leagueId, "Dynasty");
          clearTodaySnapshot(userId, leagueId, "Non-Dynasty");
          redetect();
          setRetryToken((token) => token + 1);
        }}
      />
      {lastKnown || !online || refreshFailed ? (
        <TodayUpdatingPill
          failed={refreshFailed}
          onRetry={() => {
            setRefreshFailed(false);
            setTradeIdeasFailed(false);
            setRetryToken((token) => token + 1);
          }}
        />
      ) : null}
    </>
  );
}
