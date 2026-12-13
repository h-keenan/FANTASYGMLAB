"use client";

import { useEffect, useState } from "react";

import { PlayerTrendCard } from "@/components/player/PlayerTrendCard";
import { SkeletonBlock } from "@/components/Skeleton";
import { api, type RatingHistoryResponse } from "@/lib/api";
import { bestEffort } from "@/lib/bestEffort";

/** The signed-in trend card: fetches the stored daily snapshots (GET /v1/players/{id}/rating-history, 365 days) once; the card slices 30 / 90 / 1Y itself. */
export function PlayerTrendLive({ playerId, name, currentRating, bare = false, hideWhenUnavailable = false, onHistory }: { playerId: string; onHistory?: (history: RatingHistoryResponse | null) => void; name: string; currentRating?: number | null; bare?: boolean; hideWhenUnavailable?: boolean }) {
  const [state, setState] = useState<{ id: string; history: RatingHistoryResponse | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .getPlayerRatingHistory(playerId, 365)
      .then((history) => {
        if (!cancelled) {
          setState({ id: playerId, history });
          onHistory?.(history);
        }
      })
      .catch((error) => {
        bestEffort("player_trend")(error);
        if (!cancelled) {
          setState({ id: playerId, history: null });
          onHistory?.(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [playerId]); // eslint-disable-line react-hooks/exhaustive-deps -- onHistory is a stable setter

  if (!state || state.id !== playerId) return <SkeletonBlock height={220} />;
  const { history } = state;
  if (hideWhenUnavailable && (!history || history.status === "unavailable")) return null;
  return (
    <PlayerTrendCard
      points={history?.points ?? []}
      status={history?.status ?? "unavailable"}
      firstDate={history?.first_date}
      currentRating={currentRating ?? history?.current_rating ?? null}
      name={name}
      bare={bare}
    />
  );
}
