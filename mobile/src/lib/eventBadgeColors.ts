import type { ThemeColors } from '../theme';

/**
 * The one colour per news event type, used by News, Today alerts and the player page. Amber is injury news (never red: red is
 * only the injury status chip), cyan is a transaction, green is a role change, gray is everything else. Matches the web's
 * lib/alertsPresentation.ts, so one news item is the same colour wherever it opens.
 */
export function eventBadgeColors(colors: Pick<ThemeColors, 'warning' | 'accent' | 'success' | 'textSecondary'>): Record<string, string> {
  return {
    'injury/status': colors.warning,
    transaction: colors.accent,
    'role/depth chart': colors.success,
    'off-field/drama': colors.textSecondary,
  };
}
