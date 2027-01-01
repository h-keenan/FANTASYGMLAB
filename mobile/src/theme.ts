import { Platform } from 'react-native';

import { darkGlass, lightGlass } from './lib/glass';

/**
 * Shared design tokens — colors, spacing, radii, shadows, and motion
 * constants. Kept deliberately small: this is a client-side presentation
 * layer only, it doesn't encode any product/valuation logic.
 *
 * Accent family (accent, rim gradients, on-accent ink) matches web-next's
 * globals.css (--color-accent / --color-accent-strong /
 * --color-brand-mark-ink) as of the 2026-10-19 liquid-glass pass, so both
 * platforms share one FantasyDesk accent.
 */

/**
 * Dark surface ramp — three steppable solid tiers (background < surface <
 * backgroundElevated) plus two line weights (border < borderStrong).
 * `background` is true OLED black per direct feedback (2026-09-22) — every
 * other tier shifted down the same ramp so the *relative* contrast steps
 * that made the original ramp legible are preserved, just anchored to #000
 * instead of #0D1117.
 *
 * Relative contrast between neighbours:
 *   surface -> backgroundElevated  ~1.26
 *   backgroundElevated -> border   ~1.19
 *   border -> borderStrong         ~1.28
 * `border` deliberately sits *above* `backgroundElevated` so a rim reads on
 * all three surfaces — in dark mode a rim catches light, it doesn't cut a
 * groove. Hue stays 213-217deg throughout, desaturating slightly as it
 * lightens so the top of the ramp doesn't skew blue.
 *
 * `border` is a *line* token: for solid chip/track/disc fills use
 * `backgroundElevated`, never `border`.
 */
/*
 * 2026-10-27 (coridian_: "sync the palette to web"): the neutral ramp, text
 * greys and borders below now mirror web-next globals.css byte for byte
 * (asserted by lib/webTokenSync.test.ts). Mapping: background=--color-bg,
 * surface=--color-surface-primary, backgroundElevated=--color-surface-raised
 * (dark) / --color-surface-muted (light, since light raised is plain white),
 * border/borderStrong=--color-border(-strong), text*=--color-text-*,
 * textDisabled=--color-muted composited over background. The 2026-09 contrast
 * audit's hand-tuned greys were replaced; the AA checks it protected are now
 * enforced against the synced values in lib/glass.test.ts. Comments below that
 * quote old hexes or ratios describe that earlier audit.
 */
