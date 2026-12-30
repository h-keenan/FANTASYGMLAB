/**
 * Our own team mark: one plain football helmet in the team's colours, no logo and no lettering (NFL logos need a licence we do not
 * have). Byte-identical on web and app (scripts/check_lib_twins.mjs); drawn by components TeamHelmet. The shell is the team's block
 * colour (lib/teamBlockColors.ts), the stripe, mask and ear ring its second colour. Unknown team: null, never a guessed colour.
 */
import { canonicalTeamCode, teamBlockColor } from "./teamBlockColors.ts";

export const TEAM_TRIM_COLORS: Readonly<Record<string, string>> = {
  ARI: "#ffffff",
  ATL: "#1b1b1b",
  BAL: "#9e7c0c",
  BUF: "#c60c30",
  CAR: "#101820",
  CHI: "#c83803",
  CIN: "#101010",
  CLE: "#ff3c00",
  DAL: "#a5acaf",
  DEN: "#002244",
  DET: "#b0b7bc",
  GB: "#ffb612",
  HOU: "#a71930",
  IND: "#ffffff",
  JAX: "#d7a22a",
  KC: "#ffb81c",
  LAC: "#ffc20e",
  LAR: "#ffd100",
  LV: "#a5acaf",
  MIA: "#fc4c02",
  MIN: "#ffc62f",
  NE: "#c60c30",
  NO: "#101820",
  NYG: "#a71930",
  NYJ: "#ffffff",
  PHI: "#a5acaf",
  PIT: "#101820",
  SEA: "#69be28",
  SF: "#b3995d",
  TB: "#b1babf",
  TEN: "#4b92db",
  WAS: "#ffb612",
};

/** The drawing, on a 62 x 56 box starting at x = 2. */
export const HELMET_VIEW = { x: 2, y: 0, w: 62, h: 56 } as const;
export const HELMET_SHELL = "M6 32C5 15 17 4 32.5 4C47 4 56 13.5 57.4 26.5L57.8 29.6C58 31.4 56.9 32.5 55.2 32.6L42 33.3C39.4 33.5 38.2 35 38.7 37.4L40 43.6C40.4 45.7 39.2 47 37.2 47H19C16 47 14.2 45.6 12.8 43.2C9 40.4 6.4 36.6 6 32Z";
export const HELMET_STRIPE = "M7.2 23.5C10.5 11.5 20.5 4 32.5 4C43.6 4 51.6 9.6 55.3 18.2C50.2 12.3 42.2 9.4 33 9.4C22 9.4 12.6 14.6 7.2 23.5Z";
export const HELMET_SHINE = "M13 27C15 18.5 21.5 13.6 29 12.8";
export const HELMET_MASK: readonly string[] = [
  "M39.6 39.2L55.6 40.4C58.6 40.6 60 42.2 59.4 44.8L58.2 50C57.7 52 56.2 52.7 54.2 52.1L40.2 47",
  "M40.2 43.4L59.6 45.9",
  "M50.6 33L52.4 51.4",
];
export const HELMET_EAR = { cx: 28, cy: 34.5, outer: 3.6, inner: 1.7 } as const;
/** Thin outline so a dark shell shows on a dark card and a white mask on a light one. */
export const HELMET_RIM = { dark: "rgba(255,255,255,0.42)", light: "rgba(10,30,45,0.3)" } as const;

export interface TeamHelmetColors {
  code: string;
  shell: string;
  trim: string;
}

export function teamHelmetColors(team: string | null | undefined): TeamHelmetColors | null {
  const code = canonicalTeamCode(team);
  const shell = teamBlockColor(code);
  const trim = TEAM_TRIM_COLORS[code];
  return shell && trim ? { code, shell, trim } : null;
}
