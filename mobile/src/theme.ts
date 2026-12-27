import { Platform } from 'react-native';

import { darkGlass, lightGlass } from './lib/glass';

/**
 * Shared design tokens: colors, spacing, radii, shadows and motion constants. Presentation only, no product logic.
 *
 * THE look is "Apple dark" (founder decision 2026-12-27): plain black / grouped light grey pages, solid grey cards, one blue accent,
 * green for positive and money, red only for Delete and injuries, yellow for Questionable, radius 8 to 12, system font. Every value
 * here mirrors web-next/src/app/globals.css (asserted by lib/webTokenSync.test.ts) and clears 4.5:1 text contrast in both modes
 * (lib/contrast.test.ts). Auto (follow the device) is the default; Night and Day force one (context/ThemeModeContext.tsx).
 */

/**
 * Dark palette. Surface ramp, each step solid: background (#000) < surface (#1c1c1e, cards, sheets) < backgroundElevated (#2c2c2e, a
 * tile nested in a card, a chip or track fill), plus two line weights (border < borderStrong). Mapping to web-next globals.css:
 * background=--color-bg, surface=--color-surface-primary, backgroundElevated=--color-surface-raised (dark) / --color-surface-muted
 * (light), border/borderStrong=--color-border(-strong), text*=--color-text-*. `border` is a line token: for solid chip/track/disc
 * fills use `backgroundElevated`, never `border`.
 */
const darkColors = {
  background: '#000000',
  backgroundElevated: '#2c2c2e',
  segmentTrack: '#1c1c1e', // segmented control track (web --segment-track)
  segmentSelected: '#48484a', // its selected segment, a neutral grey (web --segment-selected)
  surface: '#1c1c1e',
  surfaceSolid: '#1c1c1e',
  border: '#38383a',
  borderStrong: '#545458',
  cardBorder: '#38383a',
  hairline: 'rgba(255,255,255,0.08)',
  // Solid card surface, nested tile, rim (lib/glass.ts; web --glass-*).
  ...darkGlass,
  textPrimary: '#ffffff',
  textSecondary: '#aeaeb2',
  textTertiary: '#98989f',
  textDisabled: '#5a5a5e',
  accent: '#4da3ff',
  accentSoft: '#409cff',
  accentMuted: 'rgba(77,163,255,0.10)',
  accentOnTint: '#4da3ff',
  accentStrong: '#0071e3',
  onAccent: '#ffffff',
  danger: '#ff6961',
  dangerStrong: '#d70015',
  dangerMuted: 'rgba(255,105,97,0.10)',
  success: '#30d158',
  successBright: '#30d158',
  money: '#30d158',
  successMuted: 'rgba(48,209,88,0.16)',
  warning: '#ff9f0a',
  warningMuted: 'rgba(255,159,10,0.16)',
  injury: '#ff6961',
  injuryMuted: 'rgba(255,105,97,0.10)',
  injuryGlow: 'transparent',
  injuryQuestionable: '#ffd60a',
  injuryQuestionableMuted: 'rgba(255,214,10,0.16)',
  gradeA: '#4ade80',
  gradeB: '#7fd6a0',
  gradeC: '#a9bbd0',
  gradeD: '#93a0b2',
  gradeF: '#8793a3',
  deltaUp: '#4ade80',
  deltaDown: '#f59e0b',
  deltaFlat: '#94a3b8',
  catLineup: '#5bb8f5',
  catWaivers: '#2dd4bf',
  catTrades: '#b09cff',
  catNews: '#e08cf0',
  catPlayoffs: '#aebfd6',
  catNextWeek: '#7f8cf5',
  platformSleeper: '#2b63e0',
  platformYahoo: '#6001d2',
  platformEspn: '#c2410c',
  platformFleaflicker: '#0b7285',
  platformMfl: '#2b7a3e',
  onPlatform: '#FFFFFF',
  premium: '#4da3ff',
  premiumMuted: 'rgba(77,163,255,0.10)',
  premiumFill: '#0071e3',
  onPremium: '#ffffff',
  badgeBackground: 'rgba(77,163,255,0.10)',
  badgeText: '#409cff',
  violet: '#4da3ff',
  opportunity: '#30d158',
  diagnosticText: '#00FF88',
};

/**
 * Light palette: Apple grouped light grey page (#f2f2f7), white cards, the same hues darkened to clear 4.5:1 as text on a light ground.
 */
