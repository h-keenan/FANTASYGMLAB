/**
 * "The server is reachable again: read what failed once more." One window event, sent by the offline banner and the unreachable
 * page when a check succeeds, heard by every error state that has a Try again. Nothing reloads, so text someone typed on the
 * page is kept; screens that kept their data on screen simply carry on.
 */
const EVENT = "fd:data-refresh";

export function requestDataRefresh(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}

export function onDataRefresh(listener: () => void): () => void {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}
