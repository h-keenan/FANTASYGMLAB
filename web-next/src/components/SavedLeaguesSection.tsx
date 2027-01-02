"use client";

import { ARCHIVE_COPY, isArchivedRow, readSavedLeagues, restoreButtonLabel, restoreWithNotice, savedLeagueColumns } from "@/lib/archivedLeagues";
import { useEffect, useState } from "react";

import { Button } from "@/components/Button";
import { ErrorState } from "@/components/ErrorState";
import { LeagueCrest } from "@/components/LeagueCrest";
import { api } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import { useSettleSource } from "@/lib/useSettle";

type SavedLeague = { league_id: string; league_name: string | null; archived_at?: string | null };

/**
 * Account's "Saved leagues" list with removal. Archived leagues are listed too, labelled "Archived", with Restore and Remove: they hide
 * everywhere else but still use a plan spot, and the Archived section on Leagues is Pro only. Uses the same saved_leagues
 * read as FreeLeagueLimitNote and the same api.removeSavedLeague as
 * Portfolio, but is reachable on every plan (Portfolio is Pro-only, so a
 * Free user who saved the wrong league had no way to swap it). Mirrors
 * mobile's More > Saved leagues. Renders nothing until leagues load, and
 * when there are none; a failed read shows a retry row instead.
 */
export function SavedLeaguesSection() {
  const [leagues, setLeagues] = useState<SavedLeague[]>([]);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A failed read must not look like "no saved leagues" (the section would vanish and the user could not remove a wrong one).
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // The read has answered (leagues, none, or failed): the page waits for it, so this list never pushes Preferences down when it lands.
  const [answered, setAnswered] = useState(false);
  useSettleSource(answered);

  useEffect(() => {
    let cancelled = false;
    readSavedLeagues<SavedLeague>((withArchivedAt) =>
      Promise.resolve(supabase.from("saved_leagues").select(savedLeagueColumns("league_id, league_name", withArchivedAt)).order("is_default", { ascending: false })),
      "all",
    )
      .then(({ data, error: readError }) => {
        if (cancelled) return;
        setAnswered(true);
        if (readError || !data) {
          setLoadFailed(true);
          return;
        }
        setLoadFailed(false);
        setLeagues(data as SavedLeague[]);
      })
      .catch(() => {
        if (cancelled) return;
        setAnswered(true);
        setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const [restoringId, setRestoringId] = useState<string | null>(null);
  const restore = async (leagueId: string) => {
    setRestoringId(leagueId);
    await restoreWithNotice(
      async (id) => {
        const result = await api.restoreSavedLeague(id);
        if (!result.ok) return false;
        setLeagues((prev) => prev.map((league) => (league.league_id === id ? { ...league, archived_at: null } : league)));
        return true;
      },
      leagueId,
      setError,
    );
    setRestoringId(null);
  };

  const remove = (leagueId: string) => {
    setBusyId(leagueId);
    setError(null);
    api
      .removeSavedLeague(leagueId)
      .then((result) => {
        if (result.ok) {
          setLeagues((prev) => prev.filter((league) => league.league_id !== leagueId));
          setConfirmingId(null);
        } else {
          setError("Could not remove that league right now. Please try again in a moment.");
        }
      })
      .catch(() => setError("Could not remove that league right now. Please try again in a moment."))
      .finally(() => setBusyId(null));
  };

  if (loadFailed && leagues.length === 0) return <ErrorState compact onRetry={() => setAttempt((n) => n + 1)} message="Could not load your saved leagues" />;
  if (leagues.length === 0) return null;

  return (
    <section className="flex flex-col gap-2" aria-labelledby="account-saved-leagues-heading">
      <h2
        id="account-saved-leagues-heading"
        className="text-xs font-bold  px-1"
        style={{ color: "var(--color-text-muted)", letterSpacing: "0.03em" }}
      >
        Saved leagues
      </h2>
      {error ? (
        <p role="alert" className="text-xs" style={{ color: "var(--color-warning)" }}>
          {error}
        </p>
      ) : null}
      <ul className="enter-list glass-surface flex flex-col">
        {leagues.map((league, index) => (
          <li
            key={league.league_id}
            className="flex flex-col gap-2 px-4 py-3"
            style={index === 0 ? undefined : { borderTop: "var(--border-width-default) solid var(--color-border)" }}
          >
            <div className="flex items-center gap-3 text-sm">
              <LeagueCrest leagueId={league.league_id} name={league.league_name} size={32} />
              <span className="font-semibold min-w-0 flex-1 break-words">{(league.league_name ?? "").trim() || "Unnamed league"}</span>
              {isArchivedRow(league) ? (
                <span className="text-xs font-bold" style={{ color: "var(--color-text-muted)" }}>
                  Archived
                </span>
              ) : null}
              {isArchivedRow(league) ? (
                <Button variant="secondary" size="sm" loading={restoringId === league.league_id} aria-label={restoreButtonLabel(league.league_name)} onClick={() => void restore(league.league_id)}>
                  {ARCHIVE_COPY.restore}
                </Button>
              ) : null}
              {confirmingId === league.league_id ? null : (
                <button
                  type="button"
                  onClick={() => setConfirmingId(league.league_id)}
                  className="text-xs font-bold text-right min-h-[var(--touch-target-min)]"
                  style={{ color: "var(--color-text-muted)" }}
                >
                  Not your league? Remove
                </button>
              )}
            </div>
            {confirmingId === league.league_id ? (
              <div className="flex flex-col gap-2">
                <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
                  Remove this league from your saved leagues? You can add it again later.
                </p>
                <div className="flex items-center gap-2">
                  <Button variant="danger" size="sm" loading={busyId === league.league_id} onClick={() => remove(league.league_id)}>
                    {busyId === league.league_id ? "Removing…" : "Confirm remove"}
                  </Button>
                  <Button variant="secondary" size="sm" disabled={busyId === league.league_id} onClick={() => setConfirmingId(null)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
