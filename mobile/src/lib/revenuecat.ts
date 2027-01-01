import { InteractionManager, Platform } from 'react-native';
import Purchases, {
  INTRO_ELIGIBILITY_STATUS,
  type PurchasesError,
  type PurchasesOffering,
  type PurchasesPackage,
} from 'react-native-purchases';

import { env } from './env';
import { supabase } from './supabase';
import {
  IDENTITY_FAILED_MESSAGE,
  ensureIdentity,
  followUpAfterSync,
  requestPurchaseSync,
  shouldSyncPurchases,
  syncWithRetry,
  type PurchaseFollowUp,
  type SyncOutcome,
} from './purchaseSync';
import { announcePlanChanged } from './planChange';
import { createLatePlanWatcher } from './latePlanChange';
import { isPurchaseCancel, isPurchasePending, purchaseErrorMessage } from './purchaseErrors';
import { resolveEligibility, type IntroEligibility } from './freeTrial';
import {
  FREE,
  FRONT_OFFICE,
  PRO,
  PRO_ENTITLEMENT_ID,
  isAtLeast,
  resolveEntitlementTier,
  type EntitlementTier,
} from './entitlementTier';

export { FREE, FRONT_OFFICE, PRO, isAtLeast, resolveEntitlementTier, type EntitlementTier };

/** Back-compat alias for the pre-existing exported name. */
const PREMIUM_ENTITLEMENT_ID = PRO_ENTITLEMENT_ID;

let configured = false;

// Configuration is deferred past the first frame (`scheduleRevenueCatConfigure`), so every reader awaits `settled()` instead of
// reading `configured` directly: an entitlement/offering/identify call made before the SDK is configured waits for it rather than
// answering "Free" / "not available" (which would flash a paying user's tags, or drop the logIn).
let configureScheduled = false;
let markSettled: () => void = () => {};
const settledPromise = new Promise<void>((resolve) => {
  markSettled = resolve;
});

async function settled(): Promise<boolean> {
  if (!configured && configureScheduled) await settledPromise;
  return configured;
}

/** Call once at app startup, after we know whether an SDK key exists for this platform. */
export function configureRevenueCat(): void {
  try {
    if (configured) return;
    const apiKey = Platform.select({
      ios: env.revenueCatIosKey,
      android: env.revenueCatAndroidKey,
      default: '',
    });
    if (!apiKey) {
      // Web/dev fallback or a platform without a key yet — purchases simply
      // won't be available; entitlement still comes from Supabase profiles.
      return;
    }
    Purchases.configure({ apiKey });
    configured = true;
    watchForLatePlanChange();
  } finally {
    markSettled();
  }
}

// A purchase can complete outside the Paywall (the store finishing a pending or "ask to buy" charge later, a purchase made on
// another device). The SDK tells us when the customer's entitlements change; when Pro appears that we have not announced, the
// watcher asks the server to confirm the plan and then says so through the same plan-changed step the purchase helpers use
// (lib/latePlanChange.ts, tested without the SDK).
const latePlan = createLatePlanWatcher({ sync: () => syncPurchasesNow(), announce: announcePlanChanged });
function watchForLatePlanChange(): void {
  try {
    void Purchases.getCustomerInfo()
      .then((info) => latePlan.seed(resolveEntitlementTier(info)))
      .catch(() => {});
    Purchases.addCustomerInfoUpdateListener((info) => {
      void latePlan.onTier(resolveEntitlementTier(info));
    });
  } catch {
    // Never let a listener problem break configuration.
  }
}

/**
 * Configure RevenueCat after the first frame instead of in the first effect: the native SDK start-up (store connection, receipt
 * check) used to run in the launch window. Readers wait for it through `settled()`, so behaviour is unchanged, only later.
 */
export function scheduleRevenueCatConfigure(): void {
  if (configured || configureScheduled) return;
  configureScheduled = true;
  InteractionManager.runAfterInteractions(() => configureRevenueCat());
}

// The signed-in Supabase user the SDK must be logged in as. A purchase made under any other id (the SDK's anonymous
// one, before logIn finished) can never be matched to the account, so purchase and restore check this first.
let wantedUserId: string | null = null;

/** true once the SDK's user id is the signed-in user (retrying logIn); true when nobody is signed in or the SDK is off. */
export async function ensureRevenueCatIdentity(): Promise<boolean> {
  if (!wantedUserId) return true;
  if (!(await settled())) return true;
  return ensureIdentity({
    expected: wantedUserId,
    getAppUserID: () => Purchases.getAppUserID(),
    logIn: (id) => Purchases.logIn(id),
  });
}

