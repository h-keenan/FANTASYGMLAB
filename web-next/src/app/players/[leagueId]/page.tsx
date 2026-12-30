"use client";

import { useParams, useRouter } from "next/navigation";
import { useSearchParams } from "@/lib/useSearchParams";
import { useEffect } from "react";

import { useAuth } from "@/context/AuthContext";
import { useValuationLens, type ValuationLens } from "@/context/ValuationLensContext";
import { api, type DraftPickAsset, type LeagueIdpValuesResponse, type LeagueRankingsResponse } from "@/lib/api";
import { PlayersContent } from "@/components/PlayersContent";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import { ErrorState } from "@/components/ErrorState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import { parsePlayersTab, type PlayersTab } from "@/lib/pageTabs";

interface LoadedData {
  /** The lens this read was made under. */
  lens: ValuationLens;
  rankings: LeagueRankingsResponse;
  picks: DraftPickAsset[];
  rosters: Array<Record<string, unknown>>;
  idp: LeagueIdpValuesResponse | null;
}

export default function PlayersPage() {
  const params = useParams<{ leagueId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();

  const leagueId = decodeURIComponent(params.leagueId);
  const leagueName = searchParams.get("name") || UNNAMED_LEAGUE;
  const { lens, lensReady } = useValuationLens(leagueId);

  useEffect(() => {
    if (!authLoading && !session) router.replace("/");
  }, [authLoading, session, router]);

  // Keep ?tab= in the address bar so a tab is linkable/refreshable without a navigation.
  function syncTabToUrl(tab: PlayersTab) {
    const url = new URL(window.location.href);
    if (tab === "players") url.searchParams.delete("tab");
    else url.searchParams.set("tab", tab);
    window.history.replaceState(null, "", url);
  }

  // Hold the first fetch until the league type is known (see ValuationLensContext), so a redraft
  // league is requested once as Non-Dynasty, not once as Dynasty and again after detection.
  if (authLoading || !session || !lensReady) return <LoadingScreen label="Players" layout="list" family="team" />;
  return (
    <PlayersLoader
      leagueId={leagueId}
      leagueName={leagueName}
      lens={lens}
      initialTab={parsePlayersTab(searchParams.get("tab"))}
      onTabChange={syncTabToUrl}
    />
  );
}

function PlayersLoader({
  leagueId,
  leagueName,
  lens,
  initialTab,
  onTabChange,
}: {
  leagueId: string;
  leagueName: string;
  lens: ValuationLens;
  initialTab: PlayersTab;
  onTabChange: (tab: PlayersTab) => void;
}) {
  // The league is the subject; a new value view is a "read again", so the list stays on screen (with its filters) while the new
  // values load, stamped with the lens it was read under.
  const load = useRefreshableLoad<LoadedData>(
    async (signal) => {
      const [rankings, picksResult, rostersResult, idp] = await Promise.all([
        api.getLeagueRankings(leagueId, lens, 300),
        // Picks/rosters back the Picks view and the roster-status facet - both genuinely optional (a league with no
        // draft-capital data yet, or no roster map), same graceful-empty fallback Trade Analyzer's page uses.
        api.getLeagueDraftPicks(leagueId, lens, signal).catch(() => ({ ok: true as const, picks: [], reason: "unavailable" })),
        api.getLeagueRosters(leagueId).catch(() => ({ ok: true as const, rosters: [] })),
        // IDP values are optional: non-IDP leagues get `idp: false`, and any failure just leaves the offense board as it was.
        api.getLeagueIdpValues(leagueId).catch(() => null),
      ]);
      return { lens, rankings, picks: picksResult.picks, rosters: rostersResult.rosters, idp };
    },
    leagueId,
    lens,
    (err) => toUserErrorMessage(err, "Couldn't load Players."),
  );

  if (load.state.status === "loading") return <LoadingScreen label="Players" layout="list" family="team" />;
  if (load.state.status === "error") return <ErrorState message={load.state.message} onRetry={load.retry} />;
  const data = load.state.data;
  return (
    <PlayersContent
      leagueId={leagueId}
      leagueName={leagueName}
      data={data.rankings}
      picks={data.picks}
      rosters={data.rosters}
      idp={data.idp}
      lens={data.lens}
      initialTab={initialTab}
      onTabChange={onTabChange}
      refreshNotice={load.state.refreshFailed ? <RefreshFailedStrip onRetry={load.retry} /> : null}
    />
  );
}
