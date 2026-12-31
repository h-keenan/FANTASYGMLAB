"use client";

import { useParams } from "next/navigation";
import { useSearchParams } from "@/lib/useSearchParams";
import { useCallback, useEffect, useMemo, useRef } from "react";

import { useAuth } from "@/context/AuthContext";
import { useValuationLens, type ValuationLens } from "@/context/ValuationLensContext";
import { trackFeatureUse } from "@/lib/analytics";
import {
  api,
  type DraftPickAsset,
  type MyRosterResponse,
  type RankedPlayer,
  type TeamProfile,
} from "@/lib/api";
import { idpTradePoolPlayers } from "@/lib/idpPresentation";
import { TradeAnalyzerContent } from "@/components/TradeAnalyzerContent";
import { ErrorState } from "@/components/ErrorState";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import { optionalFailedText, picksUnread, readOptional, readOptionalIfServed } from "@/lib/optionalReads";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { fetchMissingPlayersById, mergeSearchMatches } from "@/lib/leaguePlayerSearch";
import { bridgeTradeFromSearch } from "@/lib/tradeBridge";
import { offerPrefillFromSearch } from "@/lib/tradeOffer";
import { decodePrefill } from "@/lib/multiTeamIdeas";
import { LoadingScreen } from "@/components/LoadingScreen";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import { useRouter } from "@/lib/useAppRouter";

interface LoadedData {
  /** The lens this read was made under: the builder grades, labels and shares under it, never the live selection. */
  lens: ValuationLens;
  picksUnread: boolean;
  /** Names of the optional reads (picks, rosters, team profiles, IDP values) that failed this time. */
  failedReads: string[];
  myRoster: MyRosterResponse;
  rankings: RankedPlayer[];
  picks: DraftPickAsset[];
  rosters: Array<Record<string, unknown>>;
  teamProfiles: Record<string, TeamProfile>;
}

