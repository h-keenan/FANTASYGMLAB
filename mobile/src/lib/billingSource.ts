/**
 * Where a Pro plan is billed, and what "Manage" should do about it.
 *
 * The server sends `billing_source` on GET /v1/me, derived from the stored
 * billing columns (Stripe subscription vs RevenueCat store purchase). This ONE
 * module holds the routing rule and every word of copy for web and the app, so
 * they cannot drift. It is byte-identical in web-next/src/lib and
 * mobile/src/lib; scripts/check_billing_copy.mjs fails CI if the two differ or
 * the copy carries an em-dash. No imports, so it runs under node --test.
 *
 * Routing (surface = where the person is looking):
 *   web,  stripe  -> open the Stripe billing portal (unchanged)
 *   web,  store   -> explain it is billed by the App Store or Google Play, link both
 *   web,  unknown -> open the Stripe portal (unchanged) plus a one-line note
 *   app,  store   -> the device store's subscription settings (unchanged)
 *   app,  stripe  -> open the web account page, where Manage Billing opens Stripe
 *   app,  unknown -> the device store's subscription settings (unchanged) plus a one-line note
 *   ios,  stripe  -> plain text only: an iPhone app never leads anywhere to buy or pay on the web (no link, no button)
 *   ios,  other   -> same as app
 */
export type BillingSource = "stripe" | "store" | "unknown";
export type BillingSurface = "web" | "app" | "ios";
export type ManageAction = "stripe_portal" | "store_settings" | "web_account" | "text_only";

export interface ManageBilling {
  action: ManageAction;
  /** Button / row label. */
  label: string;
  /** One short explanation under the action, "" when none is needed. */
  note: string;
}

/** Path on the web app that holds the Manage Billing button (existing route). */
export const WEB_ACCOUNT_PATH = "/account";

export const APPLE_SUBSCRIPTIONS_URL = "https://apps.apple.com/account/subscriptions";
export const GOOGLE_SUBSCRIPTIONS_URL = "https://play.google.com/store/account/subscriptions";

export const BILLING_COPY = {
  manageBilling: "Manage Billing",
  manageSubscription: "Manage subscription",
  manageOnWeb: "Manage on the web",
  manageInStore: "Manage in the App Store or Google Play",
  openAppStore: "App Store",
  openGooglePlay: "Google Play",
  storeNoteWeb: "Your Pro plan is billed by the App Store or Google Play, so it cannot be changed here. Manage or cancel it in your store subscriptions.",
  webNoteApp: "You subscribed on the web, so billing is managed there. Open your account and choose Manage Billing.",
  webNoteIos: "You subscribed on the web, so billing is managed where you subscribed.",
  unknownNoteWeb: "We could not tell where you subscribed. If this does not open, manage your plan in the App Store or Google Play.",
  unknownNoteApp: "We could not tell where you subscribed. If you subscribed on the web, manage billing at your web account.",
  portalError: "Could not open the billing portal.",
} as const;

/** Normalizes whatever the server sent; anything unexpected is "unknown". */
export function billingSourceOf(value: unknown): BillingSource {
  const v = String(value ?? "").toLowerCase();
  return v === "stripe" || v === "store" ? v : "unknown";
}

export function manageBilling(source: unknown, surface: BillingSurface): ManageBilling {
  const s = billingSourceOf(source);
  if (surface === "web") {
    if (s === "store") return { action: "store_settings", label: BILLING_COPY.manageInStore, note: BILLING_COPY.storeNoteWeb };
    return { action: "stripe_portal", label: BILLING_COPY.manageBilling, note: s === "unknown" ? BILLING_COPY.unknownNoteWeb : "" };
  }
  if (s === "stripe" && surface === "ios") return { action: "text_only", label: BILLING_COPY.manageOnWeb, note: BILLING_COPY.webNoteIos };
  if (s === "stripe") return { action: "web_account", label: BILLING_COPY.manageOnWeb, note: BILLING_COPY.webNoteApp };
  return { action: "store_settings", label: BILLING_COPY.manageSubscription, note: s === "unknown" ? BILLING_COPY.unknownNoteApp : "" };
}