const lightColors = {
  background: '#f2f2f7',
  backgroundElevated: '#e5e5ea',
  segmentTrack: '#e5e5ea',
  segmentSelected: '#ffffff',
  surface: '#ffffff',
  surfaceSolid: '#ffffff',
  border: '#d1d1d6',
  borderStrong: '#8e8e93',
  cardBorder: '#d1d1d6',
  hairline: 'rgba(60,60,67,0.12)',
  ...lightGlass,
  textPrimary: '#000000',
  textSecondary: '#48484a',
  textTertiary: '#5a5a5e',
  textDisabled: '#aeaeb2',
  accent: '#005fc2',
  accentSoft: '#005fc2',
  accentMuted: 'rgba(0,95,194,0.12)',
  accentOnTint: '#005fc2',
  accentStrong: '#005fc2',
  onAccent: '#ffffff',
  danger: '#d70015',
  dangerStrong: '#d70015',
  dangerMuted: 'rgba(215,0,21,0.1)',
  success: '#1b7f37',
  successBright: '#1b7f37',
  money: '#1b7f37',
  successMuted: 'rgba(27,127,55,0.12)',
  warning: '#8f4a00',
  warningMuted: 'rgba(143,74,0,0.12)',
  injury: '#d70015',
  injuryMuted: 'rgba(215,0,21,0.1)',
  injuryGlow: 'transparent',
  injuryQuestionable: '#7a5200',
  injuryQuestionableMuted: 'rgba(160,110,0,0.16)',
  gradeA: '#12742f',
  gradeB: '#2d7a52',
  gradeC: '#4b6179',
  gradeD: '#566274',
  gradeF: '#5f6877',
  deltaUp: '#12742f',
  deltaDown: '#8f4200',
  deltaFlat: '#475569',
  catLineup: '#1d5fa8',
  catWaivers: '#0f766e',
  catTrades: '#6d3fd1',
  catNews: '#9a2fb0',
  catPlayoffs: '#4a5d78',
  catNextWeek: '#4338ca',
  platformSleeper: '#2b63e0',
  platformYahoo: '#6001d2',
  platformEspn: '#c2410c',
  platformFleaflicker: '#0b7285',
  platformMfl: '#2b7a3e',
  onPlatform: '#FFFFFF',
  premium: '#005fc2',
  premiumMuted: 'rgba(0,95,194,0.12)',
  premiumFill: '#005fc2',
  onPremium: '#ffffff',
  badgeBackground: 'rgba(0,95,194,0.12)',
  badgeText: '#005fc2',
  violet: '#005fc2',
  opportunity: '#1b7f37',
  diagnosticText: '#00FF88',
};

export type ThemeColors = typeof darkColors;

/**
 * The one modal backdrop darkness, shared by every sheet and dialog (web:
 * --color-scrim). Not themed: a scrim is black in both themes.
 */
export const scrim = 'rgba(0, 0, 0, 0.6)';
export { darkColors, lightColors };

/**
 * Default/legacy export — every screen that hasn't migrated to
 * `useThemeMode()` yet (see context/ThemeModeContext.tsx) still imports
 * this directly and always renders in dark, exactly as before. Screens
 * migrated to the new theme system read `colors` from the hook instead of
 * this static export so they actually respond to the Day/Night/Auto
 * toggle — see ThemeModeContext's own docstring for the migration status
 * and why a static export couldn't just be reassigned in place (React
 * Native bakes StyleSheet.create's values in at module-load time, so
 * mutating this object's properties would not update any already-created
 * style sheet).
 */
export const colors = darkColors;

/**
 * Position identity — byte-identical to modules/design_tokens.py's
 * --color-position-* tokens (unlike the rest of `colors` above, which is a
 * deliberate brand-sheet divergence from web's palette, position colors
 * were simply never ported at all — confirmed by direct grep, every screen
 * rendered position as plain secondary-color text). Chip/accent only, per
 * design_tokens.py's own comment: never recolor the whole player card.
 */
// Matched to Sleeper's own position colors (saturated, not pastel) — QB and
// K were previously swapped hues (QB pale violet, K pale pink) against
// Sleeper's rose-red QB / violet K, and RB/WR were noticeably more washed
// out than Sleeper's bolder fills.
export const positionColors: Record<string, string> = {
  QB: '#D8F34A',
  RB: '#4ADE80',
  WR: '#38BDF8',
  TE: '#FB923C',
  K: '#A78BFA',
  DEF: '#D4D4D8',
  DST: '#D4D4D8',
  // IDP lanes + the neutral lane for flex-type slots (pill redesign, 2026-10-22).
  DL: '#F472B6',
  LB: '#2DD4BF',
  DB: '#818CF8',
  FLEX: '#D4D4D8',
};

