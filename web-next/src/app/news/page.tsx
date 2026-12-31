"use client";

import dynamic from "next/dynamic";
import { useSearchParams as useNextSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState, useSyncExternalStore } from "react";

const noopSubscribe = () => () => {};

import { useAuth } from "@/context/AuthContext";
import { trackFeatureUse } from "@/lib/analytics";
import { api, type AlertsResponse, type NewsResponse } from "@/lib/api";
import { useDefaultLeagueState } from "@/lib/useDefaultLeague";
import { NewsContent } from "@/components/NewsContent";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import { newsHref, resolveNewsTab, type NewsTab } from "@/lib/newsLinks";
import { parseRecapsTab, parseRoundupWeek } from "@/lib/pageTabs";
import { ErrorState } from "@/components/ErrorState";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { loadData } from "@/lib/loadState";
import { rosterNewsAvailable } from "@/lib/leaguePlatform";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import { useRouter } from "@/lib/useAppRouter";
import { LoadingScreen } from "@/components/LoadingScreen";
import { SkeletonCard } from "@/components/Skeleton";

// Perf round 3: the League tab is never the default News view and drags in the whole Recaps screen, so it is its own chunk
// (fetched when the tab mounts) instead of News first-load JS.
const NewsLeagueTab = dynamic(() => import("@/components/NewsLeagueTab").then((m) => m.NewsLeagueTab), {
  loading: () => <SkeletonCard lines={4} />,
});

// Like Portfolio, News has no [leagueId] segment — GET /v1/news is a
// general, non-roster-scoped feed for anyone (see that endpoint's own docstring
// in services/mobile_api_service.py). The roster-first digest on top comes from
// the account's default league's alerts (the roster-matched feed), when it has one.
/** /news is prerendered, so the part that reads the address needs its own boundary (Next fails the build without one). */
export default function NewsPage() {
  return (
    <Suspense fallback={<LoadingScreen />}>
      <NewsPageBody />
    </Suspense>
  );
}

function NewsPageBody() {
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();

  const { league: defaultLeague, failed: leagueFailed, retry: retryLeague } = useDefaultLeagueState();
  // The address drives the page: /news?player=<id>&name=<name> (the quick view's "See all news") and
  // `?tab=league&league=<id>&name=<n>[&recaps=roundup&week=N]` (the retired /league-recaps route, push deep links, the orb).
  // Reading the router's search params re-renders the page on every address change, so a soft navigation from one player's
  // news to another's (the page is not remounted for a query-only change) and Back both follow the address. The live address
  // is what is parsed: arriving by a soft redirect the first render can still see the OLD router address.
  useNextSearchParams();
  const search = useSyncExternalStore(noopSubscribe, () => window.location.search, () => "");
  // Both server and first client render show only the loading screen, so there is no visible mismatch.
  const mounted = useSyncExternalStore(noopSubscribe, () => true, () => false);
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const filter: { playerId: string; name: string } | null | undefined = useMemo(() => {
    if (!mounted) return undefined;
    const playerId = params.get("player");
    if (!playerId) return null;
    // `name` is the league's name when a league rides along (the player's is then `playerName`).
    return { playerId, name: params.get("playerName") || (params.get("league") ? "" : params.get("name") || "") };
  }, [mounted, params]);
  const initialUrl = useMemo(() => {
    const leagueId = params.get("league");
    return {
      tab: resolveNewsTab(params.get("tab"), leagueId),
      league: leagueId ? { leagueId, leagueName: params.get("name") || UNNAMED_LEAGUE } : null,
      recapsTab: parseRecapsTab(params.get("recaps")),
      week: parseRoundupWeek(params.get("week")),
    };
  }, [params]);
  // A tab tap sticks only for the address it wrote. Any later address (a new link, Back) is a new answer and wins.
  const [picked, setPicked] = useState<{ tab: NewsTab; search: string } | null>(null);
  const tab: NewsTab = picked && picked.search === search ? picked.tab : initialUrl.tab;
  const leagueFromUrl = initialUrl?.league ?? null;
  const rosterLeagueId = leagueFromUrl?.leagueId ?? defaultLeague?.only?.leagueId ?? null;
  const recapLeague = leagueFromUrl ?? defaultLeague?.only ?? null;

  useEffect(() => {
    if (!session) return;
    trackFeatureUse("news_opened");
  }, [session]);

  useEffect(() => {
    if (authLoading || filter === undefined) return;
    if (!session) router.replace("/");
  }, [authLoading, session, router, filter]);

  // One read with its own Try again (no page reload, so the tab and filter in the address stay put).
  const ready = !authLoading && filter !== undefined && Boolean(session);
  const feed = useRefreshableLoad<NewsResponse>(
    () => {
      if (!ready) return new Promise<NewsResponse>(() => {});
      return filter
        ? api.getPlayerNews(filter.playerId, 10, { groupDuplicates: true }).then((result) => ({ ok: result.ok, items: result.items }))
        : api.getNews();
    },
    ready ? (filter ? `player:${filter.playerId}` : "all") : "waiting",
    0,
    (err) => toUserErrorMessage(err, "Couldn't load News. Try again."),
  );
  const data = loadData(feed.state);

  // The roster digest on top is its own read: a failure says so with its own Retry, and never blocks the league-wide feed.
  // Another league is another subject, so one league's digest never stays up under the next.
  const wantsAlerts = Boolean(session) && rosterNewsAvailable(rosterLeagueId) && !filter;
  const alertsLoad = useRefreshableLoad<AlertsResponse>(
    () => (wantsAlerts && rosterLeagueId ? api.getLeagueAlerts(rosterLeagueId, 30) : new Promise<AlertsResponse>(() => {})),
    wantsAlerts ? `alerts:${rosterLeagueId}` : "none",
    0,
    "Couldn't load news on your players.",
  );

  if (authLoading || feed.state.status === "loading") {
    return (
      <LoadingScreen label="News" layout="list" wide />
    );
  }

  if (feed.state.status === "error" || !data) {
    return (
      <ErrorState message={feed.state.status === "error" ? feed.state.message : "Could not load News."} onRetry={feed.retry} />
    );
  }

  const changeTab = (next: NewsTab) => {
    // Keep ?tab= in the address bar so a tab is linkable/refreshable without a navigation.
    const url = new URL(window.location.href);
    // Always written: inside a league a missing ?tab= means My League, so NFL must say so to survive a refresh.
    url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
    setPicked({ tab: next, search: url.search });
  };

  return (
    <NewsContent
      data={data}
      playerName={filter ? filter.name || "this player" : null}
      alerts={loadData(alertsLoad.state)}
      alertsFailed={alertsLoad.state.status === "error"}
      onRetryAlerts={alertsLoad.retry}
      tab={tab}
      onTabChange={changeTab}
      allNewsHref={newsHref({ leagueId: leagueFromUrl?.leagueId, leagueName: leagueFromUrl?.leagueName })}
      leagueTab={
        // The league is still being looked up (default league): hold the tab body instead of flashing "Pick a league".
        // A failed read says so with Try again; it is never a blank tab.
        tab === "league" && !recapLeague && defaultLeague === null ? (
          leagueFailed ? <ErrorState compact message="Couldn't find your league just now." onRetry={retryLeague} /> : null
        ) : (
          <NewsLeagueTab league={recapLeague} recapsTab={initialUrl?.recapsTab} week={initialUrl?.week} />
        )
      }
    />
  );
}
