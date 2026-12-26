import type { BasketballGame, BasketballPick, BasketballWeek } from "./basketball.ts";

/** Made-up test data for the My week tests (names are invented). */
export function game(id: string, tip: string, over: Partial<BasketballGame> = {}): BasketballGame {
  return { game_id: id, tip_utc: tip, status: "scheduled", home_team_id: "BOS", away_team_id: "DEN", opponent_team_id: "DEN", is_home: false, can_pick: true, ...over };
}

export function pick(id: string, name: string, over: Partial<BasketballPick> = {}): BasketballPick {
  // Midday UTC: the same weekday in every timezone from UTC-11 to UTC+12, so tests do not depend on the runner's zone.
  const g1 = game(`${id}-g1`, "2027-01-07T11:00:00Z");
  const g2 = game(`${id}-g2`, "2027-01-08T00:30:00Z", { opponent_team_id: "MIA", is_home: true });
  return {
    player_id: id,
    name,
    team_id: "BOS",
    pos: "G",
    availability: "available",
    state: "open",
    can_change: true,
    game: g1,
    lock_utc: g1.tip_utc,
    locks_in_seconds: 100000,
    source: "auto",
    confirmed: false,
    reason_code: "rested",
    reason_text: "Rested two days and he plays big minutes here.",
    void_reason: "",
    reopened: false,
    points: null,
    options: [g1, g2],
    ...over,
  };
}

export function week(picks: BasketballPick[], over: Partial<BasketballWeek> = {}): BasketballWeek {
  return {
    ok: true,
    reason: "",
    season: "2026-27",
    mode: "beginner",
    now_utc: "2027-01-05T10:00:00Z",
    squad_size: picks.length,
    scoring_version: "v1",
    period: { period_id: "w9", label: "Week 9", kind: "week", start_utc: "2027-01-05T05:00:00Z", end_utc: "2027-01-12T05:00:00Z" },
    week_score: 0,
    picks,
    ...over,
  };
}
