/**
 * The Desk's zoom, as numbers (approved mockup): the tapped window grows to the full screen. Its width goes geometrically,
 * w = rw * (W / rw) ^ x, and position and height follow the same progress x (0 = the window, 1 = full screen). The Desk layer
 * gets the same scale about the window, so the camera seems to push in. The page's own content fades in from x = 0.28, and the
 * corner radius goes to 0. Back runs x from 1 to 0 into the same window.
 *
 * Pure, with 'worklet' markers so the same functions run on the UI thread under Reanimated (and as plain functions in tests).
 */
export interface ZoomRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ZoomFrame {
  pageScaleX: number;
  pageScaleY: number;
  pageTx: number;
  pageTy: number;
  pageOpacity: number;
  radius: number;
  deskScale: number;
  deskTx: number;
  deskTy: number;
}

/** Spring from the approved mockup. */
export const ZOOM_SPRING = { stiffness: 105, damping: 21, mass: 1 } as const;
export const ZOOM_FADE_FROM = 0.28;
export const ZOOM_RADIUS = 22;
/** Reduce Motion: a plain crossfade of this length instead of the zoom. */
export const ZOOM_REDUCED_FADE_MS = 180;

export function zoomFrame(x: number, r: ZoomRect, W: number, H: number): ZoomFrame {
  'worklet';
  const p = Math.min(1, Math.max(0, x));
  const rw = Math.max(1, r.w);
  const rh = Math.max(1, r.h);
  const w = rw * Math.pow(W / rw, p);
  const h = rh * Math.pow(H / rh, p);
  const cx0 = r.x + r.w / 2;
  const cy0 = r.y + r.h / 2;
  const cx = cx0 + (W / 2 - cx0) * p;
  const cy = cy0 + (H / 2 - cy0) * p;
  const s = w / rw;
  const pageScaleX = w / W;
  return {
    pageScaleX,
    pageScaleY: h / H,
    pageTx: cx - W / 2,
    pageTy: cy - H / 2,
    pageOpacity: Math.min(1, Math.max(0, (p - ZOOM_FADE_FROM) / (1 - ZOOM_FADE_FROM))),
    radius: (ZOOM_RADIUS * (1 - p)) / Math.max(0.1, pageScaleX),
    deskScale: s,
    deskTx: cx - W / 2 + s * (W / 2 - cx0),
    deskTy: cy - H / 2 + s * (H / 2 - cy0),
  };
}
