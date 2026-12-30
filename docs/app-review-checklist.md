# App Review checklist (build for Apple review, 2.1(a))

**Nothing in this document was run on a phone.** Section G records a run in one iOS simulator (iPhone 17, iOS 26.0) against a mock server. Every "result from code" below comes from reading the code and running the
automated tests (mobile `npm test`, `tsc`, web `vitest`, the `scripts/check_*` guards). The "real phone" column is empty on
purpose: two people must fill it in on a real iPhone before the build goes to Apple.

Result key: **pass** = traced in code, handler does something visible; **fixed** = was a defect, fixed on this branch;
**fail** = still broken; **open** = code cannot settle it, needs a phone or the server.

## A. Sign-up and sign-in

| Path or button | Expected result | Result from code | Real phone |
|---|---|---|---|
| Age gate (first launch) | Must pass before any sign-in option shows | pass (`LoginScreen` shows `AgeGate` first) | |
| Welcome "Get started" | Opens the sign-in form in sign-up mode | pass | |
| Welcome "I already have an account" | Opens the form in sign-in mode | pass | |
| Sign in with Apple | Signs in and lands on first-run cards. Cancel returns to the form with the button usable. Error shows a message | pass (busy guard, error shown, cancel clears busy) | |
| Continue with Google | Same as Apple | pass (shows only when Google is available) | |
| Email, Continue | Goes to the password step; disabled until an email is typed | pass | |
| Email sign-up, "Sign up" | Account created. If email confirmation is on: a "check your email" note; if off: signed in and first-run cards | pass. Open: which one happens depends on the Supabase project setting | |
| Email sign-in, "Sign in" | Signs in. Wrong password shows the server message | pass | |
| Sign-in or sign-up with no network | A message, spinner stops, button usable again | **fixed** (`LoginScreen.submit` could leave the spinner on if the call threw; now caught, with a double-tap guard) | |
| Double tap on Sign in / Sign up | One request | **fixed** (guard added) | |
| "Forgot password?" then "Send reset link" | Neutral "if an account exists" note. No network shows a message | **fixed** (same catch and guard). Open: the link in the email opens the website, not the app | |
| "Back to sign in" from reset | Returns to the form | pass | |
| "New here? Create an account" / "Have an account? Sign in" | Switches mode | pass | |
| "Try a sample league" (signed out) | Opens the sample league, no account; header Back returns | pass | |
| Terms of Use / Privacy Policy links | Opens a sheet, "Done" or swipe closes it | pass (one sheet, not nested) | |
| Sign out (Leagues screen and Account screen) | Confirms in place, then returns to the sign-in welcome | pass (in-place confirm, no pop-up) | |
| Sign out, then sign in as another account | Sees only that account's data and its own first-run cards | pass (per-account storage is purged and the first-run flag is per account) | |
| Delete account | Dialog with Cancel / Open Subscriptions / Delete; Delete signs out. Failure shows a message | **fixed** (a thrown network failure left the screen in a "deleting" state; now caught, double-tap guarded) | |
| Delete account, "Open Subscriptions" | Opens the App Store subscriptions page, or says it could not | **fixed** (failure used to be silent) | |

## B. First-run cards (Onboarding)

