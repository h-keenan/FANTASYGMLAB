import { LOOK } from './look.ts';

/**
 * Liquid-glass surface tokens (coridian_, 2026-10-24: "lots of transparent
 * liquid-glass modules"). ONE definition of the translucent card surface the
 * whole app shares, mirroring web-next's `.glass-surface` (globals.css):
 * a translucent fill so the root AppBackground shows through, plus a faint
 * light rim. Pure data (no react-native import) so it is unit-testable.
 *
 * - `glass`: top-level module/card fill.
 * - `glassInset`: a tile nested inside a glass card (needs to read against
 *   the glass behind it, so it is a light/dark tint, not another glass).
 * - `glassBorder`: the rim for glass cards.
 *
 * No live blur per card on purpose: lists of cards with a BlurView each are
 * expensive (and Android blur is inconsistent); the ambient background is
 * what makes the translucency read. Use GlassPanel for one-off hero blur.
 */
export interface GlassTokens {
  glass: string;
  glassInset: string;
  glassBorder: string;
  /** Thin rules, row separators and bar tracks. Equals the dark rim; light uses ink because its rim is a white highlight. Web `--glass-divider`. */
  glassDivider: string;
  /** Text input / small control fill + rim (web `.glass-input`). */
  glassInput: string;
  glassInputBorder: string;
  /** Top-edge catch-light (web `--glass-bg` first layer / inset 0 1px). Drawn as a gradient overlay by GlassCard. */
  glassHighlight: string;
  /** Rim of the ONE primary module per screen (web `--glass-glow-border`). */
  glassGlowBorder: string;
  /** Soft accent shadow of that primary module (web `--glass-glow-shadow`). */
  glassGlowShadow: string;
  /** The ONE solid-enough backing for every overlay (sheet, modal, floating prompt, popover). Web `--sheet-backing`. */
  sheetBacking: string;
  /** Liquid Glass phase 1 (static). Top-edge 1px highlight on bars, cards and sheets. Web `--glass-specular`. */
  glassSpecular: string;
  /** Bottom inner 1px shade that gives a glass card its thickness. Web `--glass-shade`. */
  glassShade: string;
  /** Top-down sheen start color (fades to transparent). Web `--glass-sheen`. */
  glassSheen: string;
  /** Ink on the primary button: dark in dark AND light (web `--btn-primary-ink`). */
  btnPrimaryInk: string;
  /** The main button's gradient: top and bottom colour, the light top edge and the quiet glow (web `--btn-main-from`, `-to`, `-edge`, `-glow`). */
  btnMainFrom: string;
  btnMainTo: string;
  btnMainEdge: string;
  btnMainGlow: string;
}

const darkFrosted: GlassTokens = {
  // 2026-12-03 glass tune (approved mockups). Native has no per-card blur, so the fill stays a little denser than
  // web's (0.56 vs web 0.50-0.62 over a blurred backdrop); AA is asserted over the brightest aurora in glass.test.ts.
  glass: 'rgba(34,39,48,0.56)', // was rgba(28,32,40,0.58)
  glassInset: 'rgba(255,255,255,0.07)', // was 0.06
  glassBorder: 'rgba(255,255,255,0.16)', // was 0.14
  glassDivider: 'rgba(255,255,255,0.16)',
  glassInput: 'rgba(255,255,255,0.07)', // was 0.05
  glassInputBorder: 'rgba(255,255,255,0.16)', // was 0.14
  glassHighlight: 'rgba(255,255,255,0.08)',
  glassGlowBorder: 'rgba(103,232,249,0.45)',
  glassGlowShadow: '#22d3ee',
  sheetBacking: '#23262b',
  glassSpecular: 'rgba(255,255,255,0.28)',
  glassShade: 'rgba(0,0,0,0.35)',
  glassSheen: 'rgba(255,255,255,0.14)',
  btnPrimaryInk: '#0b1220',
  btnMainFrom: '#5fe3f6',
  btnMainTo: '#22c3dd',
  btnMainEdge: 'rgba(255,255,255,0.35)',
  btnMainGlow: 'rgba(34,211,238,0.18)',
};

