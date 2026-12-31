"use client";

import { useParams } from "next/navigation";
import { useSearchParams } from "@/lib/useSearchParams";
import { useEffect } from "react";

import { useAuth } from "@/context/AuthContext";
import { useValuationLens, type ValuationLens } from "@/context/ValuationLensContext";
import { api, type DraftPickAsset, type LeagueIdpValuesResponse, type LeagueRankingsResponse } from "@/lib/api";
import { PlayersContent } from "@/components/PlayersContent";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import { optionalFailedText, readOptional, readOptionalIfServed } from "@/lib/optionalReads";
import { ErrorState } from "@/components/ErrorState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import { parsePlayersTab, type PlayersTab } from "@/lib/pageTabs";
import { useRouter } from "@/lib/useAppRouter";

interface LoadedData {
  /** The lens this read was made under. */
  lens: ValuationLens;
  rankings: LeagueRankingsResponse;
  picks: DraftPickAsset[];
  rosters: Array<Record<string, unknown>>;
  idp: LeagueIdpValuesResponse | null;
  /** Names of the optional reads (picks, rosters, IDP values) that failed this time. */
  failedReads: string[];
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
  if (authLoading || !session || !lensReady) return <LoadingScreen label="Players" layout="list" family="team" wide />;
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
      const [rankings, picksRead, rostersRead, idpRead] = await Promise.all([
        api.getLeagueRankings(leagueId, lens, 300),
        // Picks/rosters back the Picks view and the roster-status facet, and IDP values the defensive board: all optional (a
        // league with no draft-capital data yet still opens). A failed read keeps the page and is said so with the shared
        // strip + Retry, never swallowed.
        readOptional(() => api.getLeagueDraftPicks(leagueId, lens, signal), { ok: true as const, picks: [], reason: "" }),
        readOptional(() => api.getLeagueRosters(leagueId), { ok: true as const, rosters: [] }),
        readOptionalIfServed(leagueId, "/idp/values", () => api.getLeagueIdpValues(leagueId), null),
      ]);
      const failedReads = [picksRead.failed ? "draft picks" : "", rostersRead.failed ? "rosters" : "", idpRead.failed ? "IDP values" : ""].filter(Boolean);
      return { lens, rankings, picks: picksRead.value.picks, rosters: rostersRead.value.rosters, idp: idpRead.value, failedReads };
    },
    leagueId,
    lens,
    (err) => toUserErrorMessage(err, "Couldn't load Players."),
  );

  if (load.state.status === "loading") return <LoadingScreen label="Players" layout="list" family="team" wide />;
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
      refreshNotice={
        load.state.refreshFailed ? (
          <RefreshFailedStrip onRetry={load.retry} />
        ) : data.failedReads.length > 0 ? (
          <RefreshFailedStrip onRetry={load.retry} text={optionalFailedText(data.failedReads)} testId="optional-reads-failed-strip" />
        ) : null
      }
    />
  );
}
