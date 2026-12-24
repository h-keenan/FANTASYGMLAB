// Twin file: web-next/src/lib/simScroll.ts and mobile/src/lib/simScroll.ts stay identical.

/**
 * What the player is looking at, as one string: a change of it is a "new page", so the screen scrolls
 * back to the top (instantly) instead of keeping the previous page's scroll offset (the weekly recap
 * used to open halfway down). A refresh of the same page (same key) never scrolls.
 */
export function simScrollKey(parts: { view: string; stage?: string | null; tab?: string | null; recapIndex?: number; hasRecap?: boolean; draftRecap?: boolean; simTo?: boolean; week?: number | null; status?: string | null; step?: string | null }): string {
  return [parts.view, parts.stage ?? "", parts.tab ?? "", parts.hasRecap ? `recap${parts.recapIndex ?? 0}` : "", parts.draftRecap ? "draftrecap" : "", parts.simTo ? "simto" : "", parts.week ?? "", parts.status ?? "", parts.step ?? ""].join("|");
}

/** Scroll to the top only when the page changed (never on the first render, never for the same key). */
export function simShouldScrollTop(previousKey: string | null, nextKey: string): boolean {
  return previousKey !== null && previousKey !== nextKey;
}

/** Stage-advancing primary actions of the footer bars. */
export type SimStageAction = "start_rookie_draft" | "auto_draft" | "start_season" | "start_playoffs";

/**
 * Where the player lands after a stage-advancing action: the page that hosts the new stage. The offseason
 * overview ("home" while the game is in its offseason) holds the rookie draft and cut-down; the in-season
 * Home holds the new week. Without this the player stayed on Team/Trades/League while the stage changed.
 */
export function simTabAfterStageAction(_action: SimStageAction): "home" {
  return "home";
}

/**
 * Scroll memory of the page under a pop-up (the "closing the player sheet throws me back to the top" bug). A pop-up pins
 * the page (web: body fixed, which reads scroll 0; app: a native Modal over the ScrollView) and any number of things can
 * leave the page at 0 when it lets go: a history traversal, a layout pass while pinned, a late restore. The page itself
 * therefore remembers where the player was, keyed by the page they were on (`simScrollKey`), and puts them back when the
 * last pop-up closes. A new page (the key changed) is a deliberate reset to the top and is never undone.
 */
export type SimScrollMemory = { y: number; key: string };

/**
 * The offset to remember after a scroll/key change, or the previous memory unchanged. Nothing is learned while a pop-up
 * is open (the pinned page reads 0 and would overwrite the real offset) or while the page is settling after one closed,
 * except that a changed page key always starts a fresh memory (the new page begins wherever it landed).
 */
export function simRememberScroll(previous: SimScrollMemory | null, input: { y: number; key: string; overlayOpen: boolean; settling?: boolean }): SimScrollMemory | null {
  if (previous && previous.key !== input.key) return { y: Math.max(0, input.y), key: input.key };
  if (input.overlayOpen || input.settling) return previous;
  return { y: Math.max(0, input.y), key: input.key };
}

/** Offset to scroll back to after the last pop-up closed, or null when the page is already where it was (or is a new page). */
export function simScrollToRestore(memory: SimScrollMemory | null, now: { y: number; key: string }): number | null {
  if (!memory || memory.key !== now.key) return null;
  return memory.y - now.y > 1 ? memory.y : null;
}

/** How long after the last pop-up closed the page keeps guarding its offset (a user touch / wheel / drag ends it at once). */
export const SIM_SCROLL_SETTLE_MS = 1500;