/** Attach the signed-in Supabase user id so RevenueCat and our backend agree on identity. Resolves true once it is verified. */
export async function identifyRevenueCatUser(supabaseUserId: string): Promise<boolean> {
  wantedUserId = supabaseUserId;
  return ensureRevenueCatIdentity();
}

export async function signOutRevenueCatUser(): Promise<void> {
  wantedUserId = null;
  if (!(await settled())) return;
  await Purchases.logOut();
}

/**
 * Ask the server to re-read THIS signed-in user's entitlements from RevenueCat and apply them (supabase/functions/
 * sync-purchases). The server never trusts the client about the plan; this is only a nudge for when the store charged
 * but the webhook has not landed or never will (sandbox purchase in live mode, a transfer between accounts).
 */
export async function syncPurchasesNow(): Promise<SyncOutcome> {
  return syncWithRetry(async () => {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) return { reached: false, isPro: false, reason: 'signed_out' };
    return requestPurchaseSync({
      supabaseUrl: env.supabaseUrl,
      anonKey: env.supabaseAnonKey,
      accessToken: token,
      fetchFn: (url, init) => fetch(url, init),
    });
  });
}

/** App start / foreground: when the store says Pro but the server says Free, sync once. Returns true if it changed anything. */
export async function syncPurchasesIfStoreSaysPro(serverPlan: string | null | undefined): Promise<boolean> {
  try {
    const storeTier = await getEntitlementTier();
    if (!shouldSyncPurchases({ storeTier, serverPlan })) return false;
    return (await syncPurchasesNow()).isPro;
  } catch {
    return false;
  }
}

/** The current entitlement tier ('free' | 'pro' | 'front_office'), resolved
 * from RevenueCat. Not configured (no SDK key for this platform) resolves
 * Free, matching every other "not configured" fallback in this module. */
export async function getEntitlementTier(): Promise<EntitlementTier> {
  if (!(await settled())) return FREE;
  const info = await Purchases.getCustomerInfo();
  return resolveEntitlementTier(info);
}

/**
 * Back-compat: true for Pro **or** Front Office (i.e. "has paid access") —
 * same meaning this function had before Front Office existed, just widened
 * rather than rewritten, mirroring the web's PR #996 treatment of
 * `premium.is_premium_user()`. Existing call sites that gate on this as a
 * plain paying-customer check keep working unchanged and now correctly
 * include Front Office subscribers too.
 */
export async function hasPremiumEntitlement(): Promise<boolean> {
  return isAtLeast(await getEntitlementTier(), PRO);
}

/** True only for the Front Office tier specifically (not just "paid"). */
export async function hasFrontOfficeEntitlement(): Promise<boolean> {
  return (await getEntitlementTier()) === FRONT_OFFICE;
}

/** The current offering (dashboard-configured), or null if unavailable. */
export async function getCurrentOffering(): Promise<PurchasesOffering | null> {
  if (!(await settled())) return null;
  const offerings = await Purchases.getOfferings();
  return offerings.current;
}

/**
 * Per-product introductory-offer (free trial) eligibility from RevenueCat, keyed
 * by store product identifier. Empty when not configured or on any failure, so
 * callers treat a missing key as 'unknown' (which shows no trial on iOS).
 */
export async function getIntroEligibility(productIds: string[]): Promise<Record<string, IntroEligibility>> {
  if (productIds.length === 0 || !(await settled())) return {};
  const read = async (): Promise<Record<string, IntroEligibility>> => {
    const result = await Purchases.checkTrialOrIntroductoryPriceEligibility(productIds);
    const out: Record<string, IntroEligibility> = {};
    for (const id of productIds) {
      const status = result[id]?.status;
      out[id] =
        status === INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_ELIGIBLE
          ? 'eligible'
          : status === INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_INELIGIBLE
            ? 'ineligible'
            : status === INTRO_ELIGIBILITY_STATUS.INTRO_ELIGIBILITY_STATUS_NO_INTRO_OFFER_EXISTS
              ? 'no_offer'
              : 'unknown';
    }
    return out;
  };
  return resolveEligibility(read);
}

/** ISO end of an in-progress store trial (active entitlement in a TRIAL period), else null. */
export async function activeTrialEnd(): Promise<string | null> {
  if (!(await settled())) return null;
  try {
    const info = await Purchases.getCustomerInfo();
    const entitlement = info.entitlements.active[PRO_ENTITLEMENT_ID];
    if (!entitlement || entitlement.periodType !== 'TRIAL') return null;
    return entitlement.expirationDate;
  } catch {
    return null;
  }
}

