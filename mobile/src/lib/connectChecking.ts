/**
 * What the person is told while a username lookup is running. Pure and import-free; byte-identical twin of
 * mobile/src/lib/connectChecking.ts so web and the app say the same words after the same wait.
 *
 * The lookup can take several seconds (Sleeper is asked for more than one season). The first line shows at once; after
 * CONNECT_CHECKING_SLOW_MS a second line says it is slow and not stuck. Screens announce the block politely (a status region).
 */
export const CONNECT_CHECKING_LABEL = "Checking Sleeper…";
export const CONNECT_CHECKING_SLOW_LABEL = "This is taking longer than usual. Please wait.";
export const CONNECT_CHECKING_SLOW_MS = 6000;

/** The lines to show after `elapsedMs` of waiting; none when nothing is being looked up. */
export function connectCheckingLines(checking: boolean, elapsedMs: number): string[] {
  if (!checking) return [];
  return elapsedMs >= CONNECT_CHECKING_SLOW_MS ? [CONNECT_CHECKING_LABEL, CONNECT_CHECKING_SLOW_LABEL] : [CONNECT_CHECKING_LABEL];
}
