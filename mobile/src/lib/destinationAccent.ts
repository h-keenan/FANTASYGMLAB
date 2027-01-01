import { accentFor, type AccentToken } from './destinationAccents.generated.ts';
import { TOPIC_FOR_PAGE, topicToken, type Topic } from './topicColors.ts';

/** The theme fields the shared semantic accent tokens resolve to (a ThemeColors subset). */
export interface AccentPalette {
  accent: string;
  success: string;
  warning: string;
  danger: string;
  opportunity: string;
  violet: string;
  premium: string;
}

/**
 * Web's --color-diagnostic is the app's `violet`; --color-information is the
 * same hue as accent on web (globals.css aliases it), so it is `accent` here.
 */
export function accentTokenColor(palette: AccentPalette, token: AccentToken): string {
  switch (token) {
    case 'success':
      return palette.success;
    case 'warning':
      return palette.warning;
    case 'danger':
      return palette.danger;
    case 'opportunity':
      return palette.opportunity;
    case 'diagnostic':
      return palette.violet;
    case 'premium':
      return palette.premium;
    case 'information':
    case 'accent':
    default:
      return palette.accent;
  }
}

/**
 * A destination's accent color from the one shared map (modules/
 * destination_accents.py): GM orb rows pass their label, the feature catalog
 * its id. `fallback` covers destinations with no entry (Home, Account, ...).
 */
export function accentColor(palette: AccentPalette, idOrLabel: string, fallback: AccentToken = 'accent'): string {
  return accentTokenColor(palette, accentFor(idOrLabel, fallback));
}

/** A topic's colour from the one topic map (lib/topicColors.ts). Same topic, same colour everywhere. */
export function topicColor(palette: AccentPalette, topic: Topic): string {
  return accentTokenColor(palette, topicToken(topic) as AccentToken);
}

/** A nav catalog page key as its topic colour (the orb rows), or the `fallback` topic's colour for a page with no topic. */
export function pageTopicColor(palette: AccentPalette, pageKey: string, fallback: Topic = 'account'): string {
  return topicColor(palette, TOPIC_FOR_PAGE[pageKey] ?? fallback);
}