// coridian_ (2026-09-22): "a lot of the colored aspects blend in" on light
// mode. `positionColors` above was never given a light-mode counterpart —
// those pastel dark-mode fills pop against near-black but read as barely-
// there washes against glacier-white/pale-blue surfaces. These are the same
// hues pushed several steps darker/more saturated so PositionBadge's chip
// text stays legible on light backgrounds too.
export const positionColorsLight: Record<string, string> = {
  QB: '#687A1F',
  RB: '#15803D',
  WR: '#0369A1',
  TE: '#C2410C',
  K: '#6D28D9',
  DEF: '#3F3F46',
  DST: '#3F3F46',
  DL: '#BE185D',
  LB: '#0F766E',
  DB: '#4338CA',
  FLEX: '#3F3F46',
};

export function positionColor(
  position: string | null | undefined,
  isDark = true,
  fallback: string = colors.textSecondary,
): string {
  const table = isDark ? positionColors : positionColorsLight;
  return table[positionLane(position)] ?? fallback;
}

// Lane aliases: finer positions / lineup slots share the lane of their group.
// Mirrors web-next/src/lib/playerPresentation.ts POSITION_COLOR_VAR.
const POSITION_LANE: Record<string, string> = {
  'D/ST': 'DST',
  DE: 'DL',
  DT: 'DL',
  OLB: 'LB',
  ILB: 'LB',
  CB: 'DB',
  S: 'DB',
  SUPER_FLEX: 'FLEX',
  SUPERFLEX: 'FLEX',
  REC_FLEX: 'FLEX',
  'WR/RB': 'FLEX',
  WRRB_FLEX: 'FLEX',
  'WR/TE': 'FLEX',
  'RB/WR/TE': 'FLEX',
  IDP_FLEX: 'FLEX',
  BN: 'FLEX',
  IR: 'FLEX',
  TAXI: 'FLEX',
};

function positionLane(position: string | null | undefined): string {
  const key = (position ?? '').trim().toUpperCase();
  return POSITION_LANE[key] ?? key;
}

/** Short pill text so every position/slot fits the same pill width.
 * Mirrors web-next playerPresentation.positionBadgeLabel. */
export function positionBadgeLabel(position: string): string {
  const label = position.trim().toUpperCase();
  if (label === 'SUPER_FLEX' || label === 'SUPERFLEX') return 'SF';
  if (label === 'WR/RB' || label === 'WRRB_FLEX') return 'W/R';
  if (label === 'REC_FLEX') return 'W/T';
  if (label === 'IDP_FLEX') return 'IDP';
  if (label === 'DST' || label === 'D/ST') return 'DEF';
  return label;
}

