/**
 * One shared read of the public billing-plans Edge Function (no session needed) for the logged-out marketing surfaces.
 * The landing page's trial headline (lib/landingTrial.ts) and its pricing block (lib/publicPricing.ts) each asked for it on
 * mount, two identical requests per visit. They now share one in-flight/short-lived read. The request carries no caller
 * AbortSignal (an unmounting consumer must not cancel the other's read); consumers just ignore a late answer.
 * Resolves to null on any failure, and never pins a failed read.
 */
const REUSE_MS = 60_000;
let shared: { at: number; promise: Promise<Record<string, unknown> | null> } | null = null;

export function fetchPublicBillingBody(base: string, anonKey: string): Promise<Record<string, unknown> | null> {
  if (shared && Date.now() - shared.at < REUSE_MS) return shared.promise;
  const promise = fetch(`${base}/functions/v1/billing-plans`, { headers: { apikey: anonKey } })
    .then(async (response) => (response.ok ? ((await response.json()) as Record<string, unknown>) : null))
    .catch(() => null);
  const entry = { at: Date.now(), promise };
  shared = entry;
  void promise.then((body) => {
    if (body === null && shared === entry) shared = null;
  });
  return promise;
}

/** Tests only. */
export function resetPublicBillingBody(): void {
  shared = null;
}