| Path or button | Expected result | Result from code | Real phone |
|---|---|---|---|
| Welcome card "Get started" (no Skip, no Back on this card) | Goes to Sports | pass | |
| Sports card | Shows Football only, ticked. Nothing unfinished is visible | **fixed** (other sports and "Coming soon" removed; they return by flipping `live` in `lib/onboardingFlow.ts`) | |
| "Have you played" (Beginner / Advanced) | Must pick one; Continue is disabled with the hint "Pick one to continue" until then | pass | |
| Pick Beginner | Shows team, roles, how it works, practice, plans, connect | pass | |
| Pick Advanced | Shows team, plans, connect | pass | |
| Team pick | Tapping a team marks it, shows "Your starting team"; Continue works with no pick | pass | |
| Roles, How it works | Continue moves on | pass | |
| "Practice with a made-up league" (How card, Practice card, Connect card) | Finishes the cards and opens Fantasy Sim quick start | pass. Open: see "Hand-off to a deep link" below | |
| Plans card: plan rows | Selecting a row marks it | pass | |
| Plans card: buy button | Store sheet. Cancel does nothing else. Error shows a message. Guest is asked to create an account first | pass | |
| Plans card: "Continue with Free" | Goes to Connect | pass | |
| Plans card: "Restore purchases" | Restores or says none found; no network says so | pass | |
| Plans card: Terms / Subscription Terms / Privacy | Opens the legal page | pass | |
| Plans card when the store has no plans | "Try again" button and Continue with Free still work, no invented price | pass | |
| Skip (top right, every card except Welcome) | Leaves the cards, lands on Leagues | pass; **fixed** double tap sent the analytics event and the leave twice | |
| Back (bottom left, every card after the first) | One card back | pass | |
| Swipe left or right | Moves one card; cannot pass the level question before choosing | pass | |
| Connect card, "Connect my league" tab | Finishes the cards and lands on Leagues, which holds the connect form | pass | |
| Connect card, "Sample" tab | Finishes and opens the sample league | pass | |
| Connect card, "Fantasy Sim" tab | Finishes and opens Fantasy Sim | pass | |
| "Start your first league" guide link | Opens the guide screen; its Connect and Practice buttons both leave to Leagues / Fantasy Sim | pass | |
| Double tap on any leaving button (Finish, Practice, Connect, Sample) | Leaves once | **fixed** (one guard for the whole screen) | |
| Replay the tour (Account screen) | Feature slides; Skip / Done return to the Account screen | pass | |
| Team step example card (only when friends leagues are on) | A card that only shows | **fixed** (it was a button with an empty handler; now not a button) | |
| Friends leagues choice ("Start a league", join code) | Only appear if the server says friends leagues are on | pass. Server flag is off today and the options call 404s to "unavailable", so none of it shows | |

## C. Connecting a league (Leagues screen, "Add a league")

| Path or button | Expected result | Result from code | Real phone |
|---|---|---|---|
| "Add league" (empty state) and "Don't have a Sleeper league yet?" | Opens the Add a league sheet; the second also opens the Sleeper help | pass | |
| Platform tiles: Sleeper, Yahoo, ESPN, Fleaflicker, MFL | Each shows only its own step; "Back" returns to the tiles | pass | |
| Sleeper: username, "Connect" | Finds leagues, lists them with check boxes, then Connect saves. Wrong username shows a message and a sample-league button | pass | |
| Sleeper: no network | Message, button usable again | pass (error state shown in the sheet) | |
| Sleeper: Cancel | Closes the sheet and clears it | pass | |
| ESPN / Fleaflicker / MFL: league ID, season, team, save | One input per step; wrong ID shows a message; Cancel closes | pass (shared `EspnLeagueImport`) | |
| Yahoo: sign in | Opens Yahoo sign-in; cancel returns | pass | |
| ESPN private league | Neutral message if the server has no ESPN credentials set up | **fixed** (wording said "yet") | |
| Non-Sleeper platform note | "Waiver and trade suggestions aren't available for X leagues" | **fixed** (wording said "yet") | |
| "Try a sample league" inside the sheet | Closes the sheet and opens the sample league | pass | |
| "Open Sleeper" in the help | Opens sleeper.com, or says it could not | **fixed** (a failure was unhandled) | |
| Help link "Something wrong? Tell us" | Opens a mail draft. If the phone has no mail app, a notice gives the address | **fixed** (was silent) | |
| Free account at the league limit | Shows "League limit reached" with an upgrade lock | pass | |

## D. Account with no league (new account)

| Path or button | Expected result | Result from code | Real phone |
|---|---|---|---|
| Leagues screen: plan tag ("Free: Upgrade") | Opens the Pro screen. If the plan check failed it says "Tap to retry" and retries | pass | |
| Leagues screen: "News" | Opens News | pass | |
| Connect / Sample / Fantasy Sim tabs | Switch the panel; each button does what it says | pass | |
| Header menu button and the bottom pill / GM orb | Opens the menu. With no league it shows a note and only league-free pages; a league-only row (should not show) now goes to Leagues instead of closing and doing nothing | **fixed** (defensive) | |
| Pop-ups over a new account | None. Notifications pre-prompt, "Did this trade happen?" and the daily games are held until the second app open and only for people with a league, one per app open, a close is remembered for the day | **fixed** (the notifications pre-prompt ignored these rules and could open over the first Today; it now follows them) | |
| Paywall (open, close, restore, legal links) | Opens as a sheet; Done / Skip / swipe close it; Restore says restored or none; legal pages open | pass | |
| Account screen rows | Each row opens a screen, sheet or setting; Help, Pricing and Support open the browser or mail, or say they could not | **fixed** (link failures were silent) | |
| Design screen | Not reachable except a 1.5 second long press on the Account heading | fixed: entry is now behind `__DEV__`, absent from release builds | |

