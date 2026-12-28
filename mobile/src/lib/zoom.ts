import { makeMutable } from 'react-native-reanimated';

import type { ZoomRect } from './zoomMath';

/**
 * Shared zoom state for The Desk: progress `zoomX` (0 = the window, 1 = full page) and the window's rectangle, both on the UI
 * thread so the Desk layer and the opening page move together. A window arms its rectangle just before it navigates; the page
 * that opens takes it (lib/zoomMath.ts has the numbers, components/desk/ZoomPage.tsx the animation).
 */
export const zoomX = makeMutable(0);
export const zoomRect = makeMutable<ZoomRect>({ x: 0, y: 0, w: 1, h: 1 });

let armed: ZoomRect | null = null;
let armedAt = 0;
const ARM_TTL_MS = 1500;
/** Route keys whose page was opened by a zoom: their stack animation is off (the zoom is the animation). */
const zoomed = new Set<string>();

export function armZoom(rect: ZoomRect): void {
  armed = rect;
  armedAt = Date.now();
}

export function zoomArmed(): boolean {
  return armed != null && Date.now() - armedAt < ARM_TTL_MS;
}

/** The pending window, once: the page that mounts next owns it. */
export function takeZoom(routeKey: string): ZoomRect | null {
  if (!zoomArmed()) {
    armed = null;
    return null;
  }
  const rect = armed;
  armed = null;
  zoomed.add(routeKey);
  return rect;
}

export function isZoomedRoute(routeKey: string): boolean {
  return zoomed.has(routeKey);
}

export function forgetZoomedRoute(routeKey: string): void {
  zoomed.delete(routeKey);
}
