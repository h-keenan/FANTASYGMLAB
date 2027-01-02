/**
 * Fantasy Sim load-failure copy, one definition for web and app (byte-identical lib twin) so the two clients cannot drift
 * again. Wording: "<The thing> didn't load", with the shared hint below as the body. No terminal period on titles.
 */

export const SIM_LOAD_ERROR = {
  home: "Your home screen didn't load",
  players: "Players didn't load",
  outlook: "The outlook didn't load",
  draft: "The draft didn't load",
  league: "The league didn't load",
  rosters: "The rosters didn't load",
  offseason: "The offseason didn't load",
  block: "Your block didn't load",
  inbox: "Your inbox didn't load",
  teams: "The teams didn't load",
  team: "This team didn't load",
  teamHistory: "This team's history didn't load",
  lineup: "Your lineup didn't load",
  finalResult: "Your final result didn't load",
  playerHistory: "This player's history didn't load",
  pastSeasons: "Past seasons didn't load",
  roster: "Rosters didn't load",
  simSeasons: "This player's sim seasons didn't load",
  options: "The options didn't load",
} as const;

export const SIM_LOAD_ERROR_HINT = "Check your connection and try again.";
