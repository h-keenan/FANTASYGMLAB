/**
 * The scrims that keep Desk text readable over the picture, as numbers, plus the contrast measurement that checks them. The picture
 * is swapped in one place (components/desk/DeskBackdrop.tsx PICTURES); nothing here knows its pixels. deskScrim.test.ts runs
 * the measurement over whatever files are in assets/desk, at several screen shapes, so a new picture that breaks 4.5:1 fails a test.
 */
import { contrastRatio } from './glass.ts';
import { PHONE_PICTURE, TABLET_PICTURE, WINDOW_END, isTabletWidth } from './deskLayout.ts';

export type DeskMode = 'dark' | 'light';
export type Rgb = [number, number, number];

export const SCRIM = {
  dark: { rgb: [0, 0, 0] as Rgb, top: 0.8, headline: [0, 0.6, 0.88] as [number, number, number], headlineLocations: [0, 0.4, 1] as [number, number, number] },
  light: { rgb: [255, 255, 255] as Rgb, top: 0.6, headline: [0, 0.68, 0.9] as [number, number, number], headlineLocations: [0, 0.4, 1] as [number, number, number] },
} as const;
/** The headline scrim starts this far above the window's end and ends 8 above... below it. */
export const HEADLINE_SCRIM_REACH = 330;
/** Full strength behind the header row, then fading out. */
export const TOP_SCRIM_HOLD = 64;
export const TOP_SCRIM_HEIGHT = 150;

/** Scrim alpha at a distance y from the picture's top, for a picture whose window ends at windowEnd. */
export function scrimAlphaAt(mode: DeskMode, y: number, windowEnd: number): number {
  const s = SCRIM[mode];
  let a = 0;
  if (y < TOP_SCRIM_HOLD) a = s.top;
  else if (y < TOP_SCRIM_HEIGHT) a = s.top * (1 - (y - TOP_SCRIM_HOLD) / (TOP_SCRIM_HEIGHT - TOP_SCRIM_HOLD));
  const start = Math.max(0, windowEnd - HEADLINE_SCRIM_REACH);
  const end = windowEnd + 8;
  if (y >= start && y <= end) {
    const t = (y - start) / (end - start);
    const [l0, l1, l2] = s.headlineLocations;
    const [a0, a1, a2] = s.headline;
    const h = t <= l1 ? a0 + ((a1 - a0) * (t - l0)) / (l1 - l0) : a1 + ((a2 - a1) * (t - l1)) / (l2 - l1);
    a = a + h * (1 - a);
  }
  return a;
}

export function over(pixel: Rgb, mode: DeskMode, alpha: number): Rgb {
  const c = SCRIM[mode].rgb;
  return [pixel[0] * (1 - alpha) + c[0] * alpha, pixel[1] * (1 - alpha) + c[1] * alpha, pixel[2] * (1 - alpha) + c[2] * alpha];
}

export interface PictureSampler {
  width: number;
  height: number;
  at: (x: number, y: number) => Rgb;
}

export interface BandResult {
  worst: number;
  p1: number;
}

/**
 * Contrast of `text` against the picture + scrim for a screen of (W, H): the picture is scaled to cover and anchored to the top, so
 * the band [fromY, toY] in screen points maps to picture rows through the cover scale. Returns the worst and 1st-percentile ratio.
 */
export function measureBand(pic: PictureSampler, W: number, H: number, mode: DeskMode, text: Rgb, fromY: number, toY: number): BandResult {
  const scale = Math.max(W / pic.width, H / pic.height);
  const windowEnd = pic.height * scale * WINDOW_END;
  const out: number[] = [];
  for (let y = Math.max(0, Math.floor(fromY)); y <= Math.min(toY, windowEnd + 8); y += 2) {
    const py = Math.min(pic.height - 1, Math.floor(y / scale));
    const a = scrimAlphaAt(mode, y, windowEnd);
    for (let x = 0; x < W; x += 6) {
      const px = Math.min(pic.width - 1, Math.floor((x + Math.max(0, (pic.width * scale - W) / 2)) / scale));
      out.push(contrastRatio(over(pic.at(px, py), mode, a).map(Math.round) as Rgb, text));
    }
  }
  out.sort((x, y) => x - y);
  return { worst: out[0] ?? 21, p1: out[Math.floor(out.length / 100)] ?? 21 };
}

export const pictureSizeFor = (width: number) => (isTabletWidth(width) ? TABLET_PICTURE : PHONE_PICTURE);
