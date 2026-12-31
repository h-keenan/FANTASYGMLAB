"use client";

import { useParams } from "next/navigation";
import { useSearchParams } from "@/lib/useSearchParams";
import { useEffect, useRef } from "react";

import { useAuth } from "@/context/AuthContext";
import { useValuationLens } from "@/context/ValuationLensContext";
import { trackFeatureUse } from "@/lib/analytics";
import {
  api,
  type GmPlanResponse,
  type GmTargetsResponse,
  type LeagueRankingsResponse,
  type MyTeamResponse,
  type NeedsModel,
  type PlayoffOddsTeam,
  type TeamRanking,
  type TeamStanceResponse,
} from "@/lib/api";
import { GmPlanContent } from "@/components/GmPlanContent";
import { GmPlanSkeleton, isGmPlanTab } from "@/components/GmPlanSections";
import { buildPlanSnapshot } from "@/lib/gmPlanSnapshot";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import { ErrorState } from "@/components/ErrorState";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import { useRouter } from "@/lib/useAppRouter";

export default function GmPlanPage() {
  const params = useParams<{ leagueId: string }>();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();

  const leagueId = decodeURIComponent(params.leagueId);
  const leagueName = searchParams.get("name") || UNNAMED_LEAGUE;
  const { lens, lensReady } = useValuationLens(leagueId);

  // Audit finding, 2026-10-20: gm_plan_opened (already in TRACKED_EVENTS,
  // already in ROUTE_EVENT_MAP/FEATURE_EVENT_MAP/CORE_FEATURE_EVENTS) had
  // no caller anywhere in web-next -- same pattern as every other core
  // surface's page-open event (see trade-hub/my-team/waivers/draft-center).
  useEffect(() => {
    if (!session) return;
    trackFeatureUse("gm_plan_opened", { leagueId });
  }, [session, leagueId]);

  useEffect(() => {
    if (!authLoading && !session) router.replace("/");
  }, [authLoading, session, router]);

  // Hold the first fetch until the league type is known (see ValuationLensContext), so a redraft
  // league is requested once as Non-Dynasty, not once as Dynasty and again after detection.
  if (authLoading || !session || !lensReady) return <GmPlanSkeleton leagueName={leagueName} />;
  return <GmPlanLoader leagueId={leagueId} leagueName={leagueName} lens={lens} tabParam={searchParams.get("tab")} />;
}

interface GmPlanData {
  gmPlan: GmPlanResponse;
  myTeam: MyTeamResponse;
  // Supplementary: the page shows without any of these (its sections just do not render), same as the app.
  teamStance: TeamStanceResponse | null;
  targets: GmTargetsResponse | null;
  rankings: LeagueRankingsResponse | null;
  teamRankings: TeamRanking[] | null;
  oddsTeams: PlayoffOddsTeam[] | null;
  needsModel: NeedsModel | null;
}

function GmPlanLoader({ leagueId, leagueName, lens, tabParam }: { leagueId: string; leagueName: string; lens: string; tabParam: string | null }) {
  // The league is the subject and the lens a "read again": the plan stays on screen while the new values load.
  // The person's own choices (team direction, watchlist) keep their last good read for this league: a re-read that fails never shows
  // them as "nothing chosen", and the player list that names the watchlist rows keeps its last good read the same way.
  const lastOwn = useRef<{ leagueId: string; teamStance: TeamStanceResponse | null; targets: GmTargetsResponse | null; rankings: LeagueRankingsResponse | null } | null>(null);
  const load = useRefreshableLoad<GmPlanData>(
    async () => {
      // Revision 20 (2026-10-18): GM Plan absorbed Team Situation (stance + Protected Players) and Watchlist (the Watching list)
      // - see GmPlanContent's own docstring. The plan and the team are the page; the rest is best-effort, so one failed
      // supplementary read never blanks the page.
      const [gmPlan, myTeam, teamStance, targets, rankings, teamRankings, needs, odds] = await Promise.all([
        api.getGmPlan(leagueId, lens),
        api.getMyTeam(leagueId, lens),
        api.getTeamStance(leagueId).catch(() => null),
        api.getGmTargets(leagueId).catch(() => null),
        api.getLeagueRankings(leagueId, lens).catch(() => null),
        api.getTeamRankings(leagueId, lens).catch(() => null),
        api.getMyTeamNeeds(leagueId, lens).catch(() => null),
        api.getLeaguePlayoffOdds(leagueId, lens).catch(() => null),
      ]);
      const before = lastOwn.current?.leagueId === leagueId ? lastOwn.current : null;
      const own = { leagueId, teamStance: teamStance ?? before?.teamStance ?? null, targets: targets ?? before?.targets ?? null, rankings: rankings ?? before?.rankings ?? null };
      lastOwn.current = own;
      return {
        gmPlan,
        myTeam,
        teamStance: own.teamStance,
        targets: own.targets,
        rankings: own.rankings,
        teamRankings: teamRankings?.teams ?? null,
        oddsTeams: odds?.teams ?? null,
        needsModel: needs?.needs_model ?? null,
      };
    },
    leagueId,
    lens,
    (err) => toUserErrorMessage(err, "Couldn't load GM Plan."),
  );

  if (load.state.status === "loading") return <GmPlanSkeleton leagueName={leagueName} />;
  if (load.state.status === "error") return <ErrorState message={load.state.message} onRetry={load.retry} />;

  const { gmPlan, myTeam, teamStance, targets, rankings, teamRankings, oddsTeams, needsModel } = load.state.data;
  const ownUnread = !teamStance || !targets;
  const rosterId = myTeam.roster_id;
  const snapshot = buildPlanSnapshot(
    teamRankings?.find((team) => team.roster_id === rosterId) ?? null,
    teamRankings?.length ?? 0,
    oddsTeams?.find((team) => team.roster_id === rosterId) ?? null,
  );

  return (
    <>
      {load.state.refreshFailed || ownUnread ? (
        <div className="px-4 pt-2">
          <RefreshFailedStrip onRetry={load.retry} text={load.state.refreshFailed ? undefined : "Couldn't load your team direction or watchlist."} />
        </div>
      ) : null}
      {/* The page edits its own copy of the person's choices and takes them from here once they first load, so Retry keeps the open tab. */}
      <GmPlanContent
        snapshot={snapshot}
        initialTab={isGmPlanTab(tabParam) ? tabParam : undefined}
        leagueId={leagueId}
        leagueName={leagueName}
        data={gmPlan}
        teamStance={teamStance ?? undefined}
        myTeam={myTeam}
        targets={targets?.targets}
        targetsLimit={targets ? { freeLimit: targets.free_limit, isPremium: targets.is_premium } : undefined}
        rankings={rankings ?? undefined}
        onRetryRankings={load.retry}
        needsModel={needsModel}
      />
    </>
  );
}
