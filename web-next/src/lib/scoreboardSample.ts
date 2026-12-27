/**
 * The first-screen visual: our own scoreboard over strong colour blocks. Everything here is made up: no player photos,
 * no NFL logos or team marks (rights undecided), and the teams are obviously fictional. Pure data, byte-identical on web
 * and app (scripts/check_lib_twins.mjs). Swap the whole visual by replacing the one component that reads this
 * (web ui/ScoreboardHero.tsx, app ScoreboardHero.tsx).
 *
 * Text only ever sits on the black scoreboard panel (white on black, green status), never on a colour block, so contrast
 * does not depend on the block colours.
 */
export interface ScoreboardTeam {
  code: string;
  name: string;
  score: number;
}
export interface ScoreboardGame {
  key: string;
  away: ScoreboardTeam;
  home: ScoreboardTeam;
  /** "Q4 2:11" for a live game, a kickoff time for an upcoming one. */
  status: string;
  live: boolean;
}

export const SCOREBOARD_BLOCKS: readonly string[] = ["#00338d", "#fb4f14", "#a71930"];

export const SCOREBOARD_GAMES: readonly ScoreboardGame[] = [
  { key: "g1", away: { code: "HBR", name: "Harbor", score: 24 }, home: { code: "RDG", name: "Ridge", score: 17 }, status: "Q4 2:11", live: true },
  { key: "g2", away: { code: "SMT", name: "Summit", score: 0 }, home: { code: "CNY", name: "Canyon", score: 0 }, status: "4:25 PM", live: false },
];

export const SCOREBOARD_ALT = "Sample scoreboard with made-up teams";