## E. Account with one Sleeper league

| Path or button | Expected result | Result from code | Real phone |
|---|---|---|---|
| App opens straight into the league's Today | Today loads; Back from it leaves the app | pass | |
| Leagues screen (from the menu): league row | Opens that league | pass | |
| "Continue in" hero, Waivers button | Opens the league / Waivers | pass | |
| Rename league (long press row) | Sheet with Save / Cancel | pass | |
| Today, Matchup, Players, Waivers, Trades, Games, Draft Center, GM Plan, Moves, Your players | Each opens; a missing server answer shows "not available right now" or "could not load, pull down", never a blank | pass for the wording and the 404 handling. Open: every button inside each screen was checked only by a scan for empty handlers (none left), not one by one | |
| Live Draft | Notes that suggestions can lag; no "Coming soon" badge | **fixed** | |
| Fantasy Sim / Season Forecast when the server has them off | "Not available right now, the rest of the app works" | **fixed** (said "coming soon") | |
| Moves, scores, your players when the desk endpoints 404 | "X are not available right now. Pull down to check again." | **fixed** (said "coming soon") | |
| Notifications pre-prompt | Only from the second app open: "Turn on" asks iOS; "Not now" closes and waits 14 days | **fixed** | |
| Leagues screen: Friends leagues section | Hidden until the server lists a friends league | pass | |

## F. Hand-off to a deep link (simulator: 15 of 15)

"Practice", "Sample" and the friends buttons finish the cards and then open a `fantasygmlab://` link. The link is read by the
app's navigator after the stack remounts. The code waits for the navigator to be ready, but the order of those two things
could not be settled by reading. The simulator run opened the right screen 15 of 15 times (see G). **Still test on a phone:** Beginner path, tap Practice, confirm Fantasy Sim opens
and Back does not land on a blank screen.

## G. Simulator run (iPhone 17, iOS 26.0, mock server, Release JS bundle)

Method: most button presses went through a test harness that calls the button's JS handler directly, not a finger. Real
finger-style clicks (mouse clicks on the Simulator window) were used for: Get started, Continue, Sign in, Forgot password, Send
reset link, Skip, delete-account Cancel and Delete, the platform tiles and their Next, Find league and Cancel, opening the player
pop-up, the percentile explorer (open and close 5 times), the paywall Upgrade, Start trial, Restore and close, and every onboarding
Continue and Back on the Advanced path. The server was a local mock, not the real one. Google sign-in is not shown on the simulator
and Apple sign-in was not run. Every step was checked by screenshot. Screens are in the harness screenshot folder, not in the repo.

Found and fixed in this run:
- **Crash (the one that froze before):** the first touch inside any tab panel (for example a stat row on the player quick view,
  which opens the percentile explorer) aborted the app. The tab swipe gesture runs on the UI thread and called four functions in
  `lib/swipeTabs.ts` that were not marked `'worklet'`. Fixed in both twins, with a test. After the fix the explorer opened and closed
  5 of 5 times with real clicks and the app kept responding (tab switch and close worked afterwards).
- Experience level in Account said "New to dynasty" and "Veteran dynasty manager" while sign-up says Beginner and Advanced. Both now
  use Beginner, Intermediate (the middle level, set only from Account) and Advanced, app and web.
- Fleaflicker and MFL ID step: the helper text touched the Next button. It now has space below it.
- ESPN team step: the "Works for" and "Not available for" rows show only when they have items (app and web).
- "Could not reach the FantasyDesk API." now reads "Could not reach the server. Check your connection and try again." Delete account
  failures no longer show the server's raw text ("failed"); they say nothing was deleted and to try again.
- "Play with friends" on the Fantasy Sim page now shows only when the server answers the lobby options call. On a server without it
  the button is hidden (app and web).
