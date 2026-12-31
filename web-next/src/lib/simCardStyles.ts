// Twin file: web-next/src/lib/simCardStyles.ts and mobile/src/lib/simCardStyles.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Earned card styles for a person's Sim team card: the answer types of /v1/sim/leagues/card-styles, the one table of looks, and the words the
// picker uses. Looks only: a style never changes play. The server alone says what is unlocked; nothing here can unlock a style. No prices, no
// store, no photos or real names: the card is the person's own Sim team (its generated crest and name). Pure, no React.
// Backend: modules/sim/card_styles.py.
import { METAL_BASE, mixHex } from "./simLeagueRanks.ts";

export type CardStyleId = "starter" | "bronze" | "steel" | "gold_edge" | "platinum" | "diamond" | "gold_foil" | "daily_champion" | "gauntlet_champion";
export type CardStyleState = "chosen" | "unlocked" | "locked";

export interface CardStyleOption {
  id: CardStyleId | string;
  name: string;
  /** Why it is yours, once it is. */
  how: string;
  /** How to earn it, while it is locked (empty once it is not). */
  need: string;
  state: CardStyleState;
  pro_only: boolean;
}

export interface CardStyleRef {
  id: CardStyleId | string;
  name: string;
}

export interface CardStylesResponse {
  ok?: boolean;
  reason?: string;
  message?: string;
  styles?: CardStyleOption[];
  /** The style the card wears now: the saved choice while it is unlocked, otherwise the best earned one. */
  chosen?: string;
  /** The saved choice, kept even while it is locked (Gold foil comes back with Pro). */
  saved?: string | null;
  looks_only?: boolean;
  label?: string;
  plan_checked?: boolean;
}

// ------------------------------------------------------------------------------------------------------------- words

export const CARD_STYLE_TITLE = "Card style";
export const CARD_STYLE_NOTE = "Looks only";
export const CARD_STYLE_LOAD_ERROR = "Could not load card styles. Try again.";
export const CARD_STYLE_SAVE_ERROR = "Could not save your card style. Try again.";
export const CARD_STYLE_CHOSEN = "In use";
export const CARD_STYLE_LOCKED = "Locked";
export const GAUNTLET_PRIZE_LINE = "Champion wins a rare badge and a card style that cannot be bought.";

// ------------------------------------------------------------------------------------------------------------- looks

export type CardRim = "single" | "double";
export type CardSheen = "none" | "soft" | "strong";

export interface CardLook {
  id: CardStyleId;
  /** The one colour of the metal (#rrggbb). The card's text always stays the theme's own text colour, so it reads in light and dark. */
  base: string;
  /** A double rim is how the two title styles differ from the metals (a shape, not only a colour). */
  rim: CardRim;
  /** A light sheen across the card (a gradient, never an animation). Foil has the strongest. */
  sheen: CardSheen;
}

/** The rim is a 3 point metal edge: a gradient from light to dark to light of the metal. */
export const RIM_WIDTH = 3;
/** The ring round a team logo: its metal line, and the thin dark line between it and the logo. Line thicknesses, not layout spacing. */
export const RING_WIDTH = 2;
export const RING_GAP = 1;
/** How much of the metal colour is washed over the normal card surface, and the extra under the sheen band. */
export const WASH_ALPHA = 0.16;
export const SHEEN_ALPHA: Record<CardSheen, number> = { none: 0, soft: 0.12, strong: 0.22 };

/** THE table of looks: one row per style the server knows. Metals reuse the rank palette. */
export const CARD_LOOKS: Record<CardStyleId, CardLook> = {
  starter: { id: "starter", base: "#8793a1", rim: "single", sheen: "none" },
  bronze: { id: "bronze", base: METAL_BASE.Bronze, rim: "single", sheen: "none" },
  steel: { id: "steel", base: METAL_BASE.Silver, rim: "single", sheen: "none" },
  gold_edge: { id: "gold_edge", base: METAL_BASE.Gold, rim: "single", sheen: "none" },
  platinum: { id: "platinum", base: METAL_BASE.Platinum, rim: "single", sheen: "soft" },
  diamond: { id: "diamond", base: METAL_BASE.Diamond, rim: "single", sheen: "soft" },
  gold_foil: { id: "gold_foil", base: "#ff9d0a", rim: "single", sheen: "strong" },
  daily_champion: { id: "daily_champion", base: "#7c8db5", rim: "double", sheen: "none" },
  gauntlet_champion: { id: "gauntlet_champion", base: METAL_BASE.Gold, rim: "double", sheen: "soft" },
};