const darkColors = {
  background: '#000000',
  backgroundElevated: '#3d4248',
  surface: '#1f2226',
  surfaceSolid: '#1f2226',
  border: '#2a2e35',
  borderStrong: '#64748b',
  // Concept-sheet card outline: every card there reads with a faint cyan
  // edge against the navy background, not a neutral gray hairline. Scoped
  // to AnimatedCard's default border only (never swapped in for the
  // generic `border`/`borderStrong` line tokens, which stay neutral for
  // dividers, inputs, and non-card outlines) so this doesn't cascade into
  // unrelated UI that was never meant to look "branded."
  cardBorder: 'rgba(103,232,249,0.28)',
  hairline: 'rgba(255,255,255,0.08)',
  segmentTrack: 'rgba(255,255,255,0.07)', // segmented control track (web --segment-track)
  segmentSelected: 'rgba(103,232,249,0.14)', // its selected segment (web --segment-selected)
  // Shared liquid-glass surface (lib/glass.ts): translucent card fill, nested-tile tint, rim.
  ...darkGlass,
  textPrimary: '#f7f8fa',
  textSecondary: '#e5e7eb',
  // Color-system audit (2026-09-25): raised from #6F7A87 — that value only
  // hit 3.79:1 against `backgroundElevated` (fails WCAG AA's 4.5:1 for
  // normal text; MetricCard's note text and InsightRow-style secondary
  // captions render at this size). #7F8A97 clears 4.72:1 against
  // backgroundElevated and 5.39:1 against surface while staying a visible
  // step below textSecondary (8.61:1/7.53:1) — the muted-text-unreadable
  // dark-mode failure mode the audit brief calls out by name. The old value
  // didn't disappear: it's `textDisabled` below, since a WaiverRecommendationCard
  // comment on file documented exactly this token being read as "inert/disabled"
  // when used for merely-secondary copy — the two meanings needed separate colors.
  textTertiary: '#a8adb7',
  // Genuinely inactive/disabled content (distinct from textTertiary's
  // "readable but secondary" role). WCAG's contrast minimums don't apply to
  // disabled UI text, so this intentionally sits below AA (3.79:1 on
  // backgroundElevated, 4.33:1 on surface) — legible enough to read the
  // label, dim enough to unambiguously signal "not interactive right now."
  textDisabled: '#777879',
  // Liquid-glass pass, 2026-10-19 (Zach + coridian_, mockup approved):
  // matches web-next's --color-accent exactly (web-next/src/app/globals.css)
  // — the two platforms were drifting apart (web moved to this lighter,
  // less saturated cyan; mobile stayed on the older #00D4FF brand-sheet
  // value). Soft/muted/badge variants recomputed from the new base the
  // same way the old ones related to #00D4FF, so the internal contrast
  // relationships this file's own comments document stay intact.
  accent: '#67e8f9',
  accentSoft: '#9FF3FC',
  accentMuted: 'rgba(103,232,249,0.14)',
  // On-tint text/icon variant — for cyan content painted directly over an
  // `accentMuted` fill (selected segment labels, "CURRENT" nav badge, GM
  // Stance's active pill). Dark mode's plain `accent` already clears AA by
  // a wide margin there, so this is an alias today; it exists so components
  // can consistently reach for "the color for cyan text on a cyan tint" and
  // get the light-mode-correct answer for free (see lightColors.accentOnTint,
  // which is NOT an alias).
  accentOnTint: '#67e8f9',
  // Solid-fill cyan for primary buttons: web-next's --color-accent-strong (Button primary uses it,
  // not --color-accent). Lighter `accent` stays for text/icons/rims.
  accentStrong: '#22d3ee',
  // Text/icons drawn ON a solid `accent` fill (primary buttons). The light
  // cyan accent needs dark ink, same as web's --color-brand-mark-ink on
  // its accent buttons; white text on #67e8f9 is ~1.4:1 and unreadable.
  onAccent: '#0B1220',
  // Status colors synced to web-next (--color-danger / --color-success / --color-warning and their
  // -soft fills) so red send / green get read identically on both platforms (parity pass 4).
  danger: '#ff9090',
  onDanger: '#ffffff', // label on the solid Delete button
  dangerStrong: '#c4262e', // solid fill under white text on the Delete button; web --color-danger-strong
  dangerMuted: 'rgba(239,68,68,0.15)',
  success: '#25cc61',
  // Fill-only green (dots, bars, rims, tints). Never a text colour: use successText.
  successFill: '#4ADE80',
  // Text-safe green with its own dark and light values (light = the deep success green, 5.5:1 on the page).
  successText: '#4ADE80',
  // Money text (FAAB, prices, budgets). Same green family as success but its own token so
  // money is always green without reading as a win/healthy judgment; synced to web --color-money.
  money: '#4ade80',
  successMuted: 'rgba(34,197,94,0.15)',
  warning: '#f59e0b',
  warningMuted: 'rgba(245,158,11,0.14)',
  // Injury chip (coridian_ approved red for the injury chip and its glyph ONLY, 2026-12-18; never verdicts, bars, rings or tags). Synced to web --color-injury*.
  injury: '#ff5c63',
  injuryMuted: 'rgba(255,92,99,0.16)',
  injuryGlow: 'rgba(255,92,99,0.7)',
  injuryQuestionable: '#ffd24a',
  injuryQuestionableMuted: 'rgba(255,210,74,0.16)',
  // Colour with meaning (2026-12-04), synced to web --color-grade-* / --color-delta-* / --color-cat-*: grade = green to slate (never red);
  // delta = green up / amber down / slate flat (always arrow + signed number); category = module icon tile + header dot only.
  gradeA: '#4ade80',
  gradeB: '#7fd6a0',
  gradeC: '#a9bbd0',
  gradeD: '#a5b0bf',
  gradeF: '#a6afba',
  deltaUp: '#4ade80',
  deltaDown: '#f59e0b',
  deltaFlat: '#a2afc1',
  catLineup: '#5bb8f5',
  catWaivers: '#2dd4bf',
  catTrades: '#b4a1ff',
  catNews: '#e190f0',
  catPlayoffs: '#aebfd6',
  catNextWeek: '#9fa9f8',
  // Platform monogram badges (PlatformBadge): fixed per-platform hues, identical in both themes; synced to web --color-platform-*.
  platformSleeper: '#2b63e0',
  platformYahoo: '#6001d2',
  platformEspn: '#c2410c',
  platformFleaflicker: '#0b7285',
  platformMfl: '#2b7a3e',
  onPlatform: '#FFFFFF',
  premium: '#E8B13A',
  premiumMuted: 'rgba(255,196,61,0.14)',
  // Premium gold button set (owner 2026-10-23: anything premium is ALWAYS gold with a glow).
  // onPremium on premiumFill is ~12:1.
  premiumFill: '#E0A526',
  onPremium: '#1A1300',
  badgeBackground: 'rgba(103,232,249,0.14)',
  badgeText: '#9FF3FC',
  violet: '#A0A7FF',
  // web --color-opportunity (waivers / games accent); synced by webTokenSync.test.ts.
  opportunity: '#15c3b0',
  // Color-system audit (2026-10-03): promoted out of GmOrb.tsx's
  // debugOverlayText, which hardcoded '#00FF88' with no light-mode
  // counterpart at all (the exact "rogue hardcoded color" failure mode this
  // audit exists to catch). Deliberately NOT an alias of `success`
  // (#22C55E): that token means "positive/healthy/favorable value" per the
  // semantic-consistency rule in UI_COLOR_SYSTEM_AUDIT.md §4, and this is a
  // classic-terminal-green diagnostic readout (raw window/inset pixel
  // measurements behind the opt-in EXPO_PUBLIC_SHOW_ORB_DEBUG_OVERLAY flag)
  // with no positive/negative judgment attached — reusing `success` here
  // would blur that meaning the first time someone reads green-on-black and
  // assumes "this measurement is good." 15.66:1 against solid black.
  diagnosticText: '#00FF88',
};

