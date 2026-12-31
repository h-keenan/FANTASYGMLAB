/**
 * The season's final page asks the server for the graded result. Grading can take a few seconds, and a request can time out or hit a busy
 * server while the server still finishes and saves the result, so the next ask is answered at once. While the server is only slow or busy
 * the page stays on its loading state and asks again by itself, a few times with a growing pause; a real refusal shows at once.
 *
 * Pure, with no imports (the API layer already turns a timeout or a dropped connection into status 0). mobile/src/lib/gradingRetry.ts is the same file.
 */
export const GRADING_LINE = "Grading your season. This can take a few seconds.";

/** The pause before each automatic ask (the first retry waits the first entry). After the last one the error shows. */
export const GRADING_PAUSES_MS: readonly number[] = [2000, 4000, 8000, 12000];

/** A timeout, a dropped connection, a busy server (503) or a gateway in front of a slow one (502, 504). A 4xx or a 500 is a real answer. */
export function isSlowOrBusyError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { status, name } = error as { status?: unknown; name?: unknown };
  if (status === 0 || status === 502 || status === 503 || status === 504) return true;
  return name === "AbortError" || name === "TimeoutError";
}

/** How long to wait before asking again, or null to stop and show the error (a real refusal, or the pauses are used up). */
export function gradingRetryPause(error: unknown, retriesDone: number): number | null {
  if (!isSlowOrBusyError(error)) return null;
  return retriesDone >= 0 && retriesDone < GRADING_PAUSES_MS.length ? GRADING_PAUSES_MS[retriesDone] : null;
}
