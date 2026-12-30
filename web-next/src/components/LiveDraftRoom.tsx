"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { trackFeatureUse } from "@/lib/analytics";
import {
  api,
  type LiveDraftDiscoveryResponse,
  type LiveDraftStateResponse,
} from "@/lib/api";
import {
  diffRankMovement,
  diffTeamRankMovement,
  liveDraftIds,
  ranksById,
  teamRanksById,
} from "@/lib/liveDraftPresentation";
import { LiveDraftContent } from "@/components/LiveDraftContent";

// Matches modules/live_draft.py's LIVE_DRAFT_POLL_INTERVAL_SECONDS (12s) —
// the same cadence modules/live_draft_ui.py's Streamlit route already
// polls Sleeper at via st.fragment(run_every=...). Polling stops once the
// selected draft's status is "complete" (same gate that Streamlit route
// applies before deciding whether to even register its polling fragment).
const POLL_INTERVAL_MS = 12_000;

const LIVE_DRAFT_REFRESH_FAILED = "Couldn't refresh the draft board. Showing the last picks we loaded.";
const LIVE_DRAFT_LOAD_FAILED = "Couldn't load the draft board.";

/**
 * The live draft room, hosted as the "Live room" tab of the Draft page (the standalone Live Draft page is retired and
 * redirects to /draft-center/[id]?tab=live). The Draft page reads the discovery once (to decide whether the tab exists at
 * all) and hands it in; this component owns the 12s snapshot polling.
 */
export function LiveDraftRoom({
  leagueId,
  leagueName,
  discovery,
  lens,
}: {
  leagueId: string;
  leagueName: string;
  discovery: LiveDraftDiscoveryResponse;
  lens: string;
}) {
  const [selectedDraftId, setSelectedDraftId] = useState<string>(() => liveDraftIds(discovery).preferred);
  const [draftState, setDraftState] = useState<LiveDraftStateResponse | null>(null);
  const [stateError, setStateError] = useState<string | null>(null);

  // Rank-movement tracking lives here, not in LiveDraftContent — it needs
  // to persist across polls without triggering its own re-render cycle
  // (see lib/liveDraftPresentation.ts's module comment for why the server
  // never tracks this itself).
  const previousRanksRef = useRef<Record<string, number>>({});
  const previousTeamRanksRef = useRef<Record<string, number>>({});

  useEffect(() => {
    trackFeatureUse("live_draft_opened", { leagueId });
  }, [leagueId]);

  // The newest board, read by the poller without making it re-subscribe.
  const stateRef = useRef<LiveDraftStateResponse | null>(null);
  useEffect(() => {
    stateRef.current = draftState;
  }, [draftState]);
  // One read at a time: a poll, a manual refresh and a draft switch never overlap, and an answer
  // that was started for another draft (or lens) is dropped instead of overwriting this one.
  const inFlightRef = useRef<AbortController | null>(null);

  const fetchSnapshot = useCallback(async () => {
    if (!selectedDraftId || inFlightRef.current) return;
    const controller = new AbortController();
    inFlightRef.current = controller;
    try {
      const result = await api.getLiveDraftState(leagueId, selectedDraftId, lens, controller.signal);
      if (controller.signal.aborted) return;
      // coridian_, 2026-10-18: "Live draft needs to be locked." A Free
      // caller's discovery.is_premium already keeps LiveDraftContent from
      // ever rendering the board, but this poll still runs underneath it
      // (selectedDraftId gets set from the still-ungated drafts list) —
      // the locked response has no rankings/team_rankings at all, so skip
      // the diff/map entirely instead of crashing on undefined.
      if (!result.is_premium) {
        setDraftState(result);
        setStateError(null);
        return;
      }
      const movement = diffRankMovement(result.rankings, previousRanksRef.current);
      const teamMovement = diffTeamRankMovement(result.team_rankings, previousTeamRanksRef.current);
      previousRanksRef.current = ranksById(result.rankings);
      previousTeamRanksRef.current = teamRanksById(result.team_rankings);
      setDraftState({
        ...result,
        rankings: result.rankings.map((row) => ({ ...row, movement: movement[row.player_id] ?? 0 })),
        team_rankings: result.team_rankings.map((row) => ({
          ...row,
          movement: teamMovement[String(row.roster_id)] ?? 0,
        })),
      });
      setStateError(null);
    } catch {
      if (controller.signal.aborted) return;
      // A failed poll never blanks a loaded board (same degradation as the Streamlit route): the last
      // board stays and a plain "could not refresh, Retry" strip shows above it.
      setStateError(stateRef.current ? LIVE_DRAFT_REFRESH_FAILED : LIVE_DRAFT_LOAD_FAILED);
    } finally {
      if (inFlightRef.current === controller) inFlightRef.current = null;
    }
  }, [leagueId, selectedDraftId, lens]);

  useEffect(() => {
    if (!selectedDraftId) return;
    const poll = () => {
      // A hidden tab does not poll; a finished draft does not either (re-checked every tick, since a draft can finish mid-session).
      if (typeof document !== "undefined" && document.hidden) return;
      if (stateRef.current?.status === "complete") return;
      void fetchSnapshot();
    };
    poll();
    const interval = setInterval(poll, POLL_INTERVAL_MS);
    const onVisible = () => {
      if (!document.hidden) poll();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      inFlightRef.current?.abort();
      inFlightRef.current = null;
    };
  }, [selectedDraftId, fetchSnapshot]);

  return (
    <LiveDraftContent
      leagueId={leagueId}
      leagueName={leagueName}
      discovery={discovery}
      selectedDraftId={selectedDraftId}
      onSelectDraft={(draftId) => {
        previousRanksRef.current = {};
        previousTeamRanksRef.current = {};
        inFlightRef.current?.abort();
        inFlightRef.current = null;
        stateRef.current = null;
        setDraftState(null);
        setStateError(null);
        setSelectedDraftId(draftId);
      }}
      state={draftState}
      stateError={stateError}
      onRefresh={() => {
        fetchSnapshot();
      }}
      lens={lens}
      embedded
    />
  );
}