/**
 * Light theme: "glacier ice white" per direct feedback (2026-09-22) — a
 * cool pale-blue backdrop (not stark white) with pure-white cards standing
 * up off it, and the same brand hues darkened just enough to clear AA text
 * contrast on a light ground (the dark theme's accent/danger/success/
 * premium are tuned for a near-black backdrop and fail contrast used as
 * text here).
 */
const lightColors = {
  background: '#d9e3ea',
  backgroundElevated: '#cddae4',
  surface: '#f8fbfd',
  surfaceSolid: '#f8fbfd',
  border: '#8497a5',
  borderStrong: '#475765',
  cardBorder: 'rgba(5,110,124,0.25)',
  hairline: 'rgba(10,30,45,0.08)',
  segmentTrack: 'rgba(10,30,45,0.06)',
  segmentSelected: 'rgba(0,95,112,0.18)',
  ...lightGlass,
  textPrimary: '#101820',
  textSecondary: '#34424d',
  // Color-system audit (2026-09-25): darkened from #6B8494 — that value hit
  // only 3.13:1 against `backgroundElevated` and 3.92:1 against `surface`,
  // both under WCAG AA's 4.5:1 (this is the light-mode "secondary text is
  // too faint" failure mode named in the audit brief). #4F6878 clears
  // 4.67:1 / 5.86:1 on those two surfaces (4.91:1 further down on
  // `background`) while staying a visible step above the new `textDisabled`
  // below and a visible step below `textSecondary`. Old value preserved as
  // `textDisabled` rather than discarded — same rationale as darkColors.
  textTertiary: '#4a5762',
  // Genuinely inactive/disabled content — see darkColors.textDisabled for
  // the split rationale. Intentionally under AA (3.13-3.92:1 depending on
  // surface): WCAG's text-contrast minimums don't apply to disabled
  // controls, and this needs to read as dimmer than textTertiary.
  textDisabled: '#8a9096',
  // Liquid-glass pass, 2026-10-19: matches web-next's light-mode
  // --color-accent / --color-accent-strong exactly (same source as the
  // dark-mode accent change above) — web already had to solve the "this
  // light cyan needs to be darkened for AA contrast" problem this file's
  // own comments describe; reusing its exact values keeps both platforms'
  // light themes in sync instead of maintaining two independently-tuned
  // answers to the same contrast problem.
  accent: '#005f70',
  // Used as small link/footer text on the page and the card: #0891a3 was 2.9:1 on the page, so it is darkened to clear 4.5:1 there (contrast.test.ts).
  accentSoft: '#006d82',
  accentMuted: 'rgba(0,95,112,0.2)',
  // On-tint text/icon variant for cyan content painted over an
  // `accentMuted` fill or the pale `backgroundElevated` sheet surface —
  // web-next's --color-accent-strong, its own stronger/on-tint variant.
  accentOnTint: '#00505f',
  accentStrong: '#00505f',
  // Light theme's accent is a dark teal, so white reads cleanly on it.
  onAccent: '#FFFFFF',
  danger: '#ab0a1c',
  onDanger: '#ffffff',
  dangerStrong: '#ab0a1c',
  dangerMuted: 'rgba(225,30,50,0.2)',
  success: '#066626',
  successFill: '#22C55E',
  successText: '#066626',
  money: '#0b6a2c',
  successMuted: 'rgba(10,150,60,0.22)',
  warning: '#8f4200',
  warningMuted: 'rgba(235,110,0,0.22)',
  // Injury chip (coridian_ approved red for the injury chip and its glyph ONLY, 2026-12-18; never verdicts, bars, rings or tags). Synced to web --color-injury*.
  injury: '#b3122a',
  injuryMuted: 'rgba(179,18,42,0.14)',
  injuryGlow: 'rgba(179,18,42,0.55)',
  injuryQuestionable: '#7a5200',
  injuryQuestionableMuted: 'rgba(160,110,0,0.2)',
  // Colour with meaning (2026-12-04), synced to web --color-grade-* / --color-delta-* / --color-cat-*: grade = green to slate (never red);
  // delta = green up / amber down / slate flat (always arrow + signed number); category = module icon tile + header dot only.
  gradeA: '#116a33',
  gradeB: '#266846',
  gradeC: '#455a72',
  gradeD: '#505b6c',
  gradeF: '#555d6b',
  deltaUp: '#116a33',
  deltaDown: '#8f4200',
  deltaFlat: '#475569',
  catLineup: '#1c5da5',
  catWaivers: '#0d6861',
  catTrades: '#6a3cd0',
  catNews: '#922da7',
  catPlayoffs: '#4a5d78',
  catNextWeek: '#4338ca',
  // Platform monogram badges (PlatformBadge): fixed per-platform hues, identical in both themes; synced to web --color-platform-*.
  platformSleeper: '#2b63e0',
  platformYahoo: '#6001d2',
  platformEspn: '#c2410c',
  platformFleaflicker: '#0b7285',
  platformMfl: '#2b7a3e',
  onPlatform: '#FFFFFF',
  // Color-system audit (2026-09-25): darkened from #B8860B, which measured
  // only 3.25:1 on a plain white surface (fails AA's 4.5:1) and a
  // near-invisible 2.86:1 when used as chip text directly on its own
  // `premiumMuted` fill (PlayerIdentityRow's "watch" injury pill) — the
  // brief's explicit "amber has sufficient contrast" light-mode check.
  // #8A6508 clears 5.32:1 on white and 4.68:1 on the premiumMuted-tinted
  // composite, matching the ~AA-plus target `danger`/`success` already hit
  // as plain text (4.81:1 / 4.42:1) without drifting the hue toward brown.
  premium: '#7a5200',
  premiumMuted: 'rgba(240,170,0,0.28)',
  // onPremium on premiumFill is ~9.8:1 (AA). The glow is a deeper amber so it reads on white.
  premiumFill: '#F2A900',
  onPremium: '#140E00',
  badgeBackground: 'rgba(0,95,112,0.18)',
  badgeText: '#005f70',
  violet: '#4535c4',
  opportunity: '#00645a',
  // Color-system audit (2026-10-03): see darkColors.diagnosticText for why
  // this is its own token rather than `success`. Unlike every other pair in
  // this file, dark and light share one literal value on purpose: this text
  // only ever renders inside GmOrb's debug overlay, which paints its own
  // fixed `rgba(0,0,0,0.75)` scrim regardless of theme mode (see
  // debugOverlay in GmOrb.tsx) — there is no light backdrop for this token
  // to adapt to, so independently retuning the light value would just be
  // picking a different number with no contrast basis. Still routed through
  // `colors.diagnosticText` (not re-hardcoded) so it's keyed per theme like
  // everything else and automatically correct if that scrim ever becomes
  // theme-aware.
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
  TE: '#FB9541',
  K: '#B7A0FB',
  DEF: '#D4D4D8',
  DST: '#D4D4D8',
  // IDP lanes + the neutral lane for flex-type slots (pill redesign, 2026-10-22).
  DL: '#F68CC3',
  LB: '#2DD4BF',
  DB: '#A0A8FA',
  FLEX: '#D4D4D8',
};

