/** The smallest tap target the app promises (points). */
export const MIN_TARGET = 44;

export interface HitSlopInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

type SlopInput = number | Partial<HitSlopInsets> | null | undefined;

function toInsets(slop: SlopInput): HitSlopInsets {
  if (typeof slop === 'number') return { top: slop, bottom: slop, left: slop, right: slop };
  return { top: slop?.top ?? 0, bottom: slop?.bottom ?? 0, left: slop?.left ?? 0, right: slop?.right ?? 0 };
}

/**
 * The hit slop that makes a control of the measured size reach `min` points on each axis (split evenly), never less than the
 * slop the caller asked for. Used by PressableScale so every small pill, icon and text link gets a 44pt target without
 * per-screen patches. Returns undefined when nothing is needed.
 */
export function minHitSlop(width: number, height: number, explicit?: SlopInput, min: number = MIN_TARGET): HitSlopInsets | undefined {
  const base = toInsets(explicit);
  const needY = Math.max(0, Math.ceil((min - height) / 2));
  const needX = Math.max(0, Math.ceil((min - width) / 2));
  const out = {
    top: Math.max(base.top, needY),
    bottom: Math.max(base.bottom, needY),
    left: Math.max(base.left, needX),
    right: Math.max(base.right, needX),
  };
  return out.top || out.bottom || out.left || out.right ? out : undefined;
}
