/**
 * The one content width for wide screens (an iPad, a window in split view). Every main page is drawn inside it by
 * navigation/screens.tsx withScreenBackground, so no page sets its own. A phone is narrower than this, so there the column is the
 * whole screen and nothing changes. Pure (no react-native imports) so it runs under node:test.
 */
export const PAGE_MAX_WIDTH = 720;

/** The first-run flow lays out its own full-width pager (see OnboardingScreen), so it is the one page not put in the column. */
export function pageUsesColumn(routeName: string): boolean {
  return routeName !== 'Onboarding';
}
