/**
 * NFL team primary colours for the Today lead story (a player's photo sits on his team's colour) and the text on them.
 * Separate from lib/teamColors.ts, which is the desaturated decoration palette. Byte-identical on web and app
 * (scripts/check_lib_twins.mjs). The readable ink (white or black) is computed, never hand-picked, and
 * lib/teamBlockColors.test.ts proves it clears WCAG 4.5:1 for all 32 teams. Unknown or missing team: null, so the caller
 * falls back to the neutral surface (never a guessed colour). No logos or marks here.
 */
export const TEAM_BLOCK_COLORS: Readonly<Record<string, string>> = {
  ARI: "#97233f",
  ATL: "#a71930",
  BAL: "#241773",
  BUF: "#00338d",
  CAR: "#0085ca",
  CHI: "#0b162a",
  CIN: "#fb4f14",
  CLE: "#311d00",
  DAL: "#003594",
  DEN: "#fb4f14",
  DET: "#0076b6",
  GB: "#203731",
  HOU: "#03202f",
  IND: "#002c5f",
  JAX: "#006778",
  KC: "#e31837",
  LAC: "#0080c6",
  LAR: "#003594",
  LV: "#000000",
  MIA: "#008e97",
  MIN: "#4f2683",
  NE: "#002244",
  NO: "#d3bc8d",
  NYG: "#0b2265",
  NYJ: "#125740",
  PHI: "#004c54",
  PIT: "#ffb612",
  SEA: "#002244",
  SF: "#aa0000",
  TB: "#d50a0a",
  TEN: "#0c2340",
  WAS: "#5a1414",
};

const ALIASES: Readonly<Record<string, string>> = { JAC: "JAX", LA: "LAR", WSH: "WAS", ARZ: "ARI", OAK: "LV", SD: "LAC", STL: "LAR" };

/** One spelling per team ("JAC" and "JAX" are both JAX); an unknown code comes back as typed, in capitals. */
export function canonicalTeamCode(code: string | null | undefined): string {
  const c = (code ?? "").trim().toUpperCase();
  return ALIASES[c] ?? c;
}

export function teamBlockColor(code: string | null | undefined): string | null {
  return TEAM_BLOCK_COLORS[canonicalTeamCode(code)] ?? null;
}

function channel(v: number): number {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function blockContrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Text colour for a team-coloured block: white or black, whichever reads better (4.5:1 or more on any solid colour). */
export function teamBlockInk(color: string): "#ffffff" | "#000000" {
  return blockContrast("#ffffff", color) >= blockContrast("#000000", color) ? "#ffffff" : "#000000";
}
