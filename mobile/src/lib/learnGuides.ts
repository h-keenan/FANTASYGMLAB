/** The guides Learn links to: each is a route that exists in the app's navigator (a test checks the names against RootNavigator). */
export const LEARN_GUIDES: ReadonlyArray<{ route: 'FirstLeagueGuide' | 'HowWeEvaluate'; title: string; subtitle: string }> = [
  { route: 'FirstLeagueGuide', title: 'Start your first league', subtitle: 'A step-by-step guide' },
  { route: 'HowWeEvaluate', title: 'How we evaluate players', subtitle: 'Where our numbers come from' },
];