- At the largest standard text size the Fleaflicker tile name wrapped mid-word; it now shrinks to fit on one line.
- Account row "Experience level" no longer wraps its description into a thin column.
- Why some first-screen shots lacked "I already have an account": those were the first card of First-run cards after sign-up
  (signed-in variant, which has no such link by design). The real sign-in welcome showed the link in every launch, sign-out and
  relaunch tried (8 of 8).

| Path | Simulator | Note |
|---|---|---|
| Welcome, Get started, email, password, Sign up | pass | real clicks |
| Wrong password, no network, forgot password | pass | |
| Sign in, sign out, sign up as another account | pass | |
| Delete account: Cancel, server failure, success | pass | real clicks |
| First-run cards, Beginner path, every step, Back | pass | football is the only sport shown |
| First-run cards, Advanced path, every step, Back, Skip | pass | real clicks; Skip checked on the welcome, plans and last step only |
| Plans step: Continue with Free and Restore | pass, with a note | both sit below the fold and need a scroll; Skip at the top is always visible |
| Plans: Start trial, Restore, close from Home Upgrade | pass | store is mocked: trial shows nothing on cancel (by design), Restore shows "No active purchase found" |
| Paywall from More > Plan | pass | opens, closes |
| Paywall from every other entry point | not run | Trade hub Finder, free-limit notes, sim Go Pro |
| A real purchase or a store that is unavailable | not run | needs a phone with a store |
| Practice, Sample, Fantasy Sim hand-off, cold install | pass | 5 of 5 each |
| Home, new account, no league; no automatic pop-up in 35 seconds and after relaunch | pass | |
| More menu for a new account: Search, Menu, GM Plan, Guess leaderboard, Report, Plan, Replay tour, How We Evaluate, News, Trade History | pass | each opened something or showed a message; GM Plan says to pick a league first |
| More: Help and feedback, Legal, Pricing, Support | not run | external pages or covered by a system alert in this run |
| More: Send test notification, Export | pass | system permission prompt and share sheet appear (expected) |
| Connect Sleeper, ESPN: found, none, wrong, no network, Cancel | pass | |
| Connect Fleaflicker: found, pick team, Add league | pass | lands on the league |
| Connect MFL: validation, no network | pass | MFL found not run |
| Connect Yahoo: sign-in card, Cancel | pass | "Connect Yahoo" press showed no visible change in the simulator; the real sign-in needs a phone |
| One-league account: Today, Matchup, Waivers, Trades, Players, My Team | pass | |
| Player pop-up, tabs, percentile explorer open and close 5 times | pass | after the crash fix |
| Dark mode: welcome, first-run cards, Home, Add league, ESPN step | pass | no clipped text seen |
| Largest standard text size: welcome, first-run cards, Home, Add league, MFL step | pass | after the tile fix; email in the header truncates |
| Old server: new account Home and Add league; one-league Today, Waivers, Trades, Matchup | pass | screens showed cached or default data; the 404s were not visibly different |
| Player pop-up on every tab (Outlook, Stats, Profile, Overview) | pass | |

## H. Third simulator pass (same harness, mock server, still not a real phone)

| Item | Result from simulator | Real phone |
|---|---|---|
| Tab swipe crash is real | Pass. With only the four `'worklet'` directives removed from `swipeTabs.ts` and a real click inside a tab panel, the app aborts: `facebook::jsi::JSError: Object is not a function at runWorklet_reactNativeGestureHandler_useAnimatedGestureTs3`. With them present, 5 of 5 clicks are fine. Same babel config as the app (`babel-preset-expo` plus the worklets plugin), Release JS, Hermes. Build 63 (`ebaa11e8d`) has the same gesture code, same library versions and zero directives, so it almost certainly has the same crash. That last part is inferred from code, not run. | |
| Other plain functions on the UI thread | Pass. New test `mobile/src/lib/workletGuard.test.ts` scans every gesture and animated callback in `mobile/src` and fails on any called function that is not marked. It fails on the original bug and finds no other. It checks calls by name only. | |
| Yahoo Connect | Fixed. Cause: the button had no busy state, and the system sign-in prompt took a moment to appear. Now shows a spinner while starting. Start fails: red message, button usable. Sign-in cancelled: back on Connect, button usable. Success: league list. Disconnect returns to Connect. | |
| Skip on every step, both paths | Pass. Skip on each of the 9 steps (beginner) and 6 steps (advanced) lands on Home. | |
| Back on every step that has it | Pass. Beginner steps 2 to 9 and advanced steps 2 to 6 return to the previous step. | |
| Menu: Help and feedback, Legal, Pricing, Support | Pass in code. Help opens the mail composer, Legal opens the in-app pages, Pricing and Support open the website. Plain GET: fantasydesk.app/pricing, /support, /terms, /privacy, /refund and / all return 200. | |
| Paywall: no plans from the store | Pass. Message "No subscription plans are available right now." with Try again and Restore. Store error shows "Could not load subscription options." with Try again. Never blank. Fixed: the no-plans state had no Try again. | |
| MFL league found | Pass. ID, season, Find league, team list. | |
| Restore purchases touch area | Fixed on the paywall (44 pt minimum). Plans step was already 44 pt. | |
| "No data for this stat" wording | Fixed on app and web, no "yet". | |

