/**
 * Plain, neutral definitions of the core fantasy football terms a newcomer meets on Today, Matchup, Waivers and
 * My Team. One sentence or two, factual, no advice. Import-free, byte-identical twin of
 * mobile/src/lib/fantasyTerms.ts (scripts/check_lib_twins.mjs).
 *
 * These are merged into the shared GLOSSARY (lib/glossary.ts) so they reach people through the one "?" (InfoMark
 * with `beginnerOnly`), never through a second help system. League settings differ, so every definition that
 * depends on them says so instead of stating one league's rule as fact.
 */
export const FANTASY_TERMS = {
  rosterSpots: {
    label: "Roster spots",
    definition:
      "Roster spots are the places on your team: starting positions such as QB, RB and WR, plus bench and injured reserve spots. Your league's settings decide how many of each you have.",
  },
  starter: {
    label: "Starter",
    definition: "A starter is a player in your starting lineup. Only starters score points for you that week.",
  },
  bench: {
    label: "Bench",
    definition:
      "The bench holds players who are on your roster but not in your starting lineup. They score nothing for you that week, and you can move them into the lineup.",
  },
  flex: {
    label: "Flex",
    definition:
      "A flex spot can be filled by a player from more than one position, most often a running back, wide receiver or tight end. Your league's settings say which positions are allowed.",
  },
  waivers: {
    label: "Waivers",
    definition:
      "Waivers are how teams add players who are not on any roster. In many leagues claims are processed on a set schedule instead of instantly, and your league's settings decide the order.",
  },
  byeWeek: {
    label: "Bye week",
    definition: "A bye week is the one week of the NFL season when a team does not play. Players on a bye score zero points that week.",
  },
  pointsPerReception: {
    label: "Points per reception (PPR)",
    definition:
      "In points per reception scoring, a player earns a point for every catch, on top of points for yards and touchdowns. Your league's settings decide whether it is used and how many points a catch is worth.",
  },
  playoffs: {
    label: "Playoffs",
    definition:
      "The playoffs are the last weeks of the fantasy season, when the top teams in your league play for the title. Your league's settings decide how many teams make it and when they start.",
  },
  trade: {
    label: "Trade",
    definition:
      "A trade is an exchange of players or draft picks between two teams in your league. Both managers have to agree, and some leagues set a deadline.",
  },
  draftPick: {
    label: "Draft pick",
    definition: "A draft pick is the right to choose a player in a draft. In some leagues, picks can be traded like players.",
  },
  injuryDesignations: {
    label: "Injury designations",
    definition:
      "Questionable means a player might play, Doubtful means he probably will not, and Out means he will not play. IR means injured reserve: a longer absence, and some leagues give injured reserve its own roster spot.",
  },
} as const;

export type FantasyTermKey = keyof typeof FANTASY_TERMS;
