// The app's page background, drawn from the website's own recipe (web-next app/globals.css .app-background-aurora / -field).
// One place for the numbers so AppBackground, its test and the docs agree. Dark and light each have their own values (a white line on
// dark is not an ink line on light), copied from the web tokens --field-line, --field-line-fine, --field-opacity and the aurora gradients.

export interface AuroraBlob {
  /** Centre and radii as fractions of the screen width / height, worked out from the web layer boxes (the colour fades out at the radius). */
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  color: string;
  alpha: number;
}

export interface BackdropRecipe {
  base: string;
  aurora: AuroraBlob[];
  lineColor: string;
  lineAlpha: number;
  fineColor: string;
  fineAlpha: number;
  fieldOpacity: number;
}

const CYAN_D = '#22d3ee';
const VIOLET_D = '#8b93ff';
const CYAN_L = '#00aacd';
const VIOLET_L = '#6e64f0';

export const BACKDROP: { dark: BackdropRecipe; light: BackdropRecipe } = {
  dark: {
    base: '#000000',
    aurora: [
      { cx: 0.236, cy: 0.04, rx: 0.576, ry: 0.44, color: CYAN_D, alpha: 0.36 },
      { cx: 0.788, cy: -0.024, rx: 0.552, ry: 0.416, color: VIOLET_D, alpha: 0.38 },
      { cx: 0.15, cy: 0.5, rx: 0.56, ry: 0.24, color: VIOLET_D, alpha: 0.2 },
      { cx: 0.92, cy: 0.5, rx: 0.56, ry: 0.24, color: CYAN_D, alpha: 0.18 },
      { cx: 0.74, cy: 0.93, rx: 0.6, ry: 0.3, color: CYAN_D, alpha: 0.28 },
      { cx: 0.14, cy: 0.985, rx: 0.48, ry: 0.275, color: VIOLET_D, alpha: 0.3 },
    ],
    lineColor: '#ffffff',
    lineAlpha: 0.1,
    fineColor: '#ffffff',
    fineAlpha: 0.035,
    fieldOpacity: 0.55,
  },
  light: {
    base: '#d9e3ea',
    aurora: [
      { cx: 0.236, cy: 0.04, rx: 0.576, ry: 0.44, color: CYAN_L, alpha: 0.3 },
      { cx: 0.788, cy: -0.024, rx: 0.552, ry: 0.416, color: VIOLET_L, alpha: 0.3 },
      { cx: 0.15, cy: 0.5, rx: 0.56, ry: 0.24, color: VIOLET_L, alpha: 0.16 },
      { cx: 0.92, cy: 0.5, rx: 0.56, ry: 0.24, color: CYAN_L, alpha: 0.16 },
      { cx: 0.74, cy: 0.93, rx: 0.6, ry: 0.3, color: CYAN_L, alpha: 0.24 },
      { cx: 0.14, cy: 0.985, rx: 0.48, ry: 0.275, color: VIOLET_L, alpha: 0.24 },
    ],
    lineColor: '#102846',
    lineAlpha: 0.1,
    fineColor: '#102846',
    fineAlpha: 0.04,
    fieldOpacity: 0.7,
  },
};

/** The stripes lean like web's 112deg gradient: they run along (-sin(22deg)... ) i.e. a shift of -0.404 px per px of height. */
export const FIELD_LEAN = 0.404;
/** Horizontal distance between two coarse lines (96px along the 112deg axis / cos(22deg)); the fine lines repeat 4x inside it. */
export const FIELD_PERIOD = 104;
export const FIELD_FINE_PERIOD = FIELD_PERIOD / 4;

/** Straight line segments covering a w x h screen, `count` lines `period` apart, leaning by FIELD_LEAN. Extra lines on both sides so the drift never shows an edge. */
export function fieldLinePath(w: number, h: number, period: number): string {
  const lean = FIELD_LEAN * h;
  const parts: string[] = [];
  for (let x = -period - lean; x <= w + 2 * period; x += period) parts.push(`M${x.toFixed(1)} 0L${(x - lean).toFixed(1)} ${h}`);
  return parts.join('');
}

/** Worst-case colour text can land on: the strongest aurora blob composited over the base (used by the contrast test). */
export function worstCaseBackdrop(recipe: BackdropRecipe): [number, number, number] {
  const base = parseInt(recipe.base.slice(1), 16);
  const b = [(base >> 16) & 255, (base >> 8) & 255, base & 255];
  let best = b;
  let bestLum = -1;
  for (const blob of recipe.aurora) {
    const c = parseInt(blob.color.slice(1), 16);
    const rgb = [(c >> 16) & 255, (c >> 8) & 255, c & 255];
    const mixed = rgb.map((v, i) => Math.round(v * blob.alpha + b[i] * (1 - blob.alpha)));
    const lum = recipe.base === '#000000' ? mixed[0] + mixed[1] + mixed[2] : 765 - (mixed[0] + mixed[1] + mixed[2]);
    if (lum > bestLum) { bestLum = lum; best = mixed; }
  }
  return best as [number, number, number];
}

/**
 * Drift timing, from the website's keyframes (web-next app/globals.css): the aurora eases back and forth over 18s
 * (onboarding-aurora-drift), the field lines slide at web's 480px per 14s (so one 104px period takes 3.0s, and a period is seamless), the
 * light sweep crosses every 9s. Transform and opacity only, so the app runs all of it on the UI thread.
 */
export const FIELD_DRIFT = {
  auroraMs: 18000,
  fieldMs: Math.round((FIELD_PERIOD / 480) * 14000),
  sweepMs: 9000,
} as const;
