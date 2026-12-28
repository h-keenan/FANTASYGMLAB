# Home screen widgets (iPhone and Android)

Status: built, SWITCHED OFF. Phase 1 only: the app writes a small snapshot; a widget never holds a login and never calls the server.

## Widgets
My matchup, Next move, Alerts. Small and medium on iPhone; 2x2 and 4x2 (flexible) on Android. Dark and light. Boards: the approved mockups (board_iphone.png, board_android.png).
Each shows when it was last updated. Nothing says "live": a widget is a recent snapshot, not a scoreboard.

## Rules
- League for My matchup and Alerts: the league you opened most recently, if it is still one of your saved leagues; otherwise your first saved league.
- Next move: the server's top open move across all leagues. Free and Pro follow the server (Free gets lineup moves only; locked kinds are dropped). No gate is added here.
- Win chance only when the server gives one; otherwise "Leading by 8.7".
- Old data: older than 2 hours on game days (Thu, Sat, Sun, Mon, or any game in progress) or 12 hours otherwise, scores are dimmed with "May be behind". Both limits are for founders to confirm.
- Stored: league and team names, scores, win chance, a move sentence and its deadline, alert titles, times. No email, token or ids. Taps carry a short fingerprint of the league id, matched only against the signed-in user's own leagues.
- Written when the app opens, comes forward and goes to the background. Erased at sign-out, account switch and account deletion (all run through purgeAccountStorage).
- Missing "no game now" next-matchup time: the matchup route does not return one, so the widget says "No game right now" without inventing a time.

## Switches (both OFF by default, separate from Live Activities)
- Build: `FANTASYDESK_HOME_WIDGETS=1` when running `expo prebuild`. iOS adds the widget extension target (same one Live Activities use), the App Group entitlement and the bridge. Android adds three receivers, Kotlin and resources, no new dependency.
- App: `EXPO_PUBLIC_HOME_WIDGETS_ENABLED=1` in the build environment.
- Both off: the generated native projects and app behavior are unchanged (tests in plugins/withHomeWidgets.test.js).

## Apple account steps (a founder with Apple Developer access)
1. Register App Group `group.com.fantasygmlab.app` and enable it on `com.fantasygmlab.app`.
2. Create App ID `com.fantasygmlab.app.widgets` with the same group.
3. Regenerate provisioning profiles for both IDs; make fastlane / Xcode Cloud signing cover the second bundle ID.
4. Mention the widgets in App Store review notes. Nothing needed for Google Play.

## Not verified
Swift type-checks with `swiftc -typecheck` (iOS 16.2 SDK, all switch combinations) but was never built or run. Kotlin was never compiled; Android resources compile and link with aapt2. No device, simulator or emulator was used.
