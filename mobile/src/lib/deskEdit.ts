/** Drag math for Edit (mobile only): how many places a dragged row moved, kept inside the list. Pure so it runs under node --test. */
export function dragDelta(translationY: number, rowHeight: number, index: number, count: number): number {
  if (!Number.isFinite(translationY) || rowHeight <= 0 || count <= 0) return 0;
  const places = Math.round(translationY / rowHeight);
  return Math.max(-index, Math.min(count - 1 - index, places));
}
