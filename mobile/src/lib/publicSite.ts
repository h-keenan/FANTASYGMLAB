/**
 * Public web pages the app links out to. Mirrors web-next's public routes
 * (/pricing, /support, /terms, /privacy, /refund). fantasydesk.app is the primary public
 * domain; the old fantasygmlab.com hosts keep working but are not linked from the app.
 */
export const PUBLIC_SITE_URL = 'https://fantasydesk.app';

export const PUBLIC_PAGES = {
  pricing: `${PUBLIC_SITE_URL}/pricing`,
  support: `${PUBLIC_SITE_URL}/support`,
  terms: `${PUBLIC_SITE_URL}/terms`,
  privacy: `${PUBLIC_SITE_URL}/privacy`,
  refund: `${PUBLIC_SITE_URL}/refund`,
} as const;
