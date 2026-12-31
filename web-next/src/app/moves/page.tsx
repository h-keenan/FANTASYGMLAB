"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { ErrorState } from "@/components/ErrorState";
import { LoadingScreen } from "@/components/LoadingScreen";
import { MovesContent } from "@/components/MovesContent";
import { useAuth } from "@/context/AuthContext";
import type { DeskMove } from "@/lib/deskTypes";
import { movesToShow } from "@/lib/deskView";
import { useDeskMoves } from "@/lib/deskWebStore";
import { sendSignedOutVisitorToSignIn } from "@/lib/landingEntry";
import { useRouter } from "@/lib/useAppRouter";

/** Best moves across all your leagues (the phone app's Moves tab): GET /v1/desk/moves, ranked, each row opens its league's page. */
export default function MovesPage() {
  const router = useRouter();
  const { session, loading: authLoading } = useAuth();
  useEffect(() => {
    if (!authLoading && !session) sendSignedOutVisitorToSignIn(router);
  }, [authLoading, session, router]);

  const { state, reload, toggle } = useDeskMoves(!authLoading && Boolean(session));
  const [saveFailed, setSaveFailed] = useState(false);
  const moves = state.snapshot.moves;
  const { list } = useMemo(() => movesToShow(moves, null, state.missing.moves), [moves, state.missing.moves]);
  // Kickoff text reads against the moment the list arrived.
  const now = state.snapshot.movesAt ?? 0;
  const onToggle = useCallback(
    async (m: DeskMove) => {
      setSaveFailed(false);
      const ok = await toggle(m.id, !m.done);
      if (!ok) setSaveFailed(true);
    },
    [toggle],
  );

  const loading = !moves && !state.loaded.moves && !state.failed.moves;
  if (authLoading || !session || loading) return <LoadingScreen label="Moves" layout="list" app />;
  if (!moves && state.failed.moves && !state.missing.moves) return <ErrorState message="Your moves did not load." onRetry={reload} />;
  return (
    <MovesContent
      moves={moves}
      list={list}
      missing={state.missing.moves}
      refreshFailed={Boolean(moves) && state.failed.moves}
      saveFailed={saveFailed}
      onRefresh={reload}
      onToggle={onToggle}
      now={now}
    />
  );
}
