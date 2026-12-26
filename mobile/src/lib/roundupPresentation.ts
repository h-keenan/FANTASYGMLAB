import type { AccentToken } from './destinationAccents.generated.ts';

/** Pure copy/tone helpers for the Weekly Roundup tab. Twin of
 * web-next/src/lib/roundupPresentation.ts (keep in sync). Type-only shapes
 * are declared structurally so this runs under node:test without api.ts. */
export type RoundupPredictability = 'foreseeable' | 'coin_flip' | 'unforeseeable';

export interface SwapLineInput {
  started: { name: string; points: number };
  benched: { name: string; points: number };
}

export const PREDICTABILITY_LABEL: Record<RoundupPredictability, string> = {
  foreseeable: 'Foreseeable',
  coin_flip: 'Coin flip',
  unforeseeable: 'Unforeseeable',
};

/** One fixed semantic token per tag, never red (no red verdicts): foreseeable = diagnostic, coin flip = warning, unforeseeable = information. */
export function predictabilityToken(tag: RoundupPredictability): AccentToken {
  if (tag === 'foreseeable') return 'diagnostic';
  if (tag === 'coin_flip') return 'warning';
  return 'information';
}

export function formatPoints(value: number | null | undefined): string {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(1) : '0.0';
}

export function swapLine(swap: SwapLineInput): string {
  return `${swap.started.name} (${formatPoints(swap.started.points)}) over ${swap.benched.name} (${formatPoints(swap.benched.points)})`;
}

const REASON_MESSAGES: Record<string, { title: string; subtitle: string }> = {
  no_completed_week: {
    title: 'No roundup yet',
    subtitle: "Your roundup appears once a week of games is final. Check back after the week's matchups finish scoring.",
  },
  no_matchup_data: {
    title: 'No lineup on record for this week',
    subtitle: 'Sleeper has no lineup for your team in this week, so there is nothing to compare.',
  },
  unsupported_platform: {
    title: 'Roundup is not available for this league type yet',
    subtitle: 'The weekly roundup needs Sleeper lineup history. ESPN, Fleaflicker and MFL leagues are not supported yet.',
  },
  no_sleeper_username_linked: {
    title: 'Link your Sleeper account',
    subtitle: 'Link your Sleeper username in Account so we can find your team in this league.',
  },
  not_a_member_of_league: {
    title: 'We could not find your team',
    subtitle: 'Your linked Sleeper account does not own a team in this league.',
  },
};

export function roundupReasonMessage(reason: string): { title: string; subtitle: string } {
  return (
    REASON_MESSAGES[reason] ?? {
      title: 'Roundup is not ready',
      subtitle: 'We could not build your roundup right now. Try again in a moment.',
    }
  );
}

export function roundupWeeks(maxWeek: number): number[] {
  return Array.from({ length: Math.max(0, Math.floor(maxWeek)) }, (_, i) => i + 1);
}

/** Bar width (0..100) for a week's bench regret against the season's worst week. */
export function regretBarPercent(left: number, worst: number): number {
  if (!(worst > 0) || !(left > 0)) return 0;
  return Math.max(4, Math.min(100, Math.round((left / worst) * 100)));
}

// SHARED BEGIN roundup-bench-cards
export interface BenchCardPlayerInput {
  name: string;
  points: number;
}

export interface BenchCardBeatInput extends BenchCardPlayerInput {
  margin: number;
  beat: BenchCardPlayerInput & { slot_label: string };
}

export interface BenchCalloutInput {
  week: number;
  lost_by: number;
  left_on_bench: number;
  your_score: number;
  opponent_score: number;
  flip_players: { name: string }[];
}

export const BENCH_CARD_COPY = {
  decent: {
    title: 'Bench players with decent scores',
    subtitle: 'Judged against what each position scored in your league this week.',
  },
  beat: {
    title: 'Bench players who beat a starter',
    subtitle: 'Only players who could have taken that starting spot.',
  },
  calloutKicker: 'Points left on the bench',
};

export const MAX_BENCH_CARD_ITEMS = 3;

/** The items a bench card shows: nothing when the server sent none (older backends, quiet weeks), never more than three. */
export function benchCardItems<T>(items: readonly T[] | null | undefined): T[] {
  return Array.isArray(items) ? items.slice(0, MAX_BENCH_CARD_ITEMS) : [];
}

export function beatStarterNote(item: BenchCardBeatInput): string {
  return `Started ${item.beat.name} at ${item.beat.slot_label}, scored ${formatPoints(item.beat.points)}`;
}

export function beatMarginLabel(item: BenchCardBeatInput): string {
  return `+${formatPoints(item.margin)} over starter`;
}

/** The two numbers in 'You lost by X and left Y on the bench.' The client colors them: X plain, Y green. */
export function calloutNumbers(callout: BenchCalloutInput): { lostBy: string; left: string } {
  return { lostBy: formatPoints(callout.lost_by), left: formatPoints(callout.left_on_bench) };
}

export function calloutDetail(callout: BenchCalloutInput): string {
  const names = callout.flip_players.map((p) => p.name);
  const final = `Final: ${formatPoints(callout.your_score)} to ${formatPoints(callout.opponent_score)}.`;
  const flipped = `would have flipped Week ${callout.week} into a win.`;
  if (names.length === 0) return `Your best possible lineup ${flipped} ${final}`;
  const who = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  const count = ['', 'one of your starters', 'two of your starters', 'three of your starters'][Math.min(names.length, 3)];
  return `Starting ${who} instead of ${count} ${flipped} ${final}`;
}
// SHARED END roundup-bench-cards
