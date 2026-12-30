/**
 * The two files that let a phone open FantasyDesk links in the app instead of the browser. Everything in them is public by design:
 * Apple's team id plus bundle id, and the fingerprint of the certificate Google Play signs the app with.
 * Only the link shapes the app handles are listed (mobile RootNavigator: joinCodeFromUrl, tryTabFromUrl); every other page stays on the web.
 * Android's half is `android.intentFilters` in mobile/app.json, and appLinks.test.ts keeps the two lists the same.
 */
export const APP_LINK_PATHS = ["/join/", "/try/"] as const;

const APPLE_APP_ID = "XCKMVBY354.com.fantasygmlab.app";
const ANDROID_PACKAGE = "com.fantasygmlab.app";
const PLAY_SIGNING_SHA256 = "22:26:C7:AB:CF:6B:F6:13:7E:AE:8D:FF:2B:39:0D:5E:75:9C:C2:7E:92:30:00:4B:F2:94:2A:F3:E8:62:0A:07";

export const APPLE_APP_SITE_ASSOCIATION = {
  applinks: { details: [{ appIDs: [APPLE_APP_ID], components: APP_LINK_PATHS.map((path) => ({ "/": `${path}*` })) }] },
};

export const ANDROID_ASSET_LINKS = [
  {
    relation: ["delegate_permission/common.handle_all_urls"],
    target: { namespace: "android_app", package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: [PLAY_SIGNING_SHA256] },
  },
];
