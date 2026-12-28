// POST /sync-purchases  (the app's "POST /v1/me/sync-purchases")
// Authenticated with the caller's Supabase JWT. The account asked about is the verified user, never a request field:
// the body is ignored. See _shared/revenuecat_sync.ts.

import { loadRevenueCatConfig, loadSupabaseConfig } from "../_shared/config.ts";
import { corsHeaders, Deps } from "../_shared/deps.ts";
import { createSyncLimiter, syncPurchases } from "../_shared/revenuecat_sync.ts";
import { fetchSyncProfile, revenueCatStore, verifyUserJwt } from "../_shared/supabase_rest.ts";
import { errorResponse, HttpError, jsonResponse } from "../_shared/util.ts";

const allow = createSyncLimiter();

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const cors = corsHeaders(deps.env, req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return errorResponse(405, "Method not allowed.", cors);

  const config = loadRevenueCatConfig(deps.env);
  const supabase = loadSupabaseConfig(deps.env);
  try {
    if (!supabase.url || !supabase.serviceRoleKey) throw new HttpError(500, "Supabase is not configured.");
    const user = await verifyUserJwt(supabase, deps.fetch, req.headers.get("authorization") ?? "");
    if (!allow(user.id, deps.now?.().getTime())) {
      return errorResponse(429, "Too many checks. Wait a minute and try again.", cors, "rate_limited");
    }
    const result = await syncPurchases(
      user.id,
      config,
      revenueCatStore(supabase, deps.fetch),
      (id) => fetchSyncProfile(supabase, deps.fetch, id),
      deps.fetch,
      deps.now?.(),
    );
    return jsonResponse({ ...result, is_pro: result.entitlement !== "free" }, 200, cors);
  } catch (e) {
    if (e instanceof HttpError) return errorResponse(e.status, e.message, cors, e.code);
    console.error("sync-purchases failed", (e as Error).message);
    return errorResponse(502, "Could not check your purchases.", cors);
  }
}
