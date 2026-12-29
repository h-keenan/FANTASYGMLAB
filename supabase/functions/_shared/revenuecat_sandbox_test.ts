// Sandbox policy, TRANSFER events and "sync my purchases". Live mode is the interesting one: TestFlight and App Review
// purchases are always SANDBOX. In-memory profile row with the real PostgREST filters; no network, no real keys.

import { assert, assertEquals } from "./assert.ts";
import { loadRevenueCatConfig } from "./config.ts";
import { environmentDecision, processRevenueCatEvent, transferTargets } from "./revenuecat_events.ts";
import { createSyncLimiter, syncPurchases } from "./revenuecat_sync.ts";
import { ProfileDb } from "./test_profile_db.ts";
import { BASE_ENV, envOf, j, USER_ID } from "./fixtures.ts";
import { handle as syncHandle } from "../sync-purchases/handler.ts";

const OTHER_ID = "99999999-2222-4333-8444-555555555555";
const live = (allow: boolean) =>
  loadRevenueCatConfig(envOf({ ...BASE_ENV, REVENUECAT_BILLING_MODE: "live", ...(allow ? { REVENUECAT_ALLOW_SANDBOX: "true" } : {}) }));
const NOW = new Date(1_800_000_100 * 1000);
let seq = 0;
const ev = (type: string, env: string, over: Record<string, unknown> = {}) => ({
  id: `rc_${++seq}`,
  type,
  app_user_id: USER_ID,
  environment: env,
  event_timestamp_ms: 1_800_000_000_000 + seq,
  ...over,
});
const rc = (active: string[]) => () => Promise.resolve(j({ items: active.map((k) => ({ lookup_key: k })) }));
const run = (db: ProfileDb, cfg: ReturnType<typeof live>, e: Record<string, unknown>, active: string[]) =>
  processRevenueCatEvent(e, cfg, db, rc(active) as never, { now: NOW });

Deno.test("flag off (default): a SANDBOX purchase in live mode is still dropped, exactly as before", async () => {
  const db = new ProfileDb();
  const r = await run(db, live(false), ev("INITIAL_PURCHASE", "SANDBOX"), ["premium"]);
  assertEquals(r.action.reason, "environment_mismatch");
  assertEquals(db.row.entitlement, "free");
  assertEquals(live(false).allowSandbox, false);
});

Deno.test("flag on: a SANDBOX purchase unlocks Pro, stored as SANDBOX, logged apart from real revenue", async () => {
  const db = new ProfileDb();
  const r = await run(db, live(true), ev("INITIAL_PURCHASE", "SANDBOX"), ["premium"]);
  assertEquals(r.ok, true);
  assertEquals(db.row.entitlement, "premium");
  assertEquals(db.row.revenuecat_environment, "SANDBOX");
  assert(db.seen.has(`revenuecat:${r.event_id}`));
  assertEquals(db.outcomes.at(-1), "applied_sandbox");
});

Deno.test("flag on: production events still work and are logged as applied", async () => {
  const db = new ProfileDb();
  await run(db, live(true), ev("INITIAL_PURCHASE", "PRODUCTION"), ["premium"]);
  assertEquals(db.row.entitlement, "premium");
  assertEquals(db.row.revenuecat_environment, "PRODUCTION");
  assertEquals(db.outcomes.at(-1), "applied");
});

Deno.test("flag on: a sandbox event never overwrites or downgrades a production entitlement", async () => {
  const db = new ProfileDb();
  await run(db, live(true), ev("INITIAL_PURCHASE", "PRODUCTION"), ["front_office"]);
  await run(db, live(true), ev("INITIAL_PURCHASE", "SANDBOX"), ["premium"]);
  assertEquals(db.row.entitlement, "front_office");
  assertEquals(db.row.revenuecat_environment, "PRODUCTION");
  await run(db, live(true), ev("EXPIRATION", "SANDBOX"), []);
  assertEquals(db.row.entitlement, "front_office");
});

Deno.test("flag on: a sandbox event never overwrites or downgrades a Stripe entitlement", async () => {
  const db = new ProfileDb();
  db.row = { entitlement: "premium", stripe_subscription_status: "active", revenuecat_environment: null };
  await run(db, live(true), ev("INITIAL_PURCHASE", "SANDBOX"), ["front_office"]);
  assertEquals(db.row.entitlement, "premium");
  await run(db, live(true), ev("EXPIRATION", "SANDBOX"), []);
  assertEquals(db.row.entitlement, "premium");
});

Deno.test("flag on: a sandbox event does not take over a Pro the account has from elsewhere (founder, code)", async () => {
  const db = new ProfileDb();
  db.row = { entitlement: "premium", stripe_subscription_status: null, revenuecat_environment: null };
  await run(db, live(true), ev("INITIAL_PURCHASE", "SANDBOX"), ["premium"]);
  assertEquals(db.row.revenuecat_environment, null);
  await run(db, live(true), ev("EXPIRATION", "SANDBOX"), []);
  assertEquals(db.row.entitlement, "premium");
});

