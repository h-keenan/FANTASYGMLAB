/**
 * What the draft room says out loud, and when (lib/useDraftAnnouncements.ts binds it to the screen reader). Pure so
 * `node --test` covers it.
 *
 *  - "You are on the clock" once per turn, not on every tick.
 *  - Each new pick once. Picks that land together (a run of quick AI picks) are ONE message, not a queue of them.
 *  - 30 and 10 seconds left, on the person's own clock only, once each per turn.
 *  - The first read is the room as it already stands: nothing is spoken for picks that were made before the screen opened.
 */
export type AnnouncePick = { id: string; text: string };
export type DraftAnnounceInput = {
  /** Picks made so far, oldest first, each with a stable id and a spoken line ("Pick 5: Sam takes J. Jefferson, WR"). */
  picks: AnnouncePick[];
  /** The person is the one picking now. */
  onClock: boolean;
  /** Seconds on the current clock, or null when there is none. */
  secondsLeft: number | null;
  /** Identifies the current turn (the pick number), so the once-per-turn messages reset when it moves. */
  turnKey: string | number | null;
};

export const CLOCK_WARNINGS = [30, 10] as const;

export type DraftAnnouncer = { next: (input: DraftAnnounceInput) => string[] };

export function createDraftAnnouncer(): DraftAnnouncer {
  let primed = false;
  const seen = new Set<string>();
  let turn: string | number | null = null;
  let toldOnClock = false;
  const warned = new Set<number>();
  return {
    next({ picks, onClock, secondsLeft, turnKey }) {
      const out: string[] = [];
      const fresh = picks.filter((p) => !seen.has(p.id));
      for (const p of picks) seen.add(p.id);
      if (turnKey !== turn) {
        turn = turnKey;
        toldOnClock = false;
        warned.clear();
      }
      if (!primed) {
        primed = true;
        // Already on the clock when the room opens: that is still news, but say it once and leave the old picks alone.
        if (onClock) {
          toldOnClock = true;
          markWarnings(secondsLeft, warned);
          out.push('You are on the clock.');
        }
        return out;
      }
      if (fresh.length === 1) out.push(fresh[0].text);
      else if (fresh.length > 1) out.push(`${fresh.length} new picks. ${fresh.map((p) => p.text).join(' ')}`);
      if (onClock && !toldOnClock) {
        toldOnClock = true;
        // A clock that starts already under a mark (a 25 second clock) does not announce the mark it started past.
        markWarnings(secondsLeft, warned);
        out.push('You are on the clock.');
      }
      if (onClock && secondsLeft !== null) {
        for (const mark of CLOCK_WARNINGS) {
          if (secondsLeft <= mark && !warned.has(mark)) {
            warned.add(mark);
            // A jump past 30 straight to 10 (a backgrounded app) says only the closer one.
            if (!CLOCK_WARNINGS.some((m) => m < mark && secondsLeft <= m)) out.push(`${mark} seconds left.`);
          }
        }
      }
      return out;
    },
  };
}

function markWarnings(secondsLeft: number | null, warned: Set<number>) {
  if (secondsLeft === null) return;
  for (const mark of CLOCK_WARNINGS) if (secondsLeft <= mark) warned.add(mark);
}
