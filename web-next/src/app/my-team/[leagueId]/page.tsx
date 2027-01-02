"use client";

import { useParams } from "next/navigation";
import { useSearchParams } from "@/lib/useSearchParams";
import { useEffect, useState } from "react";

import { useAuth } from "@/context/AuthContext";
import { KeyedByLens, useValuationLens, type ValuationLens } from "@/context/ValuationLensContext";
import { trackFeatureUse } from "@/lib/analytics";
import { api, type KeepersResponse, type MyTeamNeedsResponse, type MyTeamResponse, type TeamRanking } from "@/lib/api";
import { leagueServes } from "@/lib/leaguePlatform";
import { useSiblingTabPrefetch } from "@/lib/useSiblingTabPrefetch";
import { MyTeamContent } from "@/components/MyTeamContent";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import { ErrorState } from "@/components/ErrorState";
import { SettleGate } from "@/components/SettleGate";
import { SkeletonModule, SkeletonRegion, SkeletonStatusHeader } from "@/components/Skeleton";
import { PageTitle } from "@/components/PageTitle";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import { useRouter } from "@/lib/useAppRouter";

/** Reserves the final page's block heights so the content doesn't jump. */
function MyTeamSkeleton({ leagueName }: { leagueName: string }) {
  return (
    <main className="page-shell page-shell-app" aria-busy="true">
      <header className="flex flex-col gap-1">
        <PageTitle page="My Team" leagueName={leagueName} />
      </header>
      <SkeletonRegion label="My Team" className="flex flex-col gap-[var(--page-gap)]">
        <SkeletonStatusHeader />
        <SkeletonModule />
        <SkeletonModule />
        <SkeletonModule />
      </SkeletonRegion>
    </main>
  );
}

export default function MyTeamPage() {
  const params = useParams<{ leagueId: string }>();
  return (
    <KeyedByLens leagueId={decodeURIComponent(params.leagueId)}>
      <MyTeamPageBody />
    </KeyedByLens>
  );
}

