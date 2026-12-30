"use client";

import { useEffect, useMemo, useReducer, useState } from "react";

import { AccentCard } from "@/components/AccentCard";
import { Button } from "@/components/Button";
import { api, type TeamStance } from "@/lib/api";
import {
  DIRECTION_CHECKIN_INITIAL,
  directionChangedMessage,
  directionCheckinReducer,
  directionSwitchLabel,
  type DirectionCheckinAction,
  type DirectionCheckinOption,
} from "@/lib/directionCheckin";
import {
  deadlineCardDue,
  detectSeasonSplash,
  needsStandings,
  playoffField,
  seasonCalendar,
  type SeasonCalendar,
  type StandingsFacts,
} from "@/lib/seasonMomentsView";
import { useFirstRunPrompt } from "@/lib/useFirstRunPrompt";
import { SeasonMomentSplash } from "@/components/SeasonMomentSplash";
import { Icon } from "@/components/ui/Icon";

/** The real standings the playoff splashes read: every team's record / seed / points, which one is mine, who I play. */
async function readStandings(leagueId: string, lens: string, playoffTeams: number | null): Promise<StandingsFacts | null> {
  const [rankings, matchup] = await Promise.all([api.getTeamRankings(leagueId, lens), api.getLeagueMatchup(leagueId, lens)]);
  const myRosterId = matchup.my_team?.roster_id ?? null;
  if (!rankings.standings_available || !myRosterId) return null;
  return {
    teams: rankings.teams.map((t) => ({
      rosterId: t.roster_id,
      name: t.team_name || t.owner_name || "Team",
      avatarId: t.avatar_url,
      wins: t.wins,
      losses: t.losses,
      ties: t.ties,
      recordLabel: t.record_label,
      pointsFor: t.points_for,
      standingRank: t.standing_rank,
    })),
    myRosterId,
    opponentRosterId: matchup.opponent?.roster_id ?? null,
    playoffTeams: playoffTeams ?? rankings.playoff_teams,
  };
}

/**
 * Dashboard direction check-in. A few times a season (start of season,
 * midseason, trade deadline, playoff push) the server says whether to ask if
 * the declared Team Situation still fits, and writes the words (see
 * lib/directionCheckin.ts and modules/direction_checkin.py). Answering goes
 * through the normal Team Situation write; every answer, a dismissal included,
 * ends that moment for the season, so there is no nag loop. Self-fetching and
 * silent on any failure: a Dashboard extra must never block or break the page.
 */