function hexChannels(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

/** a*pct + b*(1-pct), literal hex (RN has no color-mix). */
function mixHex(a: string, b: string, pct: number): string {
  const ca = hexChannels(a);
  const cb = hexChannels(b);
  return `#${[0, 1, 2]
    .map((i) =>
      Math.round(ca[i] * pct + cb[i] * (1 - pct))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/** Pill colors for PositionBadge: 14% tint fill, 45% hue border, text pulled
 * 30% toward text-primary. Same recipe as web's `.position-badge` CSS, so
 * both clients clear AA (>= 6:1 on the page surfaces) in both themes. */
export function positionBadgeColors(
  position: string | null | undefined,
  isDark: boolean,
  textPrimary: string,
  fallback: string,
): { fill: string; border: string; text: string } {
  const hue = positionColor(position, isDark, fallback);
  const rgb = hexChannels(hue);
  return {
    fill: `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.14)`,
    border: `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, 0.45)`,
    text: mixHex(hue, textPrimary, 0.7),
  };
}

/**
 * Award tier identity (gold/silver/bronze) — promoted out of AwardsStrip's
 * own module-scope constant during the color-system audit (2026-09-25).
 * That component was the one place in the app still hardcoding a
 * dark-tuned-only palette with no light-mode counterpart (every other
 * tier/position table above already learned this lesson): gold #FFD700 and
 * silver #D9DFE6 measured ~1.4:1 and ~1.3:1 against a white card — both
 * catastrophically under WCAG AA, i.e. functionally invisible chip
 * text/icons in light mode. Dark values are unchanged from AwardsStrip's
 * original constant (they were fine — legible metallic hues on near-black).
 */
export const awardTierColors: Record<string, string> = {
  gold: '#FFD700',
  silver: '#D9DFE6',
  bronze: '#CD7F32',
};

// Same darken-and-saturate treatment as positionColorsLight/TIER_COLOR_LIGHT
// (playerTier.ts) applied to the same three hues: #8A6508 (5.32:1 on white),
// #57606F (6.35:1), #8B4E1D (6.55:1) — all comfortably clear AA while still
// reading as gold/silver/bronze rather than becoming generic grays.
export const awardTierColorsLight: Record<string, string> = {
  gold: '#8A6508',
  silver: '#57606F',
  bronze: '#8B4E1D',
};

export function awardTierColor(
  tier: string | null | undefined,
  isDark = true,
  fallback: string = colors.accentSoft,
): string {
  const table = isDark ? awardTierColors : awardTierColorsLight;
  return (tier && table[tier]) || fallback;
}

export const gradients = {
  // Neutral: top stop equals --color-bg so no navy tint at the top (2026-11-04).
  hero: ['#000000', '#000000'] as const,
  // One blue, not a gradient: both stops are web-next --color-accent-strong.
  accent: ['#0071e3', '#0071e3'] as const,
};

export const lightGradients = {
  hero: ['#f2f2f7', '#f2f2f7'] as const,
  accent: ['#005fc2', '#005fc2'] as const,
  /**
   * GridBackground's full-screen wash, light mode only — deliberately NOT
   * `hero` above (coridian_, verbal, 2026-10-06: "the header becomes
   * invisible because light mode does not have that blue gradient across
   * the top").
   *
   * Root cause: in dark mode, `gradients.hero` puts the *more colorful*
   * stop (`#16202C`, a navy) at the top of the screen (offset 0, where the
   * header sits) and fades DOWN to the plain `darkColors.background`
   * (`#000000`) — so the header area is the most distinctly-colored part of
   * the wash. `lightGradients.hero` did the opposite: `#FFFFFF` (whiter,
   * i.e. LESS colorful than the base background) at the top, fading down
   * to `lightColors.background` (`#EAF3F8`) — so in light mode the header
   * was the plainest, most washed-out part of the screen, and happened to
   * exactly match `surface`'s white card color, with zero visual
   * separation. Not a text-contrast bug (BrandHeaderBar's own colors were
   * already theme-correct) — the wash itself had its color placement
   * inverted relative to dark mode's.
   *
   * This value puts a distinctly blue top stop back at the header, fading
   * to the same `lightColors.background` dark mode fades to for symmetry.
   * It can't be as saturated as dark mode's navy: `BrandHeaderBar` paints
   * its wordmark accent and star icon directly in `colors.accent`
   * (`#0077A3`) over this wash, and WCAG AA (4.5:1) for that small bold
   * text caps how dark/saturated this can go — `#D2FAFF` clears it at
   * ~4.53:1 (`lightColors.background` itself only clears it at ~4.49:1, so
   * this is already near the practical ceiling). `textPrimary` clears
   * ~15.5:1 against it, no concern there.
   */
  headerWash: ['#f2f2f7', '#f2f2f7'] as const,
};

/**
 * Shared disabled-control opacity — color-system audit (2026-09-25) found
 * four screens each hardcoding their own disabled-button opacity
 * independently (LoginScreen, PaywallScreen, TradeAnalyzerScreen, AgeGate
 * all used 0.5; TradeFinderScreen alone used 0.4, for no documented reason
 * — an unintentional drift, not a deliberate variant). One canonical value
 * so a disabled primary button reads the same way everywhere, per
 * UI_MAGNA_CARTA.md §45 ("no duplicated design systems").
 */
export const disabledOpacity = 0.5;

/**
 * hitSlop for small text links (View All, Skip) so the tap area reaches the
 * 44pt minimum around ~12-16pt text. Mirrors web's `.tap-link`.
 */
export const LINK_HIT_SLOP = { top: 14, bottom: 14, left: 12, right: 12 } as const;

/** Batch B: the one small gap between the page chrome (header, tab strip, status line) and the first module. Web twin: --page-top-gap. */
export const PAGE_TOP_GAP = 12;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
};

