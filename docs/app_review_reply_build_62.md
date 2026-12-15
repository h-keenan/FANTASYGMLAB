# Reply to App Review, iOS build 1.0 (62)

Reviewer note (paste into App Store Connect):

Hello App Review team,

Guideline 5.1.2(i), tracking: FantasyDesk does not track users. It does not use the App Tracking Transparency framework, advertising SDKs, or data brokers, and it does not combine user or device data with third-party data for advertising or share it with data brokers. The only third-party SDKs are Sentry (crash reporting) and RevenueCat (purchases). Our own usage analytics go only to our own server and are tied to the account for app functionality and analytics. Marking Name and Email as "used to track you" was a mistake in our App Privacy answers. We are correcting the label now (Name and Email will be "Linked to You" for App Functionality and Analytics, not "Used to Track You").

Guideline 2.1(a), onboarding Done and Skip: we reproduced and fixed this. The Skip, Decide later, Done, and Connect my league buttons used to only record that onboarding was finished and relied on the app to switch screens on its own, so on some launches nothing visibly moved. Every exit now explicitly navigates to the Home screen, where an account with no league sees the connect-a-league prompt. This works with no Sleeper account and no league. We also reworked Sign in with Apple and Google sign-in so cancelling or an error shows a clear message and the button can be tapped again. A new build will follow.

Thank you.

## Correct the privacy label (App Store Connect)
1. appstoreconnect.apple.com > Apps > FantasyDesk.
2. Left sidebar: Trust and Safety > App Privacy.
3. Click "Edit" next to Data Types (or "Get Started" / "Edit" under the data list).
4. Open Contact Info, select Name and Email Address, click Edit/Next.
5. For each: uncheck "Track you" (Used to Track You), keep Linked to You, purposes App Functionality and Analytics. Save.
6. Review the summary, confirm no data type shows "Used to Track You", then click Publish.
7. Reply to the rejection in Resolution Center with the note above, then submit the new build for review.
