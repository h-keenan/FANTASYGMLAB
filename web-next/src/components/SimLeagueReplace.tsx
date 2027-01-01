"use client";

import { useEffect } from "react";

import { SkeletonCard } from "@/components/Skeleton";
import { useRouter } from "@/lib/useAppRouter";

/**
 * A friends league page with nothing to show yet (the season review before the season is over, the draft room of a league with no live
 * draft open or coming) has no entry either, so its address opens the league's standings. It replaces the page in the history, so Back
 * from the standings is not sent here again. Mobile twin: the same replace in SimLeagueSeasonView / SimLeagueDraft.
 */
export function SimLeagueReplaceWithStandings({ id }: { id: string }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(`/sim-leagues/${encodeURIComponent(id)}/league`);
  }, [id, router]);
  return (
    <main className="page-shell page-shell-desk flex flex-col gap-4" data-testid="league-replace">
      <SkeletonCard lines={4} />
    </main>
  );
}
