/**
 * How leaving the first-run intro (Skip, Decide later, Done, Connect my
 * league, or the Paywall's own Skip/Done) must move the person.
 *
 * App Review 2.1(a), build 62: "Done" and "Skip" appeared to do nothing. The
 * old handlers only flipped the onboarding flag and relied on RootNavigator
 * remounting its stack, plus a goBack() that is a no-op on a root screen. Any
 * time the flag was already true (a second tap, a replay-style entry, the
 * Paywall opened after the flag flipped) nothing moved. The rule now: leaving
 * always names a destination.
 *
 * - replay (More > Replay the tour): return to where it was opened if possible,
 *   otherwise land on Home.
 * - first run: always reset the stack to Home (the connect-a-league screen for
 *   an account with no league). Never "do nothing".
 */
export type OnboardingExitAction = 'go_back' | 'reset_home';

export function onboardingExitAction(input: { isReplay: boolean; canGoBack: boolean }): OnboardingExitAction {
  if (input.isReplay && input.canGoBack) return 'go_back';
  return 'reset_home';
}

interface ExitNavigation<State> {
  canGoBack: () => boolean;
  goBack: () => void;
  reset: (state: State) => void;
}

/** Performs the exit. Call `complete` first so the gate flips; the reset still lands on Leagues (which opens the default league) if it was already flipped. */
export function leaveOnboarding<State>(
  navigation: ExitNavigation<State>,
  opts: { isReplay: boolean; complete?: () => void },
): OnboardingExitAction {
  const action = onboardingExitAction({ isReplay: opts.isReplay, canGoBack: navigation.canGoBack() });
  opts.complete?.();
  if (action === 'go_back') navigation.goBack();
  else navigation.reset({ index: 0, routes: [{ name: 'Home' }] } as State);
  return action;
}
