# Sign-in provider checklist (needs a real Apple / Google login)

Credentials are Zach-only. Nothing here is committed. Run on a physical iPhone and an iPad (TestFlight build), then once on web.

## One-time setup (Zach)
1. Supabase > Authentication > Providers: enable Apple (Services ID, team id, key id, private key) and Google (Web client id + secret). Under Google, add the iOS client id to "Authorized Client IDs".
2. Apple Developer: App ID com.fantasygmlab.app has Sign in with Apple on (entitlement is already in ios/FantasyGMLab/*.entitlements and app.json usesAppleSignIn).
3. Google Cloud: create an iOS client (bundle id com.fantasygmlab.app) and an Android client (package com.fantasygmlab.app + SHA-1). Put ids in mobile/.env as EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID / _ANDROID_ / _WEB_.
4. iOS only: add the URL scheme `com.googleusercontent.apps.<ios client id prefix>` to CFBundleURLSchemes in app.json (ios.infoPlist) and ios/FantasyGMLab/Info.plist. Without it Google cannot return to the app.
5. Supabase > Authentication > URL Configuration: Site URL https://fantasygmlab.com (web origin); add the web origin(s) to Redirect URLs.

## Mobile, Apple
1. Fresh install. Sign-in screen shows the white Apple button. Tap it, finish Face ID.
2. See: onboarding (level step), no error text. Tap Decide later: Home appears.
3. Cancel test: tap Apple, dismiss the sheet. See: no error, button taps again.
4. Supabase > Authentication > Users: new row, provider apple, an id. Logs show a token grant, no 4xx.
5. Delete account from More: Apple token revocation prompt appears.

## Mobile, Google
1. Tap "Continue with Google", pick an account. See: returns to the app signed in, onboarding shows.
2. Cancel test: close the Google sheet. See: no error, no spinner, button taps again.
3. Supabase Users: row with provider google; auth logs show login via id_token, no "nonce" or "audience" error.
4. Missing client id build: the Google button must be absent (not dead).

## Skip / Done (App Review 2.1a)
1. New account, onboarding step 1: tap Decide later. See: Home (connect a league) within one second.
2. Repeat, tap Continue, pick a level, tap Connect my league. See: Home.
3. iPad (portrait and landscape): same two paths.

## Web
1. fantasygmlab.com sign-in: Continue with Google and with Apple each redirect, return signed in.
2. Cancel at the provider, press Back: both buttons re-enable, no stuck "Redirecting".
3. Supabase Users rows show provider google / apple; account events table shows sign_up once.

If a step fails, record the auth log line and screenshot before changing anything.