export default function TradeAnalyzerPage() {
  const params = useParams<{ leagueId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();

  const leagueId = decodeURIComponent(params.leagueId);
  const leagueName = searchParams.get("name") || UNNAMED_LEAGUE;
  // Players' "Add to Trade" quick-add (Revision 20) threads the tapped
  // player through here as ?playerId=, the same gamePlanTileHref
  // convention Waivers/Trade Hub already read — TradeAnalyzerContent
  // resolves which roster owns it and pre-populates the builder on mount.
  const quickAddPlayerId = searchParams.get("playerId") || undefined;
  // Public Trade Analyzer bridge: ?a=&b= carried through sign-up (lib/tradeBridge.ts).
  const bridgeTrade = bridgeTradeFromSearch(`a=${searchParams.get("a") ?? ""}&b=${searchParams.get("b") ?? ""}`);
  // "Build an offer" hand-off: ?send=&receive=&sendPicks=&receivePicks= (lib/tradeOffer.ts).
  const offerPrefill = offerPrefillFromSearch(searchParams);
  // A Trade Hub 3-team idea: ?multi=type~from~to~id,... (lib/multiTeamIdeas.ts). Memoized on the raw
  // string so the player-id list below stays stable.
  const multiRaw = searchParams.get("multi") ?? "";
  const multiPrefill = useMemo(() => decodePrefill(multiRaw), [multiRaw]);
  const { lens, lensReady } = useValuationLens(leagueId);

  const urlPlayerIdsKey = [
    quickAddPlayerId ?? "",
    ...(bridgeTrade ? [...bridgeTrade.a, ...bridgeTrade.b] : []),
    ...(offerPrefill ? [...offerPrefill.send, ...offerPrefill.receive] : []),
    ...multiPrefill.filter((t) => t.type === "player").map((t) => t.id),
  ].join(",");
  const urlPlayerIds = useMemo(() => urlPlayerIdsKey.split(",").filter(Boolean), [urlPlayerIdsKey]);

  // Audit finding, 2026-10-20: Trade Analyzer was the one core surface with
  // zero analytics wiring at all (trade_hub_opened/my_team_opened/
  // waivers_opened/draft_center_opened/live_draft_opened all already fire
  // their own page-open event from this exact pattern) -- trade_analyzer_
  // opened was already in modules.launch_analytics.TRACKED_EVENTS and even
  // has a Founder Analytics dashboard label, it just never had a caller.
  useEffect(() => {
    if (!session) return;
    trackFeatureUse("trade_analyzer_opened", { leagueId });
  }, [session, leagueId]);

  useEffect(() => {
    if (!authLoading && !session) router.replace("/");
  }, [authLoading, session, router]);

  // Hold the first fetch until the league type is known (see ValuationLensContext), so a redraft
  // league is requested once as Non-Dynasty, not once as Dynasty and again after detection.
  if (authLoading || !session || !lensReady) {
    return <LoadingScreen label="Trade Analyzer" layout="detail" family="trades" wide />;
  }
  return (
    <TradeAnalyzerLoader
      leagueId={leagueId}
      leagueName={leagueName}
      lens={lens}
      urlPlayerIds={urlPlayerIds}
      quickAddPlayerId={quickAddPlayerId}
      bridgeTrade={bridgeTrade}
      offerPrefill={offerPrefill}
      multiPrefill={multiPrefill}
    />
  );
}

function TradeAnalyzerLoader({
  leagueId,
  leagueName,
  lens,
  urlPlayerIds,
  quickAddPlayerId,
  bridgeTrade,
  offerPrefill,
  multiPrefill,
}: {
  leagueId: string;
  leagueName: string;
  lens: ValuationLens;
  urlPlayerIds: string[];
  quickAddPlayerId?: string;
  bridgeTrade: ReturnType<typeof bridgeTradeFromSearch>;
  offerPrefill: ReturnType<typeof offerPrefillFromSearch>;
  multiPrefill: ReturnType<typeof decodePrefill>;
}) {
  // The subject is the league: a lens change is a "read again" (tick), so the trade being built stays on screen while the values
  // are read again. The loaded data says which lens it was read under, and the builder re-maps what it holds by id when it lands.
  // Who is in the trade right now, so a re-read values a held player ranked below the top window too.
  const heldIds = useRef<string[]>([]);
  const onHeldPlayerIds = useCallback((ids: string[]) => {
    heldIds.current = ids;
  }, []);
  // A re-read whose rosters fail keeps the last good ones for this league: the partner list never vanishes under a trade.
  const lastRosters = useRef<{ leagueId: string; rosters: LoadedData["rosters"] } | null>(null);
  const load = useRefreshableLoad<LoadedData>(
    async (signal) => {
      const [myRoster, rankingsResult, picksRead, rostersRead, profilesRead, idpRead] = await Promise.all([
        api.getMyRoster(leagueId, signal),
        api.getLeagueRankings(leagueId, lens),
        // Picks/rosters/team-profiles/IDP are optional: a league with no draft-capital data yet still opens. A failed read keeps
        // the page and is said so with the shared strip + Retry, never swallowed.
        readOptional(() => api.getLeagueDraftPicks(leagueId, lens, signal), { ok: true as const, picks: [], reason: "" }),
        readOptional(() => api.getLeagueRosters(leagueId), null),
        readOptional(() => api.getLeagueTeamProfiles(leagueId), { ok: true as const, profiles: {} }),
        // IDP leagues only (`idp: false` otherwise); a failure leaves offense untouched.
        readOptionalIfServed(leagueId, "/idp/values", () => api.getLeagueIdpValues(leagueId, { includeBelow: true }), null),
      ]);
      const picksResult = picksRead.value;
      const rostersResult = rostersRead.value;
      const teamProfilesResult = profilesRead.value;
      const idpResult = idpRead.value;
      const failedReads = [
        picksRead.failed ? "draft picks" : "",
        rostersRead.failed ? "rosters" : "",
        profilesRead.failed ? "team logos" : "",
        idpRead.failed ? "IDP values" : "",
      ].filter(Boolean);
      // Ids that arrive via URL (quick-add, bridge, offer prefill) may be ranked below the window.
      const extras = await fetchMissingPlayersById(leagueId, lens, [...urlPlayerIds, ...heldIds.current], rankingsResult.players);
      if (rostersResult) lastRosters.current = { leagueId, rosters: rostersResult.rosters };
      return {
        lens,
        myRoster,
        rankings: [...mergeSearchMatches(rankingsResult.players, extras), ...idpTradePoolPlayers(idpResult)],
        picks: picksResult.picks,
        picksUnread: picksUnread(picksRead.failed, picksResult.reason),
        failedReads,
        rosters: rostersResult?.rosters ?? (lastRosters.current?.leagueId === leagueId ? lastRosters.current.rosters : []),
        teamProfiles: teamProfilesResult.profiles,
      };
    },
    leagueId,
    `${lens}|${urlPlayerIds.join(",")}`,
    (err) => toUserErrorMessage(err, "Couldn't load Trade Analyzer."),
  );

  if (load.state.status === "loading") {
    return <LoadingScreen label="Trade Analyzer" layout="detail" family="trades" wide />;
  }
  if (load.state.status === "error") {
    return <ErrorState message={load.state.message} onRetry={load.retry} />;
  }
  const data = load.state.data;
  return (
    <TradeAnalyzerContent
        leagueId={leagueId}
        leagueName={leagueName}
        myRoster={data.myRoster}
        rankings={data.rankings}
        picks={data.picks}
        picksUnread={data.picksUnread}
        rosters={data.rosters}
        teamProfiles={data.teamProfiles}
        quickAddPlayerId={quickAddPlayerId}
        bridgeTrade={bridgeTrade}
        offerPrefill={offerPrefill}
        multiPrefill={multiPrefill}
        lens={data.lens}
        onHeldPlayerIds={onHeldPlayerIds}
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
