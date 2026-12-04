/**
 * NFL team colours: DECORATION ONLY (player hero edge / corner glow, team crest rings). Never text, never status, never a verdict.
 * Real primaries desaturated to sit in the glass (HSL sat x0.58, lightness 50-64%). The six red-primary teams (KC ARI ATL TB SF WAS)
 * all map to one dusty rose-mauve (hsl 338 26% 58%) so a team ring can never read as a red verdict. Same values in both themes
 * (decoration only, no contrast role). Byte-identical twin of mobile/src/lib/teamColors.ts (scripts/check_lib_twins.mjs).
 * Source: owner-approved "colour with meaning" legend, 2026-12-04.
 */

export const TEAM_ROSE = "hsl(338 26% 58%)";

export const TEAM_COLORS: Record<string, string> = {
  ARI: "hsl(338 26% 58%)",
  ATL: "hsl(338 26% 58%)",
  BAL: "hsl(250 27% 50%)",
  BUF: "hsl(218 52% 50%)",
  CAR: "hsl(200 52% 50%)",
  CHI: "hsl(222 29% 50%)",
  CIN: "hsl(15 52% 53%)",
  CLE: "hsl(14 52% 50%)",
  DAL: "hsl(219 52% 50%)",
  DEN: "hsl(15 52% 53%)",
  DET: "hsl(201 52% 50%)",
  GB: "hsl(160 23% 50%)",
  HOU: "hsl(198 39% 50%)",
  IND: "hsl(213 40% 50%)",
  JAX: "hsl(189 52% 50%)",
  KC: "hsl(338 26% 58%)",
  LV: "hsl(198 3% 64%)",
  LAC: "hsl(201 52% 50%)",
  LAR: "hsl(221 38% 50%)",
  MIA: "hsl(184 52% 50%)",
  MIN: "hsl(262 29% 50%)",
  NE: "hsl(217 31% 50%)",
  NO: "hsl(40 26% 64%)",
  NYG: "hsl(226 38% 50%)",
  NYJ: "hsl(160 35% 50%)",
  PHI: "hsl(185 52% 50%)",
  PIT: "hsl(42 52% 54%)",
  SF: "hsl(338 26% 58%)",
  SEA: "hsl(218 31% 50%)",
  TB: "hsl(338 26% 58%)",
  TEN: "hsl(210 39% 58%)",
  WAS: "hsl(338 26% 58%)",
};

/** Neutral fallback for an unknown team (never a hue). */
export const TEAM_COLOR_FALLBACK = "hsl(215 12% 58%)";

const ALIASES: Record<string, string> = { JAC: "JAX", WSH: "WAS", LA: "LAR", OAK: "LV", SD: "LAC", STL: "LAR", ARZ: "ARI", GNB: "GB", KAN: "KC", NOR: "NO", NWE: "NE", SFO: "SF", TAM: "TB", LVR: "LV" };

/** A team abbreviation (any case, common aliases) -> its decorative colour; the neutral fallback when unknown. */
export function teamColor(team: string | null | undefined): string {
  const key = (team ?? "").trim().toUpperCase();
  return TEAM_COLORS[ALIASES[key] ?? key] ?? TEAM_COLOR_FALLBACK;
}

/** True when the team has a known colour. */
export function hasTeamColor(team: string | null | undefined): boolean {
  const key = (team ?? "").trim().toUpperCase();
  return (ALIASES[key] ?? key) in TEAM_COLORS;
}
