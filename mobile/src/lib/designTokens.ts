// Twin file: web-next/src/lib/designTokens.ts and mobile/src/lib/designTokens.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// THE design-token source of truth for spacing, corner radius and type size, shared by web and app. Motion durations and
// easings live in the sibling twin lib/motion.ts (MOTION_MS, EASE) and are not repeated here.
// Web mirrors these as CSS variables in app/globals.css (--space-*, --radius-*, --text-*); the app mirrors them in
// mobile/src/theme.ts (spacing, radii, TYPE_RAMP). scripts/check_design_tokens.mjs fails when any of the three drift, and
// WARNS (never fails) on literal values that are off this scale. These values are the ones already in use, nothing new.

/** The layout grid: every spacing step is a multiple of this (4-pt grid). */
export const GRID = 4;

/** Spacing scale in px. `2xs` (2px) is a hairline gap on web only and is the one deliberate off-grid step. */
export const SPACE = { "2xs": 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, "2xl": 32, "3xl": 48, "4xl": 64 } as const;

/**
 * Vertical rhythm in px, every value a SPACE step (docs/ui-patterns.md "Vertical rhythm"): `stack` between sibling cards or
 * modules, `section` before a headed group ("Also today"), `heading` from a section heading to its content, `title` from a
 * page title to the status or freshness line under it. Web: --stack-gap, --section-gap, --heading-gap, --title-gap. App:
 * `rhythm` in theme.ts. A screen uses these and never invents its own gap between cards.
 */
export const RHYTHM = { stack: 16, section: 24, heading: 8, title: 4 } as const;

/** Corner radii in px, 8 to 12 ("Apple dark"): chips and thumbs (sm), buttons, inputs and tiles (md), cards and sheets (lg); `pill` is a full circle for avatars and dots only. */
export const RADIUS = { sm: 8, md: 10, lg: 12, pill: 999 } as const;

/** Type sizes in px (the ramp is binding; line heights live with each platform's ramp). */
export const TYPE_SIZE = { caption: 12, label: 13, bodySm: 14, body: 15, bodyLg: 16, titleSm: 17, title: 20, headline: 24, display: 34, hero: 44 } as const;

/**
 * Font weights: exactly two. 600 (semibold) for labels, controls and row text; 700 (bold) for titles, values and the
 * selected state. New code uses `var(--font-weight-semibold|bold)` on web and `fontWeights.semibold|bold` (theme.ts) in the
 * app instead of a 600/700/800/900 literal. Existing call sites are migrated screen by screen, not in bulk.
 */
export const FONT_WEIGHT = { semibold: 600, bold: 700 } as const;

/**
 * The smallest text size on either platform (px). It equals the `caption` step; nothing new is allowed below it
 * (scripts/check_type_scale.mjs on web, src/lib/typographyMinimums.test.ts in the app). 9-11px literals that remain are debt.
 */
export const TYPE_FLOOR = 12;

export type FontWeightToken = keyof typeof FONT_WEIGHT;
export type SpaceToken = keyof typeof SPACE;
export type RadiusToken = keyof typeof RADIUS;
export type TypeToken = keyof typeof TYPE_SIZE;
