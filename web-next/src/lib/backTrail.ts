import { PAGE_TITLE_BY_SEGMENT } from "@/lib/navDestinations";

/**
 * THE rule for a page's Back (pure, no React or DOM). Back returns to the in-app page the person came from, and falls back to the page's
 * parent (lib/shellNav.ts shellParent) when there is no such page: a shared link, a new tab, a refresh.
 *
 * Every history entry the app creates carries a position (`fgPos`, stamped by lib/useBackTrail.ts). The trail is the list of pages we have
 * seen with the position of the entry each one sits on, so:
 *  - a same-page entry (a query or hash change) is skipped: Back goes to the last DIFFERENT page, by its exact distance, so it never looks
 *    like it did nothing;
 *  - browser Back and Forward only move the position; entries ahead of the current position are dropped, so the trail stays right;
 *  - a page that redirects or is a sign-in / onboarding / import step is never kept, and seeing one clears the trail (Back never returns into it);
 *  - Back is a history step, not a new push, so two pages cannot send the person back and forth.
 */
export type TrailEntry = { path: string; href: string; pos: number };
export type BackTarget = { href: string; path: string; label: string; steps: number };

/** First path segments that are never a Back target: the landing / sign-in / onboarding page, flows, and routes that only redirect. */
const NEVER_A_TARGET = new Set(["", "start-your-first-league", "connect-league", "alerts", "portfolio", "league-recaps", "live-draft", "login", "signin", "onboarding"]);

export function isBackTarget(path: string | null | undefined): boolean {
  const segment = (path || "").split("/").filter(Boolean)[0] ?? "";
  return !NEVER_A_TARGET.has(segment);
}

/** Record the page now showing at history position `pos`. Returns the new trail (the old one is not changed). */
export function recordVisit(trail: readonly TrailEntry[], visit: TrailEntry): TrailEntry[] {
  if (!isBackTarget(visit.path)) return [];
  const kept = trail.filter((e) => e.pos <= visit.pos);
  const top = kept[kept.length - 1];
  if (top && top.pos === visit.pos) kept[kept.length - 1] = visit; // the same entry replaced (router.replace, a redirect)
  else kept.push(visit);
  return kept;
}

/** "Back to Players": the name of the page we would return to; plain "Back" when it has no name of its own. */
export function backLabelFor(path: string): string {
  const segment = path.split("/").filter(Boolean)[0] ?? "";
  return PAGE_TITLE_BY_SEGMENT[segment] ?? "Back";
}

/** The last page before this one that is a different page (and not one `skip` names, e.g. the other steps of the same flow), and how many history entries back it is. Null when there is none. */
export function backTargetFor(trail: readonly TrailEntry[], current: { path: string; pos: number }, opts: { skip?: (path: string) => boolean } = {}): BackTarget | null {
  for (let i = trail.length - 1; i >= 0; i -= 1) {
    const e = trail[i];
    if (e.pos >= current.pos || e.path === current.path || opts.skip?.(e.path)) continue;
    return { href: e.href, path: e.path, label: backLabelFor(e.path), steps: current.pos - e.pos };
  }
  return null;
}
