"use client";

import { toUserErrorMessage } from "@/lib/errorMessages";
import { useEffect, useMemo, useState } from "react";

import { api, type CollegeProspectsResponse, type DraftPickAsset, type PositionNeedGroup } from "@/lib/api";
import { CollegeScoutingContent } from "@/components/CollegeScoutingContent";
import { ErrorState } from "@/components/ErrorState";
import { PremiumUpsellCard } from "@/components/PremiumUpsellCard";
import { SkeletonList } from "@/components/Skeleton";
import { PROSPECT_PAGE_SIZE } from "@/lib/prospectProfile";
import { needPositionsFrom } from "@/lib/scoutingLens";

/**
 * Players > Prospects (formerly the College Scouting page and the Draft Center's Scouting tab; 2026-11-16 nav
 * consolidation): the shared college prospect board, fetched the first time the tab opens. The prospect pool is
 * league-independent; the league only adds the "For my league" overlay (your needs and pick slots), loaded best-effort
 * and never blocking the board. The list is free (stats, projected score, search, sort); grading and following are Pro.
 */
export function ProspectsTab({ leagueId, lens }: { leagueId?: string; lens: string }) {
  const [data, setData] = useState<CollegeProspectsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const [myPicks, setMyPicks] = useState<DraftPickAsset[]>([]);
  const [needGroups, setNeedGroups] = useState<PositionNeedGroup[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getCollegeProspects({ sort: "projected", limit: PROSPECT_PAGE_SIZE })
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch((err) => {
        if (!cancelled) setError(toUserErrorMessage(err, "Could not load College Scouting."));
      });
    return () => {
      cancelled = true;
    };
  }, [retryToken]);

  // The league overlay inputs (best-effort: no overlay just means the base board).
  useEffect(() => {
    if (!leagueId) return;
    let cancelled = false;
    Promise.all([
      api.getLeagueDraftPicks(leagueId, lens).then((r) => r.picks, () => [] as DraftPickAsset[]),
      api.getMyRoster(leagueId).then((r) => String((r.roster as { roster_id?: unknown } | null)?.roster_id ?? ""), () => ""),
      api.getMyTeamNeeds(leagueId, lens).then((r) => r.position_groups ?? null, () => null),
    ]).then(([picks, rosterId, needs]) => {
      if (cancelled) return;
      setMyPicks(rosterId ? picks.filter((pick) => pick.owner_roster_id === rosterId) : []);
      setNeedGroups(needs);
    });
    return () => {
      cancelled = true;
    };
  }, [leagueId, lens]);

  const scoutingLens = useMemo(
    () => (needGroups || myPicks.length > 0 ? { needPositions: needPositionsFrom(needGroups), myPicks } : null),
    [needGroups, myPicks],
  );

  if (error) {
    return (
      <ErrorState
        bare
        message={error}
        onRetry={() => {
          setError(null);
          setRetryToken((n) => n + 1);
        }}
      />
    );
  }
  if (!data) {
    return (
      <div className="flex flex-col gap-2">
        <SkeletonList label="prospects" count={6} />
        <p className="m-0 text-sm" style={{ color: "var(--color-text-muted)" }}>Loading prospects and last season&apos;s stats</p>
      </div>
    );
  }
  // An older server still walls the whole list for free accounts; a current one only reports is_premium=false.
  if (data.is_premium === false && data.reason === "premium_required" && data.prospects.length === 0) {
    return (
      <PremiumUpsellCard
        bare
        kicker="College Scouting"
        upsell={data.upsell ?? null}
        fallbackTitle="Scout the next rookie class"
        fallbackBody="Grading prospects and following them are Pro features. The prospect list, stats and projected scores are free. Go Pro to unlock grading and following."
      />
    );
  }
  return <CollegeScoutingContent data={data} embedded lens={scoutingLens} />;
}