const lightFrosted: GlassTokens = {
  // 2026-12-25 light = same Liquid Glass look as dark (coridian_): tinted white glass over the visible aurora. Native has no
  // per-card blur, so the fill is denser (0.80) than web's 0.74-0.78; AA over the brightest light aurora is asserted in glass.test.ts.
  glass: 'rgba(255,255,255,0.80)',
  glassInset: 'rgba(10,30,45,0.05)',
  glassBorder: 'rgba(255,255,255,0.45)',
  glassDivider: 'rgba(10,30,45,0.3)',
  glassInput: 'rgba(255,255,255,0.7)',
  glassInputBorder: 'rgba(10,30,45,0.38)',
  glassHighlight: 'rgba(255,255,255,0.55)',
  glassGlowBorder: 'rgba(0,118,140,0.55)',
  glassGlowShadow: '#00768c',
  sheetBacking: '#f8fbfd',
  glassSpecular: 'rgba(255,255,255,0.9)',
  glassShade: 'rgba(10,30,45,0.12)',
  glassSheen: 'rgba(255,255,255,0.6)',
  btnPrimaryInk: '#ffffff',
  btnMainFrom: '#0a6b7c',
  btnMainTo: '#004f5e',
  btnMainEdge: 'rgba(255,255,255,0.35)',
  btnMainGlow: 'rgba(0,79,94,0.22)',
};


// Flat grey surfaces, used while lib/look.ts says `surface: "solid"`.
const CLEAR = 'rgba(0,0,0,0)';
const darkSolid: GlassTokens = {
  glass: '#1c1c1e', // web --glass-bg (--color-surface-primary)
  glassInset: '#2c2c2e', // web --glass-nested-bg (--color-surface-raised)
  glassBorder: '#38383a',
  glassDivider: '#38383a',
  glassInput: '#2c2c2e',
  glassInputBorder: '#545458',
  glassHighlight: CLEAR,
  glassGlowBorder: '#38383a',
  glassGlowShadow: 'transparent',
  sheetBacking: '#1c1c1e',
  glassSpecular: CLEAR,
  glassShade: CLEAR,
  glassSheen: CLEAR,
  btnPrimaryInk: '#ffffff',
  btnMainFrom: '#5fe3f6',
  btnMainTo: '#22c3dd',
  btnMainEdge: 'rgba(255,255,255,0.35)',
  btnMainGlow: 'rgba(34,211,238,0.18)',
};

const lightSolid: GlassTokens = {
  glass: '#ffffff',
  glassInset: '#f2f2f7',
  glassBorder: '#d1d1d6',
  glassDivider: '#d1d1d6',
  glassInput: '#f2f2f7',
  glassInputBorder: '#8e8e93',
  glassHighlight: CLEAR,
  glassGlowBorder: '#d1d1d6',
  glassGlowShadow: 'transparent',
  sheetBacking: '#ffffff',
  glassSpecular: CLEAR,
  glassShade: CLEAR,
  glassSheen: CLEAR,
  btnPrimaryInk: '#ffffff',
  btnMainFrom: '#0a6b7c',
  btnMainTo: '#004f5e',
  btnMainEdge: 'rgba(255,255,255,0.35)',
  btnMainGlow: 'rgba(0,79,94,0.22)',
};


// The ONE place a translucent surface value is chosen (scripts/check_look.mjs).
export const darkGlass: GlassTokens = LOOK.surface === 'frosted' ? darkFrosted : darkSolid;
export const lightGlass: GlassTokens = LOOK.surface === 'frosted' ? lightFrosted : lightSolid;

export function parseRgba(value: string): { r: number; g: number; b: number; a: number } {
  const m = value.match(/rgba?\(([^)]+)\)/);
  if (!m) throw new Error(`not an rgba color: ${value}`);
  const [r, g, b, a = 1] = m[1].split(',').map((p) => Number(p.trim()));
  return { r, g, b, a };
}

/** Composite a translucent rgba color over an opaque hex backdrop. */
export function compositeOver(fg: string, bgHex: string): [number, number, number] {
  const { r, g, b, a } = parseRgba(fg);
  const n = parseInt(bgHex.replace('#', ''), 16);
  const bg = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return [r, g, b].map((c, i) => Math.round(c * a + bg[i] * (1 - a))) as [number, number, number];
}

function luminance([r, g, b]: [number, number, number]): number {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

export function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