// coridian_ (2026-09-22): "a lot of the colored aspects blend in" on light
// mode. `positionColors` above was never given a light-mode counterpart —
// those pastel dark-mode fills pop against near-black but read as barely-
// there washes against glacier-white/pale-blue surfaces. These are the same
// hues pushed several steps darker/more saturated so PositionBadge's chip
// text stays legible on light backgrounds too.
export const positionColorsLight: Record<string, string> = {
  QB: '#546219',
  RB: '#116A33',
  WR: '#036195',
  TE: '#A5370A',
  K: '#6D28D9',
  DEF: '#3F3F46',
  DST: '#3F3F46',
  DL: '#B21757',
  LB: '#0D6861',
  DB: '#4338CA',
  FLEX: '#3F3F46',
};

/** Light-mode FILL colours for bars and dots (not text): cleaner than the text-safe table above, still 3:1 against the track. App only. */
export const positionBarColorsLight: Record<string, string> = {
  QB: '#6E9A00',
  RB: '#16A34A',
  WR: '#0284C7',
  TE: '#EA580C',
  K: '#7C3AED',
  DEF: '#52525B',
  DST: '#52525B',
  DL: '#DB2777',
  LB: '#0D9488',
  DB: '#4F46E5',
  FLEX: '#52525B',
};