/** Vertical rhythm (web twin: --stack-gap / --section-gap / --heading-gap / --title-gap; lib/designTokens.ts RHYTHM): card to card, before a headed group, heading to content, page title to the line under it. */
export const rhythm = {
  stack: spacing.lg,
  section: spacing.xl,
  heading: spacing.sm,
  title: spacing.xs,
} as const;

/**
 * Named after the brand sheet's structure rather than a size scale:
 * `md`/`pill` are the two values almost everything uses (card corners and
 * fully-round chips/avatars/buttons). `sm`/`lg` cover the smaller and
 * larger ends (tiny inline tags; bottom sheets and modals).
 */
// Liquid-glass pass, 2026-10-19 (Zach + coridian_, mockup approved):
// matches web-next's new --radius-sm/md/lg/control/panel scale
// (web-next/src/app/globals.css) — both platforms moved off the flat/
// cornerless identity together, toward rounded, layered-glass surfaces.
// `tile` (card corners) maps to web's --radius-panel; `input` maps to
// --radius-control; `sm`/`md`/`lg` follow the same 10/14/20 scale directly.
/** One open height for every bottom sheet (PQV, percentile explorer, share previews, the sim's sheets): never up under the header, steady while content loads. */
export const sheetHeight = { min: '56%', max: '80%' } as const;

/** Title tracking on glass (-0.015em at the 20pt section-title size; web `--letter-spacing-tight` is -0.02em). */
export const tracking = { tight: -0.3 };

export const radii = {
  sm: 8,
  md: 10,
  lg: 12,
  sheet: 12, // top corners of a bottom sheet (web --radius-sheet)
  segment: 10, // segmented control track (web --radius-segment)
  segmentInner: 8, // its selected segment
  pill: 999, // circles only (avatars, dots); chips and buttons use sm/md
  tile: 12,
  input: 10,
};

/**
 * Type scale (2026-11-09, owner: "most things seem way too small on the
 * app"). Raised ~1-3pt app-wide: body 16, secondary 14, labels 13,
 * kickers/captions 12, badges 11. Old values: display 34, title 22,
 * heading 17, body 15, bodyMuted 13, label 12, kicker 11, caption 11,
 * badge 9. Hard-coded fontSize literals across screens were moved up the
 * same ramp and AppText caps OS Dynamic Type growth
 * at MAX_FONT_SCALE so layouts stay intact.
 */
export const typography = {
  display: { fontSize: 34, lineHeight: 40, fontWeight: '700' as const, letterSpacing: -0.5 },
  title: { fontSize: 24, lineHeight: 30, fontWeight: '700' as const },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: '600' as const },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' as const },
  bodyMuted: { fontSize: 14, lineHeight: 20, fontWeight: '400' as const },
  label: { fontSize: 13, lineHeight: 16, fontWeight: '600' as const },
  kicker: { fontSize: 12, lineHeight: 16, fontWeight: '600' as const, letterSpacing: 0.8 },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' as const },
  badge: { fontSize: 12, lineHeight: 16, fontWeight: '800' as const, letterSpacing: 0.3 },
};

/**
 * THE type ramp (2026-12-03, design plan step 4). One semantic scale shared with web
 * (web-next/src/app/globals.css `--text-*`; the two are mirrored exactly and kept in sync by
 * web-next/src/lib/typeScale.test.ts). 12 is the floor everywhere. Screens write
 * `fontSize: FS.bodySm`, never a number (src/lib/typographyMinimums.test.ts blocks new literals).
 *   caption 12/16   meta, timestamps, chip text        label 13/16  caps eyebrows (tracking 0.08em), tab/pill text
 *   bodySm 14/20    secondary body, row text           body 15/22   default body
 *   bodyLg 16/24    reading body, inputs               titleSm 17/22 card / row titles
 *   title 20/26     section titles                     headline 24/30 page titles (28/34 from 1280 on web)
 *   display 34/40   big numerals                       hero 44/48   hero numerals (the #2290 desktop step-up)
 */
export const TYPE_RAMP = {
  caption: { size: 12, lineHeight: 16 },
  label: { size: 13, lineHeight: 16, letterSpacing: 0.08 },
  bodySm: { size: 14, lineHeight: 20 },
  body: { size: 15, lineHeight: 22 },
  bodyLg: { size: 16, lineHeight: 24 },
  titleSm: { size: 17, lineHeight: 22 },
  title: { size: 20, lineHeight: 26 },
  headline: { size: 24, lineHeight: 30 },
  display: { size: 34, lineHeight: 40 },
  hero: { size: 44, lineHeight: 48 },
} as const;
/**
 * The two font weights for new code (twin of web --font-weight-semibold / --font-weight-bold and lib/designTokens.ts
 * FONT_WEIGHT; scripts/check_design_tokens.mjs fails on drift). Existing 600/700/800/900 literals are migrated per screen.
 */
