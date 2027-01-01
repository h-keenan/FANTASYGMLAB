"use client";

import { toUserErrorMessage } from "@/lib/errorMessages";
import { PAGE_TITLES } from "@/lib/pageCopy";
import { PageTitle } from "@/components/PageTitle";
import { useState } from "react";

import { api, type GuessThePlayerLeaderboardEntry, type GuessThePlayerLeaderboardResponse } from "@/lib/api";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import { ToneBadge } from "@/components/ToneBadge";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { SkeletonList } from "@/components/Skeleton";

/**
 * League-scoped leaderboard across both Guess the Player mini-games' real,
 * persisted streaks (feature-brainstorm audit, coridian_ 2026-10-19, "do
 * it all"). Reachable from GuessThePlayerCard.tsx / GuessThePlayerNameMatchCard
 * .tsx's "League Leaderboard" link on Dashboard.
 *
 * Self-fetching (same pattern as the two Dashboard cards) rather than
 * threaded through a parent's data — this is its own standalone page, not
 * part of the Dashboard payload.
 *
 * "Leaguemates" here means the other FantasyDesk accounts that have this
 * SAME league saved, not every real Sleeper manager in the league (see
 * services/mobile_api_service.py's GET .../guess-the-player/leaderboard and
 * modules.guess_the_player_leaderboard's module docstring for exactly why)
 * — most real managers have no app account at all, so a league with real
 * data in Sleeper can still show an empty leaderboard here.
 */

type Mode = "stat_line" | "name_match";

const MODE_LABEL: Record<Mode, string> = {
  stat_line: "Whose Stats",
  name_match: "Who Is Who",
};

function LeaderboardRow({ entry }: { entry: GuessThePlayerLeaderboardEntry }) {
  return (
    <div
      className="flex items-center gap-3 py-2.5 px-1"
      style={{
        borderBottom: "var(--border-width-default) solid var(--color-border)",
        background: entry.is_viewer ? "var(--color-accent-soft)" : "transparent",
      }}
    >
      <span
        className="text-sm font-extrabold shrink-0 text-center"
        style={{ color: entry.rank === 1 ? "var(--color-accent)" : "var(--color-text-muted)", minWidth: "2.25rem" }}
      >
        {entry.rank}
      </span>
      <div className="flex-1 flex items-center gap-2 min-w-0">
        <span className="text-sm font-bold break-words" style={{ color: "var(--color-text-primary)" }}>
          {entry.display_name}
        </span>
        {entry.is_viewer ? (
          <ToneBadge label="You" color="var(--color-success)" />
        ) : null}
      </div>
      <div className="flex flex-col items-end shrink-0">
        <span className="text-sm font-extrabold" style={{ color: "var(--color-text-primary)" }}>
          {entry.current_streak} <span className="font-normal" style={{ color: "var(--color-text-muted)" }}>streak</span>
        </span>
        <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
          Best {entry.best_streak}
        </span>
      </div>
    </div>
  );
}

export function GuessThePlayerLeaderboardContent({ leagueId }: { leagueId: string }) {
  const [mode, setMode] = useState<Mode>("stat_line");
  // A failed re-read keeps the loaded board with a Retry strip; another league starts over (lib/loadState.ts).
  const { state: load, retry } = useRefreshableLoad<GuessThePlayerLeaderboardResponse>(
    () => api.getGuessThePlayerLeaderboard(leagueId),
    leagueId,
    0,
    (caught) => (toUserErrorMessage(caught, "Could not load the leaderboard.")),
  );

  if (load.status === "loading") {
    return (
      <main className="page-shell" data-testid="guess-the-player-leaderboard-loading"><SkeletonList label="the leaderboard" count={8} /></main>
    );
  }

  if (load.status === "error") return <ErrorState message={load.message} onRetry={retry} />;

  const data = load.data;
  // A partial answer (a missing mode or list) reads as an empty board, never a crash.
  const entries = data[mode]?.entries ?? [];

  return (
    <main className="page-shell">
      {load.refreshFailed ? <RefreshFailedStrip onRetry={retry} /> : null}
      <header className="flex flex-col gap-2">
        <PageTitle page={PAGE_TITLES.leagueLeaderboard} />
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          Guess the Player streaks in this league
        </p>
      </header>

      <div className="flex gap-2" role="tablist" aria-label="Leaderboard game">
        {(Object.keys(MODE_LABEL) as Mode[]).map((key) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={mode === key}
            onClick={() => setMode(key)}
            className="min-h-[var(--touch-target-min)] px-3 py-1.5 text-xs font-bold "
            style={{
              border: `var(--border-width-default) solid ${mode === key ? "var(--color-accent)" : "var(--color-border)"}`,
              color: mode === key ? "var(--color-accent)" : "var(--color-text-secondary)",
              background: mode === key ? "var(--color-accent-soft)" : "transparent",
            }}
          >
            {MODE_LABEL[key]}
          </button>
        ))}
      </div>

      {!data.configured ? (
        <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
          The leaderboard isn&apos;t available right now. Check back later.
        </p>
      ) : entries.length === 0 ? (
        <EmptyState title="Nobody else in this league has a FantasyDesk account yet. Invite your leaguemates to start a leaderboard." />
      ) : (
        <div className="flex flex-col" data-testid="guess-the-player-leaderboard-entries">
          {entries.map((entry) => (
            <LeaderboardRow key={entry.member_id} entry={entry} />
          ))}
        </div>
      )}
    </main>
  );
}
