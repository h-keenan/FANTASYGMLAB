/**
 * Basketball week recap: everything the recap screen and its share card show, as pure functions of the My week payload
 * (lib/basketball.ts). Byte-identical twin of mobile/src/lib/basketballRecap.ts.
 * Built only from settled picks: best pick, re-picked tags, average pick and one lesson. Voided picks that scored 0 and
 * picks with no game are not in it. Every count comes from the response; nothing assumes a squad size or games per week.
 */
import type { BasketballPick, BasketballWeek } from "./basketball.ts";
import { bbDayShort, bbTeamLabel, bbWeekLabel } from "./basketballView.ts";

export const BB_RECAP_PATH = "/basketball/recap";

export const BB_RECAP_COPY = {
  title: "Week recap",
  back: "Back to my week",
  entry: "See your week recap",
  yourWeek: "Your week",
  averagePick: "Average pick",
  bestPick: "Best pick",
  repicked: "Re-picked",
  lessonTitle: "One lesson",
  share: "Share your week",
  shareTitle: "Share your week",
  shareKind: "Week recap",
  shareFooter: "Play basketball picks on FantasyDesk",
  emptyTitle: "Your recap is not ready yet",
  emptyBody: "It shows up once every pick this week has settled.",
  unavailableTitle: "Basketball is not available yet",
  unavailableBody: "This feature is not turned on for your account.",
  loadFailed: "We could not load your recap.",
  signIn: "Sign in to see your recap",
  shareFilename: "fantasydesk-week-recap.png",
} as const;

export interface BbRecapRow {
  playerId: string;
  name: string;
  pos: string;
  team: string;
  /** "Thu vs CHI": the settled game's day and opponent. */
  game: string;
  points: number;
  /** "48.2". */
  pointsText: string;
  best: boolean;
  repicked: boolean;
}

export interface BbRecap {
  weekLabel: string;
  /** "214.6": the settled picks' points added up. */
  total: string;
  count: number;
  /** "points from 6 picks". */
  countLabel: string;
  /** "Average pick: 35.8 points." */
  average: string;
  rows: BbRecapRow[];
  /** One sentence about the best pick, or "" when there is no best pick to learn from. */
  lesson: string;
}

const round1 = (n: number) => Math.round(n * 10) / 10;
const fmt = (n: number) => round1(n).toFixed(1);

/** A pick that counts toward the recap: settled with a real score. */
function isScored(p: BasketballPick): boolean {
  return p.state === "settled" && p.points != null && Number.isFinite(p.points);
}

/** Every pick is settled, has no game this week, or is voided with no game left. Until then the week is still moving. */
export function bbWeekIsComplete(week: Pick<BasketballWeek, "picks">): boolean {
  if (week.picks.length === 0) return false;
  return week.picks.every((p) => p.state === "settled" || p.state === "no_game" || (p.state === "voided" && !p.can_change));
}

/** The one line of advice, from why the best pick was chosen. A pick the user chose themselves says so instead. */
export function bbLesson(best: BasketballPick, short: (name: string) => string): string {
  const who = short(best.name);
  if (best.source === "user") return `You chose ${who}'s game and it scored the most this week. Your own read of the schedule paid off.`;
  switch (best.reason_code) {
    case "rested":
    case "home_rested":
      return `${who} scored the most in the game we picked because he was rested. Days off before a game are worth a look.`;
    case "avoids_back_to_back":
      return `${who} scored the most in a game before a back-to-back. A healthy game before a day he may sit is worth a look.`;
    case "only_game":
    case "few_games":
      return `${who} had few games this week, so the one that counted mattered. On short weeks, check the schedule before you change a pick.`;
    case "best_setup":
      return `${who} scored the most in the game we picked as his best setup. Rest and schedule are worth a look each week.`;
    default:
      return "";
  }
}

/** The recap, or null while nothing has settled. Rows are best first. */
export function bbBuildRecap(week: BasketballWeek, short: (name: string) => string, tz?: string): BbRecap | null {
  const scored = week.picks.filter(isScored);
  if (scored.length === 0) return null;
  const sorted = [...scored].sort((a, b) => (b.points as number) - (a.points as number));
  const total = scored.reduce((sum, p) => sum + (p.points as number), 0);
  const bestId = scored.length > 1 ? sorted[0].player_id : "";
  const rows: BbRecapRow[] = sorted.map((p) => ({
    playerId: p.player_id,
    name: p.name,
    pos: p.pos,
    team: bbTeamLabel(p.team_id),
    game: p.game ? `${bbDayShort(p.game, tz)} ${p.game.is_home ? "vs" : "at"} ${bbTeamLabel(p.game.opponent_team_id)}` : "",
    points: p.points as number,
    pointsText: fmt(p.points as number),
    best: p.player_id === bestId,
    repicked: p.reopened,
  }));
  const bestPick = bestId ? sorted[0] : null;
  return {
    weekLabel: bbWeekLabel(week.period, tz),
    total: fmt(total),
    count: scored.length,
    countLabel: `points from ${scored.length} ${scored.length === 1 ? "pick" : "picks"}`,
    average: `${BB_RECAP_COPY.averagePick}: ${fmt(total / scored.length)} points.`,
    rows,
    lesson: bestPick ? bbLesson(bestPick, short) : "",
  };
}

/** Plain-text share lines (the fallback when an image cannot be shared). */
export function bbRecapShareLines(recap: BbRecap, short: (name: string) => string): string[] {
  const best = recap.rows.find((r) => r.best);
  return [
    `${recap.weekLabel.split(" · ")[0] || "My week"}: ${recap.total} ${recap.countLabel}.`,
    recap.average,
    ...(best ? [`${BB_RECAP_COPY.bestPick}: ${short(best.name)}, ${best.pointsText}.`] : []),
    `${BB_RECAP_COPY.shareFooter}.`,
  ];
}
