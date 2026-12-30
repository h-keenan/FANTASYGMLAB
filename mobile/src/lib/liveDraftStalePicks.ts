// Picks that were made while the Trade Evaluator was open, the same on the web and the app (identical twin: web-next/src/lib and
// mobile/src/lib). A pick that is no longer open cannot be traded, so it comes off the trade by itself and the person is told which.

/** Keys in `selected` that are still open, and the ones that are not. */
export function splitStalePicks(selected: ReadonlySet<string>, openKeys: ReadonlySet<string>): { kept: Set<string>; removed: string[] } {
  const kept = new Set<string>();
  const removed: string[] = [];
  for (const key of selected) {
    if (openKeys.has(key)) kept.add(key);
    else removed.push(key);
  }
  return { kept, removed };
}

/** The line shown after picks came off the trade. Empty when nothing was removed. */
export function stalePicksNotice(labels: readonly string[]): string | null {
  const unique = [...new Set(labels.filter((label) => label.trim() !== ""))];
  if (unique.length === 0) return null;
  return `These picks were just made, so they came off the trade: ${unique.join(", ")}.`;
}