function MyTeamPageBody() {
  const params = useParams<{ leagueId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();

  const leagueId = decodeURIComponent(params.leagueId);
  const leagueName = searchParams.get("name") || UNNAMED_LEAGUE;
  // Recommendation-compliance audit, Check 3 follow-up — My Team's own
  // injury-alert/value-trend GM Plan/Dashboard tiles already carry
  // route_player_id (see modules/dashboard_engine.py's build_injury_tile/
  // build_value_trend_tile) and already get threaded through as ?playerId=
  // by gamePlanTileHref (same as Waivers/Trade Hub, #1293) — this page just
  // wasn't reading it yet.
  const highlightPlayerId = searchParams.get("playerId") || undefined;
  const { lens, lensReady } = useValuationLens(leagueId);

  useEffect(() => {
    if (!session) return;
    trackFeatureUse("my_team_opened", { leagueId });
  }, [session, leagueId]);

  useEffect(() => {
    if (!authLoading && !session) router.replace("/");
  }, [authLoading, session, router]);

  if (authLoading || !session) return <MyTeamSkeleton leagueName={leagueName} />;
  return <MyTeamLoaded leagueId={leagueId} leagueName={leagueName} lens={lens} lensReady={lensReady} highlightPlayerId={highlightPlayerId} scrollToNeeds={searchParams.get("tab") === "needs"} />;
}

function MyTeamLoaded({ leagueId, leagueName, lens, lensReady, highlightPlayerId, scrollToNeeds }: { leagueId: string; leagueName: string; lens: ValuationLens; lensReady: boolean; highlightPlayerId?: string; scrollToNeeds?: boolean }) {
  // The first fetch does not wait for lens detection (see KeyedByLens / the Today page): it leaves at once; a redraft
  // league flips the lens, the body remounts and fetches again, and the skeleton holds until `lensReady`.
  const subject = `${leagueId}|${lens}`;
  const myTeamLoad = useRefreshableLoad<MyTeamResponse>(
    (signal) => api.getMyTeam(leagueId, lens, signal),
    subject,
    0,
    "Couldn't load My Team.",
  );
  // Supplements: the page still shows without them, but a failed read says so and can be retried (never a quiet "nothing to show").
  const needsLoad = useRefreshableLoad<MyTeamNeedsResponse>(
    (signal) => api.getMyTeamNeeds(leagueId, lens, signal),
    subject,
    0,
    "Couldn't load your team's needs.",
  );
  // GET .../team-rankings starts alongside the My Team request; this page picks its own team out of the result once both have landed.
  const rankingsLoad = useRefreshableLoad<TeamRanking[]>(
    async (signal) => (await api.getTeamRankings(leagueId, lens, signal)).teams,
    subject,
    0,
    "Couldn't load league rankings.",
  );
  const [keepers, setKeepers] = useState<KeepersResponse | null>(null);
  // The keeper read has answered (data, failed, or this league has none): part of what the page waits for before it shows.
  const [keepersAnswered, setKeepersAnswered] = useState(!leagueServes(leagueId, "/keepers"));
  const [keeperPenaltyError, setKeeperPenaltyError] = useState<string | null>(null);
  useEffect(() => {
    if (!leagueServes(leagueId, "/keepers")) return; // an imported league has no keeper settings to read
    let cancelled = false;
    api
      .getKeepers(leagueId, lens)
      .then((result) => {
        if (!cancelled) setKeepers(result);
      })
      .catch(() => {
        /* best-effort: keeper tags/candidates just don't render */
      })
      .finally(() => {
        if (!cancelled) setKeepersAnswered(true);
      });
    return () => {
      cancelled = true;
    };
  }, [leagueId, lens]);

  const myTeam = myTeamLoad.state.status === "ready" ? myTeamLoad.state.data : null;
  const needs = needsLoad.state.status === "ready" ? needsLoad.state.data : null;
  const teamRankings = rankingsLoad.state.status === "ready" ? rankingsLoad.state.data : null;
  useSiblingTabPrefetch(leagueId, lens, "my-team", lensReady && myTeam !== null);

  const teamRanking: TeamRanking | null =
    myTeam?.roster_id && teamRankings
      ? (teamRankings.find((team) => team.roster_id === myTeam.roster_id) ?? null)
      : null;
  const leagueSize = myTeam?.roster_id && teamRankings ? teamRankings.length : 0;

  if (myTeamLoad.state.status === "loading" || !lensReady) {
    return <MyTeamSkeleton leagueName={leagueName} />;
  }

  if (!myTeam) {
    return <ErrorState message={myTeamLoad.state.status === "error" ? myTeamLoad.state.message : "Couldn't load My Team."} onRetry={myTeamLoad.retry} />;
  }
  const supplementsFailed = needsLoad.state.status === "error" || rankingsLoad.state.status === "error";
  const retrySupplements = () => {
    if (needsLoad.state.status === "error") needsLoad.retry();
    if (rankingsLoad.state.status === "error") rankingsLoad.retry();
  };

  // The needs, the league rankings and the keeper numbers shape the roster block, so the page waits for them (or the short deadline) and shows once.
  return (
    <SettleGate ownAnswered={needsLoad.state.status !== "loading" && rankingsLoad.state.status !== "loading" && keepersAnswered} skeleton={<MyTeamSkeleton leagueName={leagueName} />}>
    <MyTeamContent
      leagueId={leagueId}
      leagueName={leagueName}
      myTeam={myTeam}
      needs={needs}
      teamRanking={teamRanking}
      leagueSize={leagueSize}
      keepers={keepers}
      onRetrySupplements={supplementsFailed ? retrySupplements : undefined}
      onRetry={myTeamLoad.retry}
      scrollToNeeds={scrollToNeeds}
      keeperPenaltyError={keeperPenaltyError}
      onKeeperRoundPenalty={(penalty) => {
        // Optimistic: show the choice, then reload keeper numbers from the server. A save that fails puts the old
        // value back and says so, so the pill never shows a penalty that was not stored.
        const previous = keepers?.round_penalty ?? 0;
        setKeeperPenaltyError(null);
        setKeepers((prev) => (prev ? { ...prev, round_penalty: penalty } : prev));
        api.setKeeperRoundPenalty(leagueId, penalty).then(
          () => {
            // Saved. A failed re-read only means the keeper numbers are not refreshed; the saved choice stays on the pill.
            api.getKeepers(leagueId, lens).then(setKeepers, () => undefined);
          },
          () => {
            setKeepers((prev) => (prev ? { ...prev, round_penalty: previous } : prev));
            setKeeperPenaltyError("Couldn't save the round penalty. It's back to what it was.");
          },
        );
      }}
      highlightPlayerId={highlightPlayerId}
    />
    </SettleGate>
  );
}
