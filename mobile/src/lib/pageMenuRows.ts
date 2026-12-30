import type { OrbMenuRow } from './orbEvents';

/**
 * The open page's own rows for the app's one menu (Switch league, Value view, Team direction, page extras). The focused page's header
 * registers them; the bar's More opens the menu with them on top. Only the page that registered can clear them, so moving between two
 * pages never leaves the menu with the old page's rows or with none.
 */
let owner: object | null = null;
let current: () => OrbMenuRow[] = () => [];

export function setPageMenuRows(who: object, rows: (() => OrbMenuRow[]) | null): void {
  if (rows) {
    owner = who;
    current = rows;
  } else if (owner === who) {
    owner = null;
    current = () => [];
  }
}

export function pageMenuRows(): OrbMenuRow[] {
  return current();
}