/** The colour for a position's bar fill: the dark text colour as is, a cleaner fill in light mode. */
export function positionBarColor(position: string | null | undefined, isDark = true, fallback: string = colors.textSecondary): string {
  if (isDark) return positionColor(position, true, fallback);
  return positionBarColorsLight[positionLane(position)] ?? fallback;
}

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
  // web-next --color-accent -> --color-accent-strong
  accent: ['#67e8f9', '#22d3ee'] as const,
};

export const lightGradients = {
  hero: ['#FFFFFF', '#EAF3F8'] as const,
  accent: ['#67e8f9', '#22d3ee'] as const,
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
  headerWash: ['#d9e3ea', '#d9e3ea'] as const,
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

/** One title block: the page title (and its control) sits this far below the header and this far above the first card. Web: the page title margin. */
export const TITLE_BLOCK_GAP = 16;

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

/**
 * THE layout numbers every screen shares (the one-look system, docs/ui-patterns.md "One look"). All on the 4-pt grid and all
 * measured from the website at phone width: 16 side margin, 16 between cards, 24 before a headed section, 16 inside a card,
 * 8 between a heading and its content. A screen uses these names and never a number of its own; src/lib/oneLookGuard.test.ts counts
 * the raw sizes, radii and paddings left in screens and fails if that count goes up.
 */
export const layout = {
  /** Left and right margin of every screen (web `--page-gutter`). */
  screenMargin: spacing.lg,
  /** Between two cards or modules (web `--stack-gap`). */
  stackGap: rhythm.stack,
  /** Before a headed group (web `--section-gap`). */
  sectionGap: rhythm.section,
  /** Inside every card, on every side (web `--card-padding`). */
  cardPadding: spacing.lg,
  /** Between the items inside one card (a header and its body, a row of tiles). */
  innerGap: spacing.md,
  /** A list row: photo, words and value sit in one row at least this tall (two text lines plus 8 above and below, and a 44 touch target). */
  rowMinHeight: 56,
  /** Photo column of a list row. */
  rowPhoto: 40,
  /** A stat tile: same minimum height in a row so label, value and note share baselines. */
  tileMinHeight: 84,
  /** The main button's height (web `--button-height`) and the compact size inside rows and cards (web `--button-height-compact`). */
  buttonHeight: 52,
  buttonHeightCompact: 44,
  /** The round icon button: close X, Back, story arrows, Settings (web `--round-button`). Also an action pill's height. */
  roundButton: 44,
  /** The smallest touch target. */
  touchMin: 44,
} as const;

export const radii = {
  sm: 10,
  md: 14,
  lg: 20,
  sheet: 28, // top corners of a bottom sheet (web --radius-sheet)
  segment: 999, // segmented control track (web --radius-segment)
  segmentInner: 999, // its selected segment
  pill: 999,
  tile: 20,
  input: 14,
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
