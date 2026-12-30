/**
 * Pages that are plain published text and need no API answer to read: the "can't reach FantasyDesk" takeover never covers
 * them, so someone offline can still read the terms or the support page. Anything else may be waiting on data.
 */
const API_FREE_PREFIXES = ["/legal", "/privacy", "/terms", "/refund", "/support", "/contact", "/methodology", "/start-your-first-league"] as const;

export function pageNeedsNoApi(pathname: string | null | undefined): boolean {
  const path = String(pathname ?? "");
  return API_FREE_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}
