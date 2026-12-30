/**
 * The box around a collapsing body (components/Presence.tsx, variant 'collapse'). `open` runs 0 (closed) to 1 (open); `measured` is the
 * body's natural height. Closed or moving it is clipped to part of that height; fully open it says 'auto' out loud. It must never simply
 * stop saying a height: Reanimated keeps applying the last height it was given, so the box would stay stuck part-way open and
 * everything in it would spill over what is below.
 */
export function collapseBox(open: number, measured: number): { height: number | 'auto'; overflow: 'hidden' | 'visible' } {
  'worklet';
  if (open >= 1) return { height: 'auto', overflow: 'visible' };
  return { height: Math.max(0, measured * open), overflow: 'hidden' };
}
