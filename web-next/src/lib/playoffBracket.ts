/**
 * Where a team stands in its league's real playoff bracket (server: modules/playoff_bracket.py, read from Sleeper's
 * winners and losers brackets). "unknown" means the server could not read a bracket (playoffs not started, none
 * published, Sleeper down): callers then keep their existing behavior and never guess.
 */

export type PlayoffBracketStatus = "alive" | "bye" | "champion" | "eliminated" | "consolation" | "unknown";

export interface PlayoffBracket {
  status: PlayoffBracketStatus;
  /** The round the team is in (alive/bye), last played (eliminated) or won (champion); null when not applicable. */
  round: number | null;
  rounds: number | null;
}

const STATUSES: readonly PlayoffBracketStatus[] = ["alive", "bye", "champion", "eliminated", "consolation", "unknown"];

/** Defensive read of a payload's `playoff_bracket`; anything unreadable is "unknown", never a guess. */
export function readPlayoffBracket(raw: unknown): PlayoffBracket {
  if (!raw || typeof raw !== "object") return { status: "unknown", round: null, rounds: null };
  const r = raw as Record<string, unknown>;
  const status = STATUSES.find((s) => s === r.status) ?? "unknown";
  const whole = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);
  return { status, round: whole(r.round), rounds: whole(r.rounds) };
}

/** Out of title contention: playoff-run urgency never applies to this team. */
export function isOutOfPlayoffs(bracket: { status: PlayoffBracketStatus } | null | undefined): boolean {
  return bracket?.status === "eliminated" || bracket?.status === "consolation";
}

/** The no-opponent line on the Matchup page. "Bye" is only ever said when the bracket itself says bye. */
export function matchupByeMessage(raw: unknown): string {
  const bracket = readPlayoffBracket(raw);
  switch (bracket.status) {
    case "bye":
      return bracket.round
        ? `Your seed earned a bye this round. Your first game is round ${bracket.round}.`
        : "Your seed earned a bye this round.";
    case "eliminated":
    case "consolation":
      return "Your team is out of the playoff bracket, so there's no game for it this week.";
    case "champion":
      return "Your team won the championship. There's no game left to play.";
    default:
      return "You're not paired against anyone this week.";
  }
}
