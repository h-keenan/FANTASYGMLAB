// Twin file: web-next/src/lib/simCardStylesFixtures.ts and mobile/src/lib/simCardStylesFixtures.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Fixture answers for the card style pages (made up, nothing here is real data). The tests of both platforms use them, and they are the answers
// to intercept to take pictures: GET /v1/sim/leagues/card-styles for the picker, GET /v1/sim/leagues/profile/{id} for the card itself.
import type { CardStyleOption, CardStylesResponse } from "./simCardStyles.ts";
import type { PublicProfile } from "./simLeagueRanks.ts";

type Row = Omit<CardStyleOption, "state">;

const ROWS: Row[] = [
  { id: "starter", name: "Plain", how: "Everyone", need: "", pro_only: false },
  { id: "bronze", name: "Bronze", how: "Bronze rank", need: "Reach Bronze rank", pro_only: false },
  { id: "steel", name: "Steel", how: "Silver rank", need: "Reach Silver rank", pro_only: false },
  { id: "gold_edge", name: "Gold edge", how: "Gold rank", need: "Reach Gold rank", pro_only: false },
  { id: "platinum", name: "Platinum", how: "Platinum rank", need: "Reach Platinum rank", pro_only: false },
  { id: "diamond", name: "Diamond", how: "Diamond rank", need: "Reach Diamond rank", pro_only: false },
  { id: "gold_foil", name: "Gold foil", how: "Pro", need: "Pro only", pro_only: true },
  { id: "daily_champion", name: "Daily champion", how: "Daily Season title", need: "Win a Daily Season", pro_only: false },
  { id: "gauntlet_champion", name: "Gauntlet champion", how: "Gauntlet title", need: "Win The Gauntlet", pro_only: false },
];

/** The server's answer for a person who has these styles open and wears `chosen` (the server rule: the saved choice, else the best earned). */
function answer(open: string[], chosen: string, saved: string | null = chosen): CardStylesResponse {
  return {
    ok: true,
    reason: "",
    styles: ROWS.map((r) => ({ ...r, need: open.includes(r.id) || r.id === chosen ? "" : r.need, state: r.id === chosen ? "chosen" : open.includes(r.id) ? "unlocked" : "locked" })),
    chosen,
    saved,
    looks_only: true,
    label: "Looks only",
    plan_checked: true,
  };
}

/** Nothing earned yet: only the plain card. */
export const STYLES_NOTHING_EARNED: CardStylesResponse = answer(["starter"], "starter", null);
/** Silver rank: Plain, Bronze and Steel are open; Steel is in use. */
export const STYLES_SOME_EARNED: CardStylesResponse = answer(["starter", "bronze", "steel"], "steel");
/** Silver rank and Pro: Gold foil is open and in use. */
export const STYLES_PRO_ACTIVE: CardStylesResponse = answer(["starter", "bronze", "steel", "gold_foil"], "gold_foil");
/** Pro ended: Gold foil is locked again, the card wears Steel (the best earned), and Gold foil comes back with Pro. */
export const STYLES_PRO_LAPSED: CardStylesResponse = answer(["starter", "bronze", "steel"], "steel", "gold_foil");
/** Won The Gauntlet: its style is open and in use next to the rank styles. */
export const STYLES_GAUNTLET_CHAMPION: CardStylesResponse = answer(["starter", "bronze", "steel", "gold_edge", "gauntlet_champion"], "gauntlet_champion");
/** The plan could not be read: Gold foil says so and the rest is as earned. */
export const STYLES_PLAN_UNKNOWN: CardStylesResponse = {
  ...STYLES_SOME_EARNED,
  plan_checked: false,
  styles: STYLES_SOME_EARNED.styles?.map((s) => (s.id === "gold_foil" ? { ...s, need: "Could not check your plan. Try again." } : s)),
};
/** A failed read (the server could not load them): the page says so and offers Try again. */
export const STYLES_FAILED: CardStylesResponse = { ok: false, reason: "card_styles_failed", message: "Could not load card styles. Try again." };
/** The table is not set up: the section is hidden. */
export const STYLES_UNAVAILABLE: CardStylesResponse = { ok: false, reason: "card_styles_unavailable", message: "Card styles are not available yet." };
/** A choice the server refused. */
export const STYLES_LOCKED_REFUSAL: CardStylesResponse = { ok: false, reason: "style_locked", message: "Platinum is locked. Reach Platinum rank." };

/** Someone else's profile (made up): a Silver II team on the Steel card. */
export const OTHER_PROFILE: PublicProfile = {
  public_id: "Xk3mPq9aZt2L",
  team_name: "Harbor City Anchors",
  name_hidden: false,
  is_you: false,
  member_since: "2026-11",
  leagues_finished: 9,
  titles: 1,
  best_finish: { result: "champion", label: "Champion" },
  best_grade: "A",
  daily_finished: 3,
  daily_titles: 0,
  rank: { metal: "Silver", step: "II", label: "Silver II", points: 430, step_floor: 400, step_ceiling: 500, to_next: 70, next_label: "Silver I", top_step: false },
  peak_rank: { metal: "Silver", step: "II", label: "Silver II", points: 430, step_floor: 400, step_ceiling: 500, to_next: 70, next_label: "Silver I", top_step: false },
  badges: [{ kind: "champion", label: "Champion", date: "2026-12-14", league: "Ranked Dec 14" }],
  report: { already_reported: false },
  card: { id: "steel", name: "Steel" },
};
/** The same person after winning The Gauntlet (the badge and the card style come from the stored result). */
export const GAUNTLET_PROFILE: PublicProfile = {
  ...OTHER_PROFILE,
  is_you: true,
  badges: [{ kind: "gauntlet_champion", label: "Gauntlet champion", date: "2027-01-24", league: "The Gauntlet, season 1" }, ...OTHER_PROFILE.badges],
  card: { id: "gauntlet_champion", name: "Gauntlet champion" },
};
export const MY_PROFILE: PublicProfile = { ...OTHER_PROFILE, is_you: true, report: null };
