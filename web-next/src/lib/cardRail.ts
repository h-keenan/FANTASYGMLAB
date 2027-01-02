/** Which card of a swiped row is in view. At the very end it is always the last one, even when the last card can't reach the left edge. */
export function railIndex(offset: number, step: number, count: number, maxOffset: number): number {
  if (count < 2 || step <= 0) return 0;
  if (maxOffset > 0 && offset >= maxOffset - 2) return count - 1;
  return Math.max(0, Math.min(count - 1, Math.round(offset / step)));
}

/** "2 of 3", counted from one. */
export const railPosition = (index: number, count: number): string => `${index + 1} of ${count}`;
