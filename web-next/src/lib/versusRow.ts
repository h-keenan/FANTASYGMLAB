// Twin file: web-next/src/lib/versusRow.ts and mobile/src/lib/versusRow.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// The facts behind THE player-by-player row (web components/ui/VersusRow.tsx, app components/VersusRow.tsx). Pure: no imports.

/** A player-by-player row is at least this tall (px). */
export const VERSUS_ROW_MIN_HEIGHT = 68;

/** The avatar at each end of a row (px). */
export const VERSUS_AVATAR = 40;

/** Under this screen width (px or pt) a side lays its name and small line under the face and score, across the whole side (web: `.versus-body` in ui.css). */
export const VERSUS_STACK_BELOW = 400;

/** Under this width the centre column narrows and the photo is drawn at `VERSUS_NARROW_AVATAR_SCALE` of its size. */
export const VERSUS_NARROW_BELOW = 360;
export const VERSUS_NARROW_AVATAR_SCALE = 0.75;

/** Whose number is higher on a row: "win" draws primary text, "lose" draws muted text, "even" draws both primary. */
export type VersusLead = "win" | "lose" | "even";

/** The lead of one side from the slot's leader ("mine" / "opponent" / "tie" / null); a slot nobody leads is even. */
export function versusLead(leader: "mine" | "opponent" | "tie" | null | undefined, side: "mine" | "opponent"): VersusLead {
  return leader == null || leader === "tie" ? "even" : leader === side ? "win" : "lose";
}

/** The status marks that are actually on screen, in legend order (so the legend lists only those). */
export const VERSUS_MARK_ORDER = ["live", "upcoming", "final", "bye", "out"] as const;
export type VersusMark = (typeof VERSUS_MARK_ORDER)[number];

export function marksOnScreen(kinds: ReadonlyArray<string | null | undefined>): VersusMark[] {
  const seen = new Set(kinds);
  return VERSUS_MARK_ORDER.filter((kind) => seen.has(kind));
}
