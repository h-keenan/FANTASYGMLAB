"use client";

// What a screen reader hears in a draft room (friends league and solo), web only. The visible clock is not a live region; this
// hook is the only thing that speaks, through the shared announcer (lib/announcer.ts):
//   - "You are on the clock." once, when your turn starts (not when the room opens with old state);
//   - each pick once, and quick AI picks that land together are ONE message;
//   - "30 seconds left" and "10 seconds left" on YOUR clock only, once each per turn.

import { useEffect, useRef } from "react";

import { announce } from "@/lib/announcer";

export interface DraftAnnouncePick {
  pick_no: number;
  team_id: string;
  player: { name: string };
}

/** Picks landing within this long of each other are spoken as one message. */
export const PICK_BATCH_MS = 700;
export const ON_CLOCK_MESSAGE = "You are on the clock.";
export const CLOCK_WARNINGS = [30, 10] as const;

export function draftPicksMessage(picks: ReadonlyArray<DraftAnnouncePick>, teamName: (teamId: string) => string): string {
  if (picks.length === 0) return "";
  const line = (pick: DraftAnnouncePick) => `Pick ${pick.pick_no}: ${teamName(pick.team_id)} took ${pick.player.name}.`;
  if (picks.length <= 3) return picks.map(line).join(" ");
  return `${picks.length} picks made. Latest: ${line(picks[picks.length - 1])}`;
}

/** The warning (30 or 10) that the clock just crossed, or null. Counting down from above the mark to at or under it. */
export function clockWarningCrossed(previous: number | null, current: number | null): (typeof CLOCK_WARNINGS)[number] | null {
  if (previous === null || current === null) return null;
  // The lowest mark crossed wins, so a clock that jumps past both says the more urgent one.
  for (const mark of [...CLOCK_WARNINGS].sort((a, b) => a - b)) {
    if (previous > mark && current <= mark && current > 0) return mark;
  }
  return null;
}

export function clockWarningMessage(mark: number): string {
  return `${mark} seconds left on your pick.`;
}

export function useDraftAnnouncements({
  ready,
  picks,
  teamName,
  onClock,
  secondsLeft,
}: {
  /** False until the room or draft has loaded: what is there when it becomes ready is old, not news. */
  ready: boolean;
  picks: ReadonlyArray<DraftAnnouncePick>;
  teamName: (teamId: string) => string;
  onClock: boolean;
  /** Seconds left on the pick clock, or null when there is none. Only used while it is your turn. */
  secondsLeft: number | null;
}): void {
  const teamNameRef = useRef(teamName);
  useEffect(() => {
    teamNameRef.current = teamName;
  }, [teamName]);

  // Picks: everything present when the room becomes ready is the baseline; later ones are spoken once, batched.
  const lastPickNo = useRef<number | null>(null);
  const pending = useRef<DraftAnnouncePick[]>([]);
  const timer = useRef<number | null>(null);
  useEffect(() => {
    if (!ready) return;
    const highest = picks.reduce((max, pick) => Math.max(max, pick.pick_no), 0);
    if (lastPickNo.current === null) {
      lastPickNo.current = highest;
      return;
    }
    const fresh = picks.filter((pick) => pick.pick_no > (lastPickNo.current ?? 0));
    if (fresh.length === 0) return;
    lastPickNo.current = highest;
    pending.current = [...pending.current, ...fresh].sort((a, b) => a.pick_no - b.pick_no);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      const batch = pending.current;
      pending.current = [];
      announce(draftPicksMessage(batch, (id) => teamNameRef.current(id)));
    }, PICK_BATCH_MS);
  }, [ready, picks]);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  // Your turn: once on the way in.
  const wasOnClock = useRef<boolean | null>(null);
  useEffect(() => {
    if (!ready) return;
    if (wasOnClock.current === false && onClock) announce(ON_CLOCK_MESSAGE);
    wasOnClock.current = onClock;
  }, [ready, onClock]);

  // Your clock: 30 and 10 seconds, once each, never per tick.
  const lastSeconds = useRef<number | null>(null);
  useEffect(() => {
    if (!ready || !onClock) {
      lastSeconds.current = null;
      return;
    }
    const mark = clockWarningCrossed(lastSeconds.current, secondsLeft);
    lastSeconds.current = secondsLeft;
    if (mark !== null) announce(clockWarningMessage(mark), mark <= 10 ? "assertive" : "polite");
  }, [ready, onClock, secondsLeft]);
}
