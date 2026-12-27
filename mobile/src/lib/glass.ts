/**
 * Surface tokens (web twin: --glass-* in globals.css). ONE definition of the card surface the whole app shares. Today: a solid grey
 * card (see below). Pure data (no react-native import) so it is unit-testable.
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
}

// The "Apple dark" decision (2026-12-27): surfaces are solid grey, so these are plain colors (no alpha, no highlight layers). They keep
// their `glass*` names so every existing GlassCard / GlassPanel call site follows. Frosted glass comes back by changing lib/look.ts
// and these values together; nothing else in the app paints a translucent surface (scripts/check_look.mjs).
const CLEAR = 'rgba(0,0,0,0)';

export const darkGlass: GlassTokens = {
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
};

export const lightGlass: GlassTokens = {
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
};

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