Paywall from Trade hub Finder, the free-limit notes and Sim Go Pro all use the same Paywall screen. Checked in code only.

## Tap-through script (two people, about 30 minutes, fresh install, no mail account set up on one phone)

Use a brand-new email for steps 1 to 20. Person A does steps 1 to 20; person B does 21 to 36 on a second phone.

1. Delete the app, install the build, open it. The age check appears first. Pass it.
2. Tap Get started. Confirm there is no Skip and no Back on this card.
3. Tap Sign in with Apple, then cancel. The button still works.
4. Tap Continue with Google, then cancel. The button still works.
5. Turn on airplane mode. Type an email and password, tap Sign up. A message appears and the spinner stops. Turn airplane mode off.
6. Tap Forgot password (switch to sign in first). Send a reset link. A neutral note appears.
7. Tap Try a sample league. Look around, tap Back.
8. Sign up with the new email. Note whether you are asked to confirm by email or go straight in.
9. On the first card, confirm only Football is shown and nothing says "soon" anywhere.
10. Tap Continue. Tap Continue with no choice made: it stays disabled. Pick Beginner.
11. Pick a team. Tap Back, then forward again. Tap Skip on a middle card and confirm you land on Leagues.
12. Open More > Replay the tour. Swipe through and tap Skip. You return to Account.
13. Sign out (tap twice to confirm). Sign in again as the same account. No first-run cards, no pop-up over Leagues.
14. On Leagues (no league), tap Add league. Tap each of the five platforms and Back each time.
15. Choose Sleeper, type a wrong name, tap Connect. A message appears. Tap Cancel.
16. Choose ESPN, type a made-up ID, continue. A message appears. Cancel.
17. Tap Don't have a Sleeper league yet, then Open Sleeper. Sleeper's site opens.
18. Tap Try a sample league inside the sheet. Tap through two tabs.
19. On the phone with no mail account, tap Something wrong? Tell us. A notice shows the support address.
20. Tap the Free: Upgrade tag. The Pro screen opens. Tap Restore purchases, then close it.
21. On the second phone, sign up fresh, choose Advanced, go to Connect, tap the Fantasy Sim tab, tap its button. Fantasy Sim opens.
22. Go back to Leagues and tap News, then the menu button. Open and close it.
23. Sign out. Sign up a second new account, pick Beginner, tap Practice on the How card. Fantasy Sim opens (see F).
24. Sign out, create a third account, tap Get started, then tap Skip on the Sports card. You land on Leagues.
25. On Leagues, connect a real Sleeper username. Pick a league and Connect. Today opens.
26. Do not touch anything for 10 seconds. No pop-up appears over Today.
27. Open the menu and visit Matchup, Players, Waivers, Trades, Games, Moves. Each opens and none shows "coming soon".
28. Open Account. Tap Help & feedback, Pricing on the web, Support page.
29. Tap Delete account, then Cancel. Confirm nothing happens.
30. Close and reopen the app twice. From the second open, a pop-up may appear once; close it with Not now and confirm it stays closed.
31. Sign out, sign in as the first account. It shows only its own data.
32. Delete the third account (Delete). You land on the welcome card.
33. Try to sign in with the deleted account. It is refused.
34. Open Account > Replay the tour and finish it with Done.
35. Open the Pro screen from Account and read the terms links. Each opens.
36. Write down anything that did nothing when tapped, with the screen name.
