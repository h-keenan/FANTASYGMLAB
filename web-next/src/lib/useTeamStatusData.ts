"use client";

import { useEffect, useState } from "react";

import { api, type LeagueTeamRankingsResponse, type MatchupResponse, type MyTeamNeedsResponse } from "@/lib/api";

/** The three reads Today needs beyond the Dashboard payload (matchup, roster needs, league rankings). Each failing just hides its part. */
export function useTeamStatusData(
  leagueId: string,
  lens: string,
  enabled: boolean,
  teamRankings?: Promise<LeagueTeamRankingsResponse>,
  /** Requests the page already started (alongside the Dashboard call), so the
   * hero does not wait a full Dashboard round trip before asking for them. */
  prefetch?: TeamStatusPrefetch,
  /** Last-known answers (lib/todaySnapshot.ts) shown until the live reads land; the page marks the view as updating. */
  initial?: TeamStatusInitial,
) {
  const [matchup, setMatchup] = useState<MatchupResponse | null>(initial?.matchup ?? null);
  const [needs, setNeeds] = useState<MyTeamNeedsResponse | null>(initial?.needs ?? null);
  const [rankings, setRankings] = useState<LeagueTeamRankingsResponse | null>(initial?.rankings ?? null);
  // True once all three reads have landed or failed; until then Today holds
  // its place with a skeleton instead of popping in and pushing the page down.
  // A last-known matchup counts as an answer: the hero shows it (marked updating) instead of a skeleton.
  const [settled, setSettled] = useState(!enabled || Boolean(initial?.matchup));
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const matchupRequest = prefetch?.matchup ?? api.getLeagueMatchup(leagueId, lens);
    const needsRequest = prefetch?.needs ?? api.getMyTeamNeeds(leagueId, lens);
    const rankingsRequest = teamRankings ?? api.getTeamRankings(leagueId, lens);
    const track = <T,>(request: Promise<T>, apply: (value: T) => void) =>
      request
        .then((value) => {
          if (!cancelled) apply(value);
        })
        .catch(() => {});
    void Promise.all([track(matchupRequest, setMatchup), track(needsRequest, setNeeds), track(rankingsRequest, setRankings)]).then(() => {
      if (!cancelled) setSettled(true);
    });
    return () => {
      cancelled = true;
    };
  }, [leagueId, lens, enabled, teamRankings, prefetch]);
  return { matchup, needs, rankings, settled };
}

export type TeamStatusInitial = { matchup?: MatchupResponse; needs?: MyTeamNeedsResponse; rankings?: LeagueTeamRankingsResponse };

export type TeamStatusPrefetch = { matchup: Promise<MatchupResponse>; needs: Promise<MyTeamNeedsResponse> };
