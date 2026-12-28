/**
 * Where the Desk's picture puts things, as numbers. The picture is one image (window, stadium, desk), anchored to the top and
 * scaled to cover the screen, so on any screen size the window ends at the same share of the picture's own height. The headline
 * sits just above that line (over the stadium); everything else starts below it (on the desk).
 */
export interface PictureSize {
  w: number;
  h: number;
}

export const PHONE_PICTURE: PictureSize = { w: 1290, h: 2796 };
export const TABLET_PICTURE: PictureSize = { w: 2048, h: 2732 };
/** From the artwork: the window ends about 30% down, the desk starts about 33% down. */
export const WINDOW_END = 0.3;
export const DESK_START = 0.33;
export const TABLET_MIN_WIDTH = 768;

export function isTabletWidth(width: number): boolean {
  return width >= TABLET_MIN_WIDTH;
}

export interface DeskPictureLayout {
  tablet: boolean;
  /** Rendered picture height (the picture is scaled to cover and anchored to the top). */
  height: number;
  windowEnd: number;
  deskStart: number;
}

export function deskPictureLayout(width: number, height: number): DeskPictureLayout {
  const tablet = isTabletWidth(width);
  const pic = tablet ? TABLET_PICTURE : PHONE_PICTURE;
  const scale = Math.max(width / pic.w, height / pic.h);
  const rendered = pic.h * scale;
  return { tablet, height: rendered, windowEnd: rendered * WINDOW_END, deskStart: rendered * DESK_START };
}

/** The hero block: its bottom edge sits a little above the window's end, and it never gets shorter than what it holds. */
export function heroMinHeight(layout: DeskPictureLayout, headerBottom: number, gap = 14): number {
  return Math.max(0, layout.windowEnd - gap - headerBottom);
}

/** Content column width: full width on phones, a centered column on tablets so the panels do not stretch edge to edge. */
export function contentWidth(width: number): number {
  return isTabletWidth(width) ? Math.min(width - 48, 640) : width;
}
