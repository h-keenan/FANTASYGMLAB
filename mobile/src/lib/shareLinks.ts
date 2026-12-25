/**
 * The ONE place a share destination is built. Every share card (QR + footer domain) and every share-sheet text link
 * reads it. Byte-identical in web-next/src/lib and mobile/src/lib (scripts/check_lib_twins.mjs IDENTICAL); the server
 * twin is modules/share_card_qr.py (SHARE_SITE_URL). fantasydesk.app serves the whole app; fantasygmlab.com links keep
 * working through redirects, so already-shared links are unaffected.
 */
export const SHARE_SITE_URL = "https://fantasydesk.app";
export const SHARE_DOMAIN = "fantasydesk.app";
/** What a scanned card QR encodes. web-next/public/share-card/qr-site.png is the same URL, pre-rendered. */
export const SHARE_QR_URL = `${SHARE_SITE_URL}/?utm_source=share&utm_medium=qr&utm_campaign=share_card`;

export type ShareSurface = "trade" | "player" | "compare" | "portfolio" | "recap";

/**
 * Attribution-tagged link appended to share-sheet text so a shared recap, trade or player brings traffic that shows
 * up as utm_source=share on the first-party landing analytics. `surface` is a fixed snake_case id, never free text.
 */
export function shareLink(surface: ShareSurface): string {
  return `${SHARE_SITE_URL}/?utm_source=share&utm_medium=text&utm_campaign=${surface}`;
}