Deno.test("flag on: a sandbox grant does end when the sandbox subscription expires", async () => {
  const db = new ProfileDb();
  await run(db, live(true), ev("INITIAL_PURCHASE", "SANDBOX"), ["premium"]);
  assertEquals(db.row.entitlement, "premium");
  await run(db, live(true), ev("EXPIRATION", "SANDBOX"), []);
  assertEquals(db.row.entitlement, "free");
});

Deno.test("environment decision: only SANDBOX in live mode with the flag is special; test mode and PRODUCTION unchanged", () => {
  assertEquals(environmentDecision("PRODUCTION", live(false)), "ok");
  assertEquals(environmentDecision("SANDBOX", live(false)), "mismatch");
  assertEquals(environmentDecision("SANDBOX", live(true)), "sandbox");
  assertEquals(environmentDecision("", live(false)), "ok");
  const test = loadRevenueCatConfig(envOf({ ...BASE_ENV, REVENUECAT_ALLOW_SANDBOX: "true" }));
  assertEquals(environmentDecision("SANDBOX", test), "ok");
  assertEquals(environmentDecision("PRODUCTION", test), "mismatch");
});

Deno.test("TRANSFER: every account in transferred_from and transferred_to is re-read; the new one gains Pro, the old loses it", async () => {
  const db = new ProfileDb();
  db.row = { entitlement: "premium", revenuecat_environment: "PRODUCTION", stripe_subscription_status: null };
  const rows = new Map<string, ProfileDb>();
  const perUser = {
    updateProfile: (u: string, p: Record<string, string | null>, o: Record<string, string>) => {
      const target = rows.get(u) ?? new ProfileDb();
      rows.set(u, target);
      return target.updateProfile(u, p, o);
    },
    eventSeen: (p: string, id: string) => Promise.resolve(rows.get("seen")?.seen.has(`${p}:${id}`) ?? false),
    recordEvent: (r: Record<string, unknown>) => {
      const seen = rows.get("seen") ?? new ProfileDb();
      rows.set("seen", seen);
      return seen.recordEvent(r);
    },
  };
  rows.set(OTHER_ID, Object.assign(new ProfileDb(), { row: { entitlement: "premium", revenuecat_environment: "PRODUCTION", stripe_subscription_status: null } }));
  // RevenueCat now says: the new account (USER_ID) has Pro, the old one (OTHER_ID) has nothing.
  const fetchFn = (url: string) => Promise.resolve(j({ items: url.includes(USER_ID) ? [{ lookup_key: "premium" }] : [] }));
  const transfer = {
    id: "rc_transfer_1",
    type: "TRANSFER",
    environment: "PRODUCTION",
    transferred_from: [OTHER_ID, "$RCAnonymousID:abc"],
    transferred_to: [USER_ID],
    event_timestamp_ms: 1_800_000_000_000,
  };
  const r = await processRevenueCatEvent(transfer, live(false), perUser as never, fetchFn as never, { now: NOW });
  assertEquals(r.ok, true);
  assertEquals(rows.get(USER_ID)!.row.entitlement, "premium");
  assertEquals(rows.get(OTHER_ID)!.row.entitlement, "free");
  assertEquals(transferTargets(transfer).sort(), [OTHER_ID, USER_ID].sort());
  const again = await processRevenueCatEvent(transfer, live(false), perUser as never, fetchFn as never, { now: NOW });
  assertEquals(again.skipped, true);
});

Deno.test("TRANSFER with only anonymous ids is acknowledged, not an error", async () => {
  const db = new ProfileDb();
  const r = await run(db, live(false), { id: "rc_t2", type: "TRANSFER", environment: "PRODUCTION", transferred_to: ["$RCAnonymousID:x"] }, []);
  assertEquals(r.ok, true);
  assertEquals(r.action.reason, "transfer_no_user_ids");
});

// ---- sync-purchases ----
const rcApi = (opts: { active: string[]; subs?: Array<Record<string, unknown>> | "fail"; activeFails?: boolean }) =>
  ((url: string) => {
    if (url.includes("/subscriptions")) {
      return Promise.resolve(opts.subs === "fail" ? j({}, 500) : j({ items: opts.subs ?? [] }));
    }
    if (opts.activeFails) return Promise.resolve(j({}, 500));
    return Promise.resolve(j({ items: opts.active.map((k) => ({ lookup_key: k })) }));
  }) as never;
const reader = (db: ProfileDb) => () => Promise.resolve({ ...db.row });
const sandboxSub = [{ environment: "sandbox", gives_access: true }];
const prodSub = [{ environment: "production", gives_access: true }];

Deno.test("sync: a production purchase the webhook missed is granted", async () => {
  const db = new ProfileDb();
  const r = await syncPurchases(USER_ID, live(false), db, reader(db), rcApi({ active: ["premium"], subs: prodSub }), NOW);
  assertEquals([r.ok, r.entitlement, r.changed, r.reason], [true, "premium", true, "synced"]);
  assertEquals(db.row.revenuecat_environment, "PRODUCTION");
});

