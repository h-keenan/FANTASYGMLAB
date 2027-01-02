/**
 * Central tab-icon registry: one semantic name per tab glyph, mapped to the
 * outline Ionicons glyph the mobile app already uses everywhere. Web renders
 * the same Ionicons SVG paths (components/TabGlyph.tsx), mobile renders the
 * Ionicons font glyph (components/TabIcon.tsx), so a tab reads as the same
 * icon on both platforms. Mirrors the navCatalog pattern: this file is a
 * byte-identical lib twin (scripts/check_lib_twins.mjs), so adding or
 * changing a tab icon is one edit that lands on both.
 *
 * Call sites pass `glyph: "<name>"` on a tab option; they never name an
 * Ionicons glyph directly.
 */
export const TAB_ICONS = {
  // Fantasy Sim primary tabs
  home: "home-outline",
  team: "people-outline",
  players: "person-outline",
  trades: "swap-horizontal-outline",
  league: "trophy-outline",
  more: "ellipsis-horizontal-circle-outline",
  // Trades section
  hub: "grid-outline",
  finder: "search-outline",
  analyzer: "analytics-outline",
  history: "time-outline",
  // Generic section tabs
  overview: "layers-outline",
  picks: "ticket-outline",
  scouting: "telescope-outline",
  core: "shield-checkmark-outline",
  watching: "eye-outline",
  watchlist: "bookmark-outline",
  // Waivers
  // Autopick / Auto draft: skip ahead and let the computer make the pick.
  autoDraft: "custom-play-forward",
  explore: "compass-outline",
  addDrop: "add-circle-outline",
  // Player profile
  stats: "stats-chart-outline",
  trends: "trending-up-outline",
  schedule: "calendar-outline",
  career: "ribbon-outline",
  model: "hardware-chip-outline",
  news: "newspaper-outline",
  // League / recaps / season in review
  standings: "podium-outline",
  scores: "custom-scoreboard",
  feed: "list-outline",
  awards: "medal-outline",
  recaps: "newspaper-outline",
  roundup: "documents-outline",
  storylines: "book-outline",
  // Draft panels
  board: "grid-outline",
  queue: "list-outline",
  roster: "clipboard-outline",
  // Trades view / week
  week: "calendar-outline",
  inbox: "mail-outline",
  build: "construct-outline",
  // Sample league / games / portfolio / matchup
  dashboard: "speedometer-outline",
  today: "sunny-outline",
  // What-If Simulator inside Games (dice); the Fantasy Sim destination uses `fantasySim`.
  sim: "dice-outline",
  // One product, one icon: Fantasy Sim is the controller wherever it is drawn (header, menu, side nav, orb, More).
  fantasySim: "custom-controller",
  controller: "custom-controller",
  football: "custom-football",
  basketball: "custom-basketball",
  pickem: "checkmark-done-outline",
  leagues: "layers-outline",
  exposure: "pie-chart-outline",
  actual: "checkbox-outline",
  prospects: "school-outline",
  mine: "person-circle-outline",
  // Module-row icons (ExpandHeader tiles)
  insights: "scale-outline",
  compare: "swap-vertical-outline",
  odds: "locate-outline",
  games: "american-football-outline",
  bench: "albums-outline",
  injury: "medkit-outline",
  taxi: "bus-outline",
  settings: "settings-outline",
  // One icon, one meaning: Moves is a checklist, NFL games a scoreboard, Your leagues a stack (`leagues`), Today the house (`home`).
  moves: "custom-checklist",
  nflGames: "custom-scoreboard",
  plan: "flag-outline",
  alerts: "notifications-outline",
  money: "cash-outline",
  info: "information-circle-outline",
} as const;

export type TabIconName = keyof typeof TAB_ICONS;

/** The Ionicons glyph name behind a registry name (single lookup for both platforms). */
export function tabIconGlyph(name: TabIconName): (typeof TAB_ICONS)[TabIconName] {
  return TAB_ICONS[name];
}

/**
 * Custom (non-Ionicons) glyphs, 512 grid, 32 stroke, round caps/joins, tinted
 * by the current color. Platform-neutral element specs: web builds SVG markup
 * from them (components/TabGlyph.tsx), mobile draws them with react-native-svg
 * (components/TabIcon.tsx). `fill: true` elements are solid, the rest outlined.
 */
export interface CustomGlyphElement {
  tag: "rect" | "path" | "circle";
  attrs: Record<string, string | number>;
  fill?: boolean;
}

export const CUSTOM_TAB_GLYPHS: Record<string, CustomGlyphElement[]> = {
  // Game controller: Fantasy Sim, the one icon for that product.
  "custom-controller": [
    { tag: "rect", attrs: { x: 48, y: 144, width: 416, height: 224, rx: 100 } },
    { tag: "path", attrs: { d: "M156 224v64M124 256h64" } },
    { tag: "circle", attrs: { cx: 332, cy: 236, r: 16 }, fill: true },
    { tag: "circle", attrs: { cx: 380, cy: 284, r: 16 }, fill: true },
  ],
  // Football with laces: the FantasyDesk product.
  "custom-football": [
    { tag: "path", attrs: { d: "M84 428C56 250 150 96 428 84c16 262-132 372-344 344z" } },
    { tag: "path", attrs: { d: "M196 316 316 196M212 252l48 48M252 212l48 48" } },
    { tag: "path", attrs: { d: "M96 330l86 86M330 96l86 86" } },
  ],
  // Basketball: a ball with seams. Drawn only once a basketball league exists.
  "custom-basketball": [
    { tag: "circle", attrs: { cx: 256, cy: 256, r: 196 } },
    { tag: "path", attrs: { d: "M60 256h392M256 60v392M118 118c76 76 76 200 0 276M394 118c-76 76-76 200 0 276" } },
  ],
  // Checklist: three ticked lines. Moves, the ranked list of what to do.
  "custom-checklist": [
    { tag: "path", attrs: { d: "M216 128h232M216 256h232M216 384h232" } },
    { tag: "path", attrs: { d: "M64 128l32 32 56-64M64 256l32 32 56-64M64 384l32 32 56-64" } },
  ],
  // Fast-forward: two triangles. Auto draft and Autopick.
  "custom-play-forward": [
    { tag: "path", attrs: { d: "M72 136l176 120L72 376z" } },
    { tag: "path", attrs: { d: "M264 136l176 120-176 120z" } },
  ],
  // Scoreboard: a framed board with two score blocks and a divider, on two posts. Replaces the football glyph that read as a soccer ball.
  "custom-scoreboard": [
    { tag: "rect", attrs: { x: 48, y: 96, width: 416, height: 240, rx: 36 } },
    { tag: "path", attrs: { d: "M256 144v144M160 336v80M352 336v80M112 416h96M304 416h96" } },
    { tag: "path", attrs: { d: "M132 192h60M132 240h60M320 192h60M320 240h60" } },
  ],
};

export function isCustomTabGlyph(glyph: string): boolean {
  return Object.prototype.hasOwnProperty.call(CUSTOM_TAB_GLYPHS, glyph);
}