export interface PurchaseOutcome {
  /** True once the purchase completed and at least the Pro entitlement is
   * active (kept for backward compatibility with existing callers — see
   * `hasPremiumEntitlement` above for why this now also covers Front
   * Office). */
  purchased: boolean;
  /** True if the user backed out of the store sheet — not an error, don't show one. */
  cancelled: boolean;
  /** True when the store is waiting for someone to approve the purchase (Ask to Buy): not a failure, Pro unlocks on its own later. */
  pending?: boolean;
  /** Plain words for what happened, set when the person should be told (a failure, or a purchase waiting for approval). */
  errorMessage?: string;
  /** The resolved tier after the purchase, when one completed. Front Office
   * has no purchasable store products yet, so this is 'pro' for every
   * purchase this app can currently offer — exposed for forward
   * compatibility once Front Office products exist. */
  tier?: EntitlementTier;
  /** Set when the store charge went through: whether Pro is unlocked on the server, still unlocking (retry), or locked. */
  followUp?: PurchaseFollowUp;
}

/** Buy a package and report a plain outcome — callers don't need to know RevenueCat's error shape. */
export async function purchasePackage(pack: PurchasesPackage): Promise<PurchaseOutcome> {
  if (!(await settled())) {
    return { purchased: false, cancelled: false, errorMessage: 'Purchases are not available on this build.' };
  }
  // Never charge a purchase that cannot be matched to the account.
  if (!(await ensureRevenueCatIdentity())) {
    return { purchased: false, cancelled: false, errorMessage: IDENTITY_FAILED_MESSAGE };
  }
  try {
    const { customerInfo } = await Purchases.purchasePackage(pack);
    const tier = resolveEntitlementTier(customerInfo);
    // The store charged. Whatever the SDK's own view says, ask the server to confirm (or apply) the plan.
    const followUp = followUpAfterSync(await syncPurchasesNow());
    const purchased = isAtLeast(tier, PRO) || followUp === 'unlocked';
    latePlan.record(tier);
    if (purchased) announcePlanChanged();
    return { purchased, cancelled: false, tier, followUp };
  } catch (e) {
    const error = e as PurchasesError;
    if (isPurchaseCancel(error.code)) {
      return { purchased: false, cancelled: true };
    }
    // Ask to Buy and the like: the store holds the purchase for approval and the late-plan watcher unlocks it when it lands.
    return { purchased: false, cancelled: false, pending: isPurchasePending(error.code), errorMessage: purchaseErrorMessage(error.code) };
  }
}

export interface RestoreOutcome {
  /** The store says this Apple ID / Google account has Pro. */
  active: boolean;
  /** Only when active: the server now says Pro, is still unlocking, or stays locked. */
  followUp: PurchaseFollowUp | null;
}

/** Re-sync entitlement state without a purchase: the "Restore purchases" button. */
export async function restorePurchases(): Promise<RestoreOutcome> {
  if (!(await settled())) return { active: false, followUp: null };
  if (!(await ensureRevenueCatIdentity())) throw new Error(IDENTITY_FAILED_MESSAGE);
  const info = await Purchases.restorePurchases();
  const active = isAtLeast(resolveEntitlementTier(info), PRO);
  if (!active) return { active: false, followUp: null };
  const followUp = followUpAfterSync(await syncPurchasesNow());
  latePlan.record(resolveEntitlementTier(info));
  announcePlanChanged();
  return { active: true, followUp };
}

/**
 * A free trial that ran its course and expired without converting to a paid
 * subscription — distinct from "never subscribed" (no entitlement history at
 * all) and from "currently on a paid plan" (`isActive` would be true). Drives
 * the one-time "your trial ended — here's the new pricing" interstitial (Zach,
 * 2026-10-16): checked against `entitlements.all` (every entitlement this
 * account has ever held, active or not), not `entitlements.active`, since a
 * lapsed trial is by definition no longer active.
 *
 * Returns the trial's own expiration date (ISO string) when one is found, so
 * the caller can key its "already shown" flag to this specific lapse —
 * null when there's no lapsed-trial history at all.
 */
export async function lapsedTrialExpiration(): Promise<string | null> {
  if (!(await settled())) return null;
  const info = await Purchases.getCustomerInfo();
  const entitlement = info.entitlements.all[PRO_ENTITLEMENT_ID];
  if (!entitlement || entitlement.isActive || entitlement.periodType !== 'TRIAL') return null;
  return entitlement.expirationDate;
}

export { PREMIUM_ENTITLEMENT_ID };
