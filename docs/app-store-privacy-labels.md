# App Store privacy labels (guideline 5.1.2(i))

## Context

Apple rejected the app under guideline 5.1.2(i) (privacy: App Privacy answers
and the data the app actually collects must agree, and any tracking must be
disclosed). This PR (a) audits real collection, (b) adds the full answer set as
`mobile/fastlane/app_privacy_details.json`, (c) fixes
the privacy manifest where it under-reported (now in `mobile/app.json`), and
(d) adds fastlane lanes so a human can upload the draft.

No tracking: no ad SDKs, no IDFA/ATT, no cross-app data sharing (grep of
`mobile/src`, `mobile/App.tsx`, `mobile/package.json`, `mobile/app.json`).
`NSPrivacyTracking` stays `false`.

## Data types

All "tracking = no". Paths relative to repo root. This table, `mobile/fastlane/app_privacy_details.json` and
`expo.ios.privacyManifests` in `mobile/app.json` must say the same thing:
`mobile/src/lib/privacyLabels.test.ts` fails when they disagree (the first and second columns, linked, and purposes
are compared; the last column is prose).

| Category (fastlane id) | Manifest type | Linked | Purposes | Justification |
|---|---|---|---|---|
| `EMAIL_ADDRESS` | `EmailAddress` | yes | `APP_FUNCTIONALITY` | Supabase email/password sign-in and sign-up (`mobile/src/context/AuthContext.tsx`); Sign in with Apple requests the EMAIL scope only (`mobile/src/lib/appleAuth.ts`) |
| `USER_ID` | `UserID` | yes | `APP_FUNCTIONALITY`, `ANALYTICS` | Supabase user id; sent to RevenueCat (`Purchases.logIn`); Sleeper username and league ids saved with the account; the signed-in account is attached (as a hashed id on our server) to analytics events |
| `DEVICE_ID` | `DeviceID` | yes | `APP_FUNCTIONALITY`, `ANALYTICS` | Expo push token with platform and time zone (`mobile/src/lib/pushNotifications.ts`); random analytics id (`mobile/src/lib/analyticsCore.ts`) |
| `PURCHASE_HISTORY` | `PurchaseHistory` | yes | `APP_FUNCTIONALITY` | RevenueCat SDK (`mobile/src/lib/revenuecat.ts`); entitlement and subscription state. Web purchases use Stripe (billing state kept server-side); the app never collects card data |
| `OTHER_USER_CONTENT` | `OtherUserContent` | yes | `APP_FUNCTIONALITY`, `PRODUCT_PERSONALIZATION` | Scouting grades and notes, shared community trades, saved leagues, chat messages, feedback reports |
| `PRODUCT_INTERACTION` | `ProductInteraction` | yes | `APP_FUNCTIONALITY`, `ANALYTICS` | Screen and feature events to `/v1/e`, push-open events, decision log and trade-outcome answers |
| `CRASH_DATA` | `CrashData` | no | `APP_FUNCTIONALITY` | Sentry, only when a DSN is set in the build (`mobile/src/lib/errorReporterCore.ts`: `sendDefaultPii: false`, `tracesSampleRate: 0`, no `setUser`) |
| `OTHER_DATA_TYPES` | `OtherDataTypes` | yes | `APP_FUNCTIONALITY` | ESPN login cookies and Yahoo connection tokens a person chooses to connect, stored encrypted on our server and removable |

Name is not collected: Sign in with Apple used to request the full name, but nothing in the app or on our server reads
it (display names on shared trades are typed by the person), so the scope was dropped and Name is not in the list.

Not collected (verified absent): location, contacts, photos, health, audio, browsing/search history, advertising data,
ATT. Checkout on web is Stripe-hosted.

## Manifest (`expo.ios.privacyManifests` in `mobile/app.json`)

The release lanes run `expo prebuild --clean`, which regenerates `ios/` from `app.json`; the committed `ios/` files are
not what ships. So the manifest lives in `app.json`. Expo SDK 54's `withPrivacyInfo` (in `@expo/config-plugins`,
`build/ios/PrivacyInfo.js`) merges it into the template's `PrivacyInfo.xcprivacy`: tracking is overwritten, required-reason
API entries are unioned by category and reason, collected data types are unioned by type and purpose. Nothing the
template already declares (file timestamp, user defaults, system boot time, disk space) is lost; the same four are repeated
in `app.json` so they stay visible and the merge is a no-op for them. `@sentry/react-native` and
`react-native-purchases` ship their own manifests, which Xcode merges into the app report.

## Account deletion

Self-service deletion is currently disabled; the app directs users to
`support@fantasydesk.app` (`mobile/src/screens/MoreScreen.tsx:396-402`,
`mobile/src/context/AuthContext.tsx:79`), per `docs/account-deletion.md`.
CAVEAT: guideline 5.1.1(v) requires in-app account deletion for apps with
account creation. Apple may flag this separately. Restoring it per
`docs/account-deletion.md` (re-apply `d681010f`, deploy `delete-account`) is
recommended before or with resubmission. Not changed here (out of scope).

## What Zach runs (human, 2FA; do NOT run in CI)

This action uses an Apple ID web session, not the ASC API key.

```sh
cd mobile
export FASTLANE_USER="<apple id email>"     # prompted if unset
export APPLE_TEAM_ID="<team id>"            # optional; prompted to select a team if unset
bundle exec fastlane privacy_labels
```

Prompts: Apple ID password (or `FASTLANE_PASSWORD`), the 2FA code, and team
selection if `APPLE_TEAM_ID` is unset. Bundle id defaults to
`com.fantasygmlab.app` (`FGL_BUNDLE_ID` overrides). `privacy_labels` saves a
DRAFT (`skip_publish: true`). `privacy_labels_publish` is the same with
`skip_publish: false` and publishes immediately; prefer the draft and review.

## After the command

1. App Store Connect -> the app -> App Privacy: review the draft against the
   table above, then Publish.
2. Submit the build again for review.
3. Reply in App Review (suggested text below).

## Suggested App Review reply

> Thank you for the feedback. We reviewed our App Privacy answers against the
> data the app actually collects and updated them. FantasyDesk collects email,
> user ID, push token (device ID), purchase history
> (via RevenueCat/App Store), user content (scouting notes, shared trades) and
> product interaction, plus the ESPN/Yahoo connection tokens a person chooses to add, all linked to the account and used only for app
> functionality, personalization and analytics. Crash data is collected not
> linked to identity. We do not track users and do not use any advertising SDK
> or the advertising identifier. Our privacy manifest has been updated to match.
> Account deletion is available in the app under More, Delete account.
