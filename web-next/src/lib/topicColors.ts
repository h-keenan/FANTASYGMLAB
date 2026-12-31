// The one topic -> colour map for glyph icons (docs/ui-patterns.md, "Topic colours"). Byte-identical in web-next/src/lib
// and mobile/src/lib (scripts/check_lib_twins.mjs); no imports, so each platform resolves the token with its own palette.
// Same topic, same colour on every page, in the side menu and in the app. Existing tokens only. Red is never a topic
// (injuries and destructive actions only), Questionable yellow is a state, and gold (`premium`) is Pro alone.

export type TopicToken = "accent" | "success" | "opportunity" | "diagnostic" | "premium";

export const TOPIC_TOKEN = {
  today: "accent",
  team: "success",
  matchup: "diagnostic",
  waivers: "opportunity",
  rankings: "diagnostic",
  players: "accent",
  trades: "opportunity",
  plan: "success",
  draft: "diagnostic",
  games: "opportunity",
  commissioner: "diagnostic",
  leagues: "accent",
  sim: "opportunity",
  news: "accent",
  social: "success",
  account: "accent",
  pro: "premium",
  display: "accent",
  notifications: "opportunity",
  privacy: "success",
  help: "diagnostic",
  legal: "diagnostic",
  export: "opportunity",
  session: "accent",
} as const satisfies Record<string, TopicToken>;

export type Topic = keyof typeof TOPIC_TOKEN;

export const TOPICS = Object.keys(TOPIC_TOKEN) as Topic[];

export function topicToken(topic: Topic): TopicToken {
  return TOPIC_TOKEN[topic];
}

/** Catalog page key (lib/navCatalog.ts, destinationAccents) to its topic. */
export const TOPIC_FOR_PAGE: Readonly<Record<string, Topic>> = {
  dashboard: "today",
  alerts: "today",
  "my-team": "team",
  matchup: "matchup",
  waivers: "waivers",
  players: "players",
  "league-rankings": "rankings",
  "playoff-odds": "rankings",
  "trade-hub": "trades",
  "trade-finder": "trades",
  "trade-analyzer": "trades",
  "trade-history": "trades",
  "gm-plan": "plan",
  "draft-center": "draft",
  "live-draft": "draft",
  "college-scouting": "draft",
  games: "games",
  commissioner: "commissioner",
  "gm-game": "sim",
  "fantasy-sim": "sim",
  news: "news",
  "league-recaps": "news",
  community: "social",
  portfolio: "leagues",
};

/** A registry glyph (lib/tabIcons.ts name) to its topic. Glyphs not listed keep their tone (state or neutral). */
export const TOPIC_FOR_ICON: Readonly<Record<string, Topic>> = {
  home: "today",
  today: "today",
  dashboard: "today",
  alerts: "today",
  team: "team",
  roster: "team",
  core: "team",
  bench: "team",
  players: "players",
  stats: "players",
  trends: "players",
  insights: "players",
  compare: "players",
  career: "players",
  trades: "trades",
  hub: "trades",
  finder: "trades",
  analyzer: "trades",
  history: "trades",
  suggested: "trades",
  league: "rankings",
  standings: "rankings",
  awards: "rankings",
  odds: "rankings",
  model: "rankings",
  schedule: "matchup",
  week: "matchup",
  scores: "matchup",
  addDrop: "waivers",
  moves: "waivers",
  plan: "plan",
  recommended: "plan",
  watching: "plan",
  watchlist: "plan",
  picks: "draft",
  board: "draft",
  queue: "draft",
  scouting: "draft",
  prospects: "draft",
  games: "games",
  pickem: "games",
  sim: "sim",
  fantasySim: "sim",
  leagues: "leagues",
  exposure: "leagues",
  overview: "leagues",
  news: "news",
  recaps: "news",
  roundup: "news",
  feed: "news",
  storylines: "news",
  settings: "account",
  mine: "account",
};

export function topicForIcon(name: string | undefined): Topic | undefined {
  return name ? TOPIC_FOR_ICON[name] : undefined;
}