export const fontWeights = {
  semibold: '600',
  bold: '700',
} as const;

export const FS = {
  caption: TYPE_RAMP.caption.size,
  label: TYPE_RAMP.label.size,
  bodySm: TYPE_RAMP.bodySm.size,
  body: TYPE_RAMP.body.size,
  bodyLg: TYPE_RAMP.bodyLg.size,
  titleSm: TYPE_RAMP.titleSm.size,
  title: TYPE_RAMP.title.size,
  headline: TYPE_RAMP.headline.size,
  display: TYPE_RAMP.display.size,
  hero: TYPE_RAMP.hero.size,
} as const;

/**
 * Minimum rendered sizes per role (2026-11-10 second pass). Enforced by
 * src/lib/typographyMinimums.test.ts, which also fails on any new fontSize
 * literal below FLOOR_FONT_SIZE outside the documented exceptions.
 */
export const TYPOGRAPHY_MINIMUMS = {
  body: 15,
  bodyMuted: 13,
  label: 13,
  kicker: 12,
  caption: 12,
  badge: 12,
} as const;
export const FLOOR_FONT_SIZE = 12;

/** Ceiling for OS Dynamic Type on text (AppText default maxFontSizeMultiplier). */
export const MAX_FONT_SCALE = 1.25;

/**
 * Apple-style dark-mode elevation: a black drop shadow alone reads as a
 * smudge on a near-black background, so every level pairs a shadow with a
 * hairline "rim" border (applied separately via `colors.border`/
 * `colors.borderStrong`) — components add the border, these just provide
 * the shadow/elevation half.
 */
export const shadows = {
  resting: Platform.select({
    ios: { shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 12, shadowOffset: { width: 0, height: 6 } },
    android: { elevation: 6 },
    default: {},
  }),
  pressed: Platform.select({
    ios: { shadowColor: '#000', shadowOpacity: 0.28, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
    android: { elevation: 2 },
    default: {},
  }),
  sheet: Platform.select({
    ios: { shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 28, shadowOffset: { width: 0, height: -8 } },
    android: { elevation: 16 },
    default: {},
  }),
  modal: Platform.select({
    ios: { shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 28, shadowOffset: { width: 0, height: 12 } },
    android: { elevation: 16 },
    default: {},
  }),
  orb: Platform.select({
    ios: { shadowColor: '#000', shadowOpacity: 0.55, shadowRadius: 18, shadowOffset: { width: 0, height: 10 } },
    android: { elevation: 14 },
    default: {},
  }),
  orbGlow: Platform.select({
    ios: { shadowColor: colors.accent, shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 0 } },
    android: {},
    default: {},
  }),
  focus: Platform.select({
    ios: { shadowColor: colors.accent, shadowOpacity: 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 0 } },
    android: { elevation: 4 },
    default: {},
  }),
};

/** Legacy alias — prefer `shadows.resting` in new code. */
export const cardShadow = shadows.resting;

/**
 * Parametrized version of `shadows.orbGlow` — same shape/intensity, but
 * tintable per call instead of hardcoding the brand cyan. For a glowing
 * card whose content already carries its own semantic color (e.g.
 * RecapScreen's hero card matching its featured story's category), the
 * drop shadow needs to match that color too, or the shadow alone reads as a
 * second, unrelated cyan accent bleeding out from behind on-brand content
 * (coridian_, 2026-10-02: "I like the color, but the two-tone does not
 * work"). `shadows.orbGlow` itself is untouched — GmOrb/OnboardingScreen's
 * brand-cyan glow keeps using it directly.
 */
export function glowShadow(color: string) {
  return Platform.select({
    ios: { shadowColor: color, shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 0 } },
    android: {},
    default: {},
  });
}

/** Named springs/easings for reanimated — see AnimatedCard/GmOrb for usage. */
export const motion = {
  pressSpring: { damping: 18, stiffness: 320, mass: 0.7 },
  sheetSpring: { damping: 28, stiffness: 260, mass: 1, overshootClamping: true },
  easeOutQuintMs: 320,
};
