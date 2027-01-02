// The one topic -> colour map for glyph icons (docs/ui-patterns.md, "Topic colours"). Byte-identical in web-next/src/lib
// and mobile/src/lib (scripts/check_lib_twins.mjs); no imports, so each platform resolves the token with its own palette.
// Same topic, same colour on every page, in the side menu and in the app. Existing tokens only. Red and gold chips,
// badges and text still mean injuries, delete and Pro only; a topic glyph may wear the menu's coral or gold as identity.

export type TopicToken = "accent" | "success" | "warning" | "danger" | "opportunity" | "diagnostic" | "information" | "premium";

/**
 * Destination topics carry the identity colour the side menu has always shown (modules/destination_accents.py, generated into
 * destinationAccents.generated.ts; topicColors.test.ts pins every destination to it), so a page's icons match its menu row.
 * Settings topics are not destinations: they are spread over the non-red, non-gold colours so a settings list is not one colour.
 */
export const TOPIC_TOKEN = {
  today: "accent",
  alerts: "warning",
  team: "success",
  matchup: "danger",
  waivers: "opportunity",
  rankings: "premium",
  players: "diagnostic",
  trades: "accent",
  tradeHistory: "diagnostic",
  plan: "success",
  draft: "danger",
  liveDraft: "danger",
  scouting: "success",
  games: "opportunity",
  commissioner: "diagnostic",
  leagues: "accent",
  portfolio: "premium",
  sim: "diagnostic",
  football: "accent",
  basketball: "warning",
  news: "information",
  social: "premium",
  account: "accent",
  pro: "premium",
  display: "accent",
  notifications: "opportunity",
  privacy: "success",
  help: "diagnostic",
  legal: "accent",
  export: "opportunity",
  session: "diagnostic",
} as const satisfies Record<string, TopicToken>;

export type Topic = keyof typeof TOPIC_TOKEN;

export const TOPICS = Object.keys(TOPIC_TOKEN) as Topic[];

export function topicToken(topic: Topic): TopicToken {
  return TOPIC_TOKEN[topic];
}

/** Catalog page key (lib/navCatalog.ts, destinationAccents) to its topic. */
export const TOPIC_FOR_PAGE: Readonly<Record<string, Topic>> = {
  dashboard: "today",
  alerts: "alerts",
  "my-team": "team",
  matchup: "matchup",
  waivers: "waivers",
  players: "players",
  "league-rankings": "rankings",
  "playoff-odds": "rankings",
  "trade-hub": "trades",
  "trade-finder": "trades",
  "trade-analyzer": "trades",
  "trade-history": "tradeHistory",
  "gm-plan": "plan",
  "draft-center": "draft",
  "live-draft": "liveDraft",
  "college-scouting": "scouting",
  games: "games",
  commissioner: "commissioner",
  "gm-game": "sim",
  "fantasy-sim": "sim",
  news: "news",
  "league-recaps": "news",
  community: "social",
  portfolio: "portfolio",
};

/** A registry glyph (lib/tabIcons.ts name) to its topic. Glyphs not listed keep their tone (state or neutral). */
export const TOPIC_FOR_ICON: Readonly<Record<string, Topic>> = {
  home: "today",
  today: "today",
  dashboard: "today",
  alerts: "alerts",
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
  history: "tradeHistory",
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
  autoDraft: "draft",
  watching: "plan",
  watchlist: "plan",
  picks: "draft",
  board: "draft",
  queue: "draft",
  scouting: "scouting",
  prospects: "scouting",
  games: "games",
  pickem: "games",
  sim: "sim",
  fantasySim: "sim",
  controller: "sim",
  football: "football",
  basketball: "basketball",
  leagues: "leagues",
  exposure: "portfolio",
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

/**
 * The one icon tile every platform draws (docs/ui-patterns.md, "Topic colours"): a rounded square of TILE_SIZE with the glyph at
 * TILE_GLYPH inside, filled with TILE_TINT percent of the topic colour and no outline, so the tint is what you see first. 36px, radius 11 (module 5).
 */
export const TILE_SIZE = 36;
export const TILE_RADIUS = 11;
/** The number on a stat tile: 22, bold, tight tracking, tabular figures (the label under it is the 13 label step). */
export const TILE_NUMBER_SIZE = 22;
/** The number's size for its length, so a long value (a 4-up strip at 320) shrinks to fit and is never cut with an ellipsis. Twin of web `compactValueFontSize`. */
export function tileNumberSize(text: string): number {
  const len = Array.from(text).length;
  if (len <= 4) return TILE_NUMBER_SIZE;
  if (len === 5) return 18;
  if (len === 6) return 15;
  if (len === 7) return 13;
  return 12;
}
export const TILE_GLYPH = 20;
export const TILE_TINT = 24;
/** The grey (muted) tone is not a topic: its tile keeps the softer tint so the grey glyph still reaches 3:1 on it. */
export const TILE_TINT_NEUTRAL = 16;

/** A percentage (0 to 100) as two hex digits of alpha, for the app's `#rrggbbaa` fills. */
export function alphaHex(percent: number): string {
  return Math.round((Math.min(100, Math.max(0, percent)) / 100) * 255).toString(16).padStart(2, "0");
}
