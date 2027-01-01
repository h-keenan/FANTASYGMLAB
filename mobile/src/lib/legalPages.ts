/**
 * The legal pages one surface reads. `legalContent.json` (generated from modules/legal_pages.py, never edited by hand) holds the
 * website's wording in `pages` and, for the pages whose wording differs, the iPhone app's and Android app's in `platformPages`.
 * The iPhone app shows Apple's wording only (no Stripe, Google Play or Android steps), Android Google's only.
 */
export interface LegalContentFile<Page> {
  lastUpdated: string;
  pages: Record<string, Page>;
  platformPages?: Record<string, Record<string, Page>>;
}

export function legalPagesFor<Page>(content: LegalContentFile<Page>, os: string): Record<string, Page> {
  return { ...content.pages, ...(content.platformPages?.[os] ?? {}) };
}
