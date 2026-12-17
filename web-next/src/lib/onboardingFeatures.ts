/** Feature names + one-line benefits for the replay tour (Account > Replay the tour); the example cards come from FEATURE_SAMPLES in lib/onboardingFlow.ts. Keep in lockstep with mobile OnboardingScreen.tsx. */
export const ONBOARDING_FEATURES = [
  { key: "gameplan", title: "Today", benefit: "One clear top priority every time you open the app." },
  { key: "tradehub", title: "Trade Hub", benefit: "Trade ideas your league partners would actually accept." },
  { key: "matchup", title: "Matchup", benefit: "Win odds for your week, before kickoff." },
  { key: "planner", title: "Lineup Planner", benefit: "See what a swap does to your win odds." },
  { key: "pqv", title: "Player Quick View", benefit: "Value, usage, and fit for any player in one tap." },
  { key: "playoff", title: "Playoff Odds", benefit: "Simulated playoff odds for every team in your league." },
  { key: "tendencies", title: "Manager Tendencies", benefit: "Know how each manager trades before you pitch." },
  { key: "waivers", title: "Waivers", benefit: "Priority Adds ranked for your roster. Pro adds FAAB bid ranges." },
] as const;
