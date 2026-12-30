/** How many rows ProgressiveRows draws: the first `initial` always show at once (the list may have been empty when `count` was set). */
export function progressiveShown(count: number, initial: number, total: number): number {
  return Math.min(Math.max(count, initial), total);
}

/** The count after one more idle step. */
export function progressiveNext(count: number, initial: number, step: number, total: number): number {
  return Math.min(total, Math.max(count, initial) + step);
}