export function DirectionCheckinCard({ leagueId, leagueName = "", lens, onChanged }: { leagueId: string; leagueName?: string; lens: string; onChanged?: () => void }) {
  const [state, dispatch] = useReducer(directionCheckinReducer, DIRECTION_CHECKIN_INITIAL);
  const [calendar, setCalendar] = useState<SeasonCalendar | null>(null);
  const [standings, setStandings] = useState<StandingsFacts | null>(null);
  const [splashDone, setSplashDone] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .getDirectionCheckin(leagueId)
      .then((response) => {
        if (cancelled) return;
        setCalendar(seasonCalendar(response?.calendar));
        dispatch({ type: "loaded", response });
      })
      .catch(() => {
        if (!cancelled) dispatch({ type: "loaded", response: null });
      });
    return () => {
      cancelled = true;
    };
  }, [leagueId]);

  // The playoff splashes need the real standings, read only in the playoff-start week.
  const wantStandings = calendar !== null && needsStandings(calendar);
  const playoffTeams = calendar?.playoff_teams ?? null;
  useEffect(() => {
    if (!wantStandings) return;
    let cancelled = false;
    readStandings(leagueId, lens, playoffTeams)
      .then((facts) => {
        if (!cancelled) setStandings(facts);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [leagueId, lens, wantStandings, playoffTeams]);

  // One splash at a time: the most recent moment due (lib/seasonMomentsView.ts detectSeasonSplash).
  const halfwayPrompt = state.phase === "ready" && state.prompt.moment === "midseason" ? state.prompt : null;
  const splashKind = useMemo(
    () => (calendar && !splashDone ? detectSeasonSplash({ calendar, halfwayDue: halfwayPrompt !== null, inPlayoffField: standings ? (playoffField(standings)?.inField ?? null) : null }) : null),
    [calendar, splashDone, halfwayPrompt, standings],
  );

  // One first-run prompt above the fold: yields to Start here (lib/firstRunFlow.ts).
  const wantsSlot = state.phase === "ready" || state.phase === "saving" || state.phase === "changed" || splashKind !== null;
  const mayShow = useFirstRunPrompt("direction_checkin", wantsSlot);
  if (!mayShow) return null;

  if (splashKind && calendar) {
    return (
      <SeasonMomentSplash
        leagueId={leagueId}
        leagueName={leagueName}
        kind={splashKind}
        calendar={calendar}
        prompt={halfwayPrompt}
        standings={standings}
        onFinished={() => {
          setSplashDone(true);
          dispatch({ type: "answered", action: "dismissed" });
        }}
      />
    );
  }

  if (state.phase === "changed") {
    return (
      <AccentCard accent="var(--color-accent)" compact as="section" data-testid="direction-checkin-done">
        <p className="m-0 text-sm" role="status">{directionChangedMessage(state.label)}</p>
      </AccentCard>
    );
  }
  if (state.phase !== "ready" && state.phase !== "saving") return null;
  const { prompt } = state;
  // The midseason moment is the splash above; the deadline check-in yields to the Today deadline card when that is showing.
  if (prompt.moment === "midseason" && calendar) return null;
  if (prompt.moment === "trade_deadline" && calendar && deadlineCardDue(calendar)) return null;
  const saving = state.phase === "saving";
  const error = state.phase === "ready" ? state.error : "";

  async function record(action: DirectionCheckinAction) {
    try {
      await api.answerDirectionCheckin(leagueId, prompt.momentKey, action);
    } catch {
      // Only used to avoid asking again; the answer itself already took effect.
    }
  }

  async function answer(action: "kept" | "dismissed") {
    dispatch({ type: "save" });
    await record(action);
    dispatch({ type: "answered", action });
  }

  async function change(option: DirectionCheckinOption) {
    dispatch({ type: "save" });
    try {
      await api.setTeamStance(leagueId, option.value as TeamStance);
    } catch {
      dispatch({ type: "failed" });
      return;
    }
    await record("changed");
    dispatch({ type: "answered", action: "changed", label: option.label });
    onChanged?.();
  }

  return (
    <AccentCard accent="var(--color-accent)" as="section" data-testid="direction-checkin" aria-label="Direction check-in">
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h2 className="m-0" style={{ font: "var(--font-card-title)" }}>{prompt.headline}</h2>
          <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{prompt.body}</p>
        </div>
        <button
          type="button"
          aria-label="Dismiss direction check-in"
          disabled={saving}
          onClick={() => void answer("dismissed")}
          className="tap-link justify-center shrink-0 text-sm"
          style={{ minWidth: "var(--touch-target-min)", color: "var(--color-text-muted)" }}
        >
          <Icon name="close" size="sm" />
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" loading={saving} disabled={saving} onClick={() => void answer("kept")}>{prompt.keepLabel}</Button>
        {prompt.options.map((option) => (
          <Button key={option.value} size="sm" variant="secondary" disabled={saving} onClick={() => void change(option)}>
            {directionSwitchLabel(option)}
          </Button>
        ))}
        <Button size="sm" variant="ghost" disabled={saving} onClick={() => void answer("dismissed")}>{prompt.dismissLabel}</Button>
      </div>
      {error ? <p className="m-0 text-xs" role="alert" style={{ color: "var(--color-danger)" }}>{error}</p> : null}
    </AccentCard>
  );
}