/** The three stops of the metal rim: light, dark, light. Same on both platforms. */
export function metalStops(look: CardLook): [string, string, string] {
  const hi = mixHex(look.base, "#ffffff", 0.55);
  return [hi, mixHex(look.base, "#000000", 0.38), hi];
}

/** The darkest or lightest the card face can get under the wash and the sheen band, for a contrast check: the surface mixed with the metal. */
export function washedSurface(look: CardLook, surface: string): string {
  return mixHex(surface, look.base, WASH_ALPHA + SHEEN_ALPHA[look.sheen]);
}

/** The look for a style id from the server. An id this build does not know wears the starter look (never an error on a card). */
export function cardLook(id: string | null | undefined): CardLook {
  return CARD_LOOKS[(id ?? "") as CardStyleId] ?? CARD_LOOKS.starter;
}

/** Whether a card wears a style worth marking: the starter is the plain card and shows no accent on a row. */
export function hasAccent(card: CardStyleRef | null | undefined): boolean {
  return !!card && card.id !== "starter" && card.id in CARD_LOOKS;
}

// ------------------------------------------------------------------------------------------------------------- picker

/** The words under a tile: how to earn it while locked, how it was earned otherwise. */
export function tileCaption(option: CardStyleOption): string {
  return option.state === "locked" ? option.need || CARD_STYLE_LOCKED : option.how;
}

/** The word that marks a tile besides its colour: "In use" on the chosen one, "Locked" on a locked one, nothing on the rest. */
export function tileMark(option: CardStyleOption): string {
  return option.state === "chosen" ? CARD_STYLE_CHOSEN : option.state === "locked" ? CARD_STYLE_LOCKED : "";
}

export function tileLabel(option: CardStyleOption): string {
  const mark = tileMark(option);
  return `${option.name} card style. ${mark ? `${mark}. ` : ""}${tileCaption(option)}`;
}

/** True when a tile can be tapped to choose it. A locked one cannot (the server would refuse it with its plain reason). */
export function tileTappable(option: CardStyleOption): boolean {
  return option.state === "unlocked";
}

/** The styles to show, or null when the answer says there are none to show (a failed read is handled apart: see `cardStylesFailed`). */
export function pickerStyles(res: CardStylesResponse | null | undefined): CardStyleOption[] | null {
  return res && res.ok && Array.isArray(res.styles) && res.styles.length > 0 ? res.styles : null;
}

/** A read that failed on the server: say so (with Try again), never show it as "nothing earned". */
export function cardStylesFailed(res: CardStylesResponse | null | undefined): boolean {
  return !!res && res.ok === false && res.reason !== "card_styles_unavailable";
}

/** The server's plain reason for a refused choice, or a fallback. */
export function saveFailureText(res: CardStylesResponse | null | undefined): string {
  return (res && res.ok === false && res.message) || CARD_STYLE_SAVE_ERROR;
}

/** The style in use in a picker answer, as a profile card carries it (null when the answer names none). */
export function wornCard(res: CardStylesResponse | null | undefined): CardStyleRef | null {
  const hit = res?.styles?.find((s) => s.state === "chosen");
  return hit ? { id: hit.id, name: hit.name } : null;
}

/** The answer after a successful choice, as the picker state (the same shape as the read). */
export function chosenName(res: CardStylesResponse | null | undefined): string {
  const hit = res?.styles?.find((s) => s.state === "chosen");
  return hit?.name ?? "";
}

/** The small corner mark of a style that needs Pro. Empty on every other tile. */
export function proMark(option: CardStyleOption): string {
  return option.pro_only ? "PRO" : "";
}

// Best first (what you wear when you have it) and easiest first (what to go for next).
const BEST_FIRST = ["gauntlet_champion", "diamond", "platinum", "gold_foil", "gold_edge", "daily_champion", "steel", "bronze", "starter"];
const EASIEST_FIRST = ["starter", "bronze", "steel", "gold_foil", "daily_champion", "gold_edge", "platinum", "diamond", "gauntlet_champion"];
const at = (list: string[], id: string) => {
  const i = list.indexOf(id);
  return i < 0 ? list.length : i;
};

/** The tiles in order: the one in use first, then the open ones best first, then the locked ones easiest first. Pure: the same answer gives the same order. */
export function orderStyles(styles: CardStyleOption[]): CardStyleOption[] {
  const rank = (s: CardStyleOption) => (s.state === "chosen" ? [0, 0] : s.state === "unlocked" ? [1, at(BEST_FIRST, String(s.id))] : [2, at(EASIEST_FIRST, String(s.id))]);
  return [...styles].sort((a, b) => rank(a)[0] - rank(b)[0] || rank(a)[1] - rank(b)[1]);
}
