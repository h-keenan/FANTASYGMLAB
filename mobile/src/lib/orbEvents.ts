import { DeviceEventEmitter } from 'react-native';

/** Fired by the Dashboard header's search icon; GmOrb opens its sheet on the search field. */
export const OPEN_ORB_SEARCH_EVENT = 'fd:open-search';
/** Fired by the header's menu button: GmOrb opens its where-to-go sheet (payload: the page's own rows). */
export const OPEN_ORB_MENU_EVENT = 'fd:open-menu';
/** Fired by the Dashboard's Guess the Player card to re-open today's prompt. */
export const OPEN_GUESS_EVENT = 'fd:open-guess';
/** Fired by the League tab's Name match row to re-open today's Name Match round. */
export const OPEN_NAME_MATCH_EVENT = 'fd:open-name-match';

export function requestOrbSearch(): void {
  DeviceEventEmitter.emit(OPEN_ORB_SEARCH_EVENT);
}

export function requestGuessThePlayer(): void {
  DeviceEventEmitter.emit(OPEN_GUESS_EVENT);
}

export function requestNameMatch(): void {
  DeviceEventEmitter.emit(OPEN_NAME_MATCH_EVENT);
}

/** A row the opening page adds to the top of the menu ("This league": Value view, Team direction, Alerts...). */
export interface OrbMenuRow {
  key: string;
  title: string;
  /** The current setting, shown beside the title ("Dynasty", "Balanced"). */
  value?: string;
  /** Ionicons name. */
  iconName: string;
  onPress: () => void;
}

/** Opens the one menu (GmOrb's sheet). `rows` are page-specific entries shown first; omit them from a page with none. */
export function requestOrbMenu(rows?: OrbMenuRow[]): void {
  DeviceEventEmitter.emit(OPEN_ORB_MENU_EVENT, rows ?? []);
}
