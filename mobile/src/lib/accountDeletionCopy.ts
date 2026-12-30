/** Account deletion copy shared by the Account page. Mirrored in mobile/src/lib/accountDeletionCopy.ts. */
export const DELETE_ACCOUNT_SUMMARY =
  "Permanently deletes your account and everything tied to it: saved leagues, your Watchlist, scouting reports, decision history, notification settings and push tokens. This cannot be undone.";

export const DELETE_ACCOUNT_STRIPE_NOTE =
  "If you subscribe on the web, we cancel that subscription first, so you are not billed again.";

export const DELETE_ACCOUNT_APP_STORE_NOTE =
  "Subscribed through the App Store? Apple does not let us cancel it for you. Cancel it in iOS Settings, then Subscriptions, or you will keep being charged.";

export const GOOGLE_PLAY_NOTE =
  "Subscribed through Google Play? Google does not let us cancel it for you. Cancel it in Google Play, under Payments and subscriptions, then Subscriptions, or you will keep being charged.";

export const GOOGLE_PLAY_SUBSCRIPTIONS_URL = "https://play.google.com/store/account/subscriptions";

/** The store note and the button that opens that store's own subscriptions page, worded for the phone's platform. */
export function storeSubscriptionCopy(os: string): { note: string; buttonLabel: string } {
  return os === "android"
    ? { note: GOOGLE_PLAY_NOTE, buttonLabel: "Open Google Play subscriptions" }
    : { note: DELETE_ACCOUNT_APP_STORE_NOTE, buttonLabel: "Open Subscriptions" };
}

export const APP_STORE_SUBSCRIPTIONS_URL = "https://apps.apple.com/account/subscriptions";

export const DELETE_ACCOUNT_FAILED = "We could not delete your account. Nothing was deleted. Try again in a moment.";