Deno.test("sync: sandbox purchase with the flag OFF is refused, nothing written", async () => {
  const db = new ProfileDb();
  const r = await syncPurchases(USER_ID, live(false), db, reader(db), rcApi({ active: ["premium"], subs: sandboxSub }), NOW);
  assertEquals([r.entitlement, r.changed, r.reason], ["free", false, "sandbox_not_allowed"]);
  assertEquals(db.patches, 0);
});

Deno.test("sync: sandbox purchase with the flag ON is granted and stored as SANDBOX", async () => {
  const db = new ProfileDb();
  const r = await syncPurchases(USER_ID, live(true), db, reader(db), rcApi({ active: ["premium"], subs: sandboxSub }), NOW);
  assertEquals([r.entitlement, r.changed, r.reason], ["premium", true, "synced"]);
  assertEquals(db.row.revenuecat_environment, "SANDBOX");
});

Deno.test("sync: sandbox never overwrites a live Stripe plan or a production plan", async () => {
  const stripe = new ProfileDb();
  stripe.row = { entitlement: "free", stripe_subscription_status: "active", revenuecat_environment: null };
  const a = await syncPurchases(USER_ID, live(true), stripe, reader(stripe), rcApi({ active: ["premium"], subs: sandboxSub }), NOW);
  assertEquals(a.reason, "not_applied");
  assertEquals(stripe.row.entitlement, "free");
  const prod = new ProfileDb();
  prod.row = { entitlement: "front_office", stripe_subscription_status: null, revenuecat_environment: "PRODUCTION" };
  const b = await syncPurchases(USER_ID, live(true), prod, reader(prod), rcApi({ active: ["premium"], subs: sandboxSub }), NOW);
  assertEquals(prod.row.entitlement, "front_office");
  assertEquals(b.entitlement, "front_office");
});

Deno.test("sync: a failed read never downgrades, and no active entitlement never writes", async () => {
  const db = new ProfileDb();
  db.row = { entitlement: "premium", stripe_subscription_status: null, revenuecat_environment: "PRODUCTION" };
  const failed = await syncPurchases(USER_ID, live(false), db, reader(db), rcApi({ active: [], activeFails: true }), NOW);
  assertEquals([failed.ok, failed.entitlement, failed.reason], [false, "premium", "read_failed"]);
  const none = await syncPurchases(USER_ID, live(false), db, reader(db), rcApi({ active: [] }), NOW);
  assertEquals([none.ok, none.entitlement, none.reason], [true, "premium", "no_active_entitlement"]);
  assertEquals(db.patches, 0);
});

Deno.test("sync: live mode that cannot tell where the purchase came from fails closed", async () => {
  const db = new ProfileDb();
  const r = await syncPurchases(USER_ID, live(true), db, reader(db), rcApi({ active: ["premium"], subs: "fail" }), NOW);
  assertEquals([r.ok, r.entitlement, r.reason], [false, "free", "environment_unknown"]);
  assertEquals(db.patches, 0);
});

Deno.test("sync limiter: the seventh call inside a minute is refused, a later minute is fine", () => {
  const allow = createSyncLimiter(6, 60_000);
  for (let i = 0; i < 6; i++) assert(allow("u", 1000 + i));
  assertEquals(allow("u", 2000), false);
  assertEquals(allow("other", 2000), true);
  assertEquals(allow("u", 62_000), true);
});

Deno.test("sync-purchases handler: needs a signed-in user, asks about THAT user only, ignores the body", async () => {
  const calls: string[] = [];
  const fetchFn = ((url: string, init?: RequestInit) => {
    calls.push(url);
    if (url.includes("/auth/v1/user")) {
      return Promise.resolve(init?.headers && (init.headers as Record<string, string>).Authorization === "Bearer good" ? j({ id: USER_ID }) : j({}, 401));
    }
    if (url.includes("/rest/v1/profiles") && (init?.method ?? "GET") === "GET") return Promise.resolve(j([{ entitlement: "free" }]));
    if (url.includes("/rest/v1/profiles")) return Promise.resolve(j([{}]));
    if (url.includes("/subscriptions")) return Promise.resolve(j({ items: prodSub }));
    return Promise.resolve(j({ items: [{ lookup_key: "premium" }] }));
  }) as never;
  const deps = { env: envOf({ ...BASE_ENV, REVENUECAT_BILLING_MODE: "live" }), fetch: fetchFn };
  const anon = await syncHandle(new Request("https://x.test/sync-purchases", { method: "POST" }), deps);
  assertEquals(anon.status, 401);
  const res = await syncHandle(
    new Request("https://x.test/sync-purchases", {
      method: "POST",
      headers: { authorization: "Bearer good" },
      body: JSON.stringify({ user_id: OTHER_ID }),
    }),
    deps,
  );
  assertEquals(res.status, 200);
  assert(calls.some((c) => c.includes(`/customers/${USER_ID}/`)));
  assert(!calls.some((c) => c.includes(OTHER_ID)));
  assertEquals((await syncHandle(new Request("https://x.test/sync-purchases"), deps)).status, 405);
});
