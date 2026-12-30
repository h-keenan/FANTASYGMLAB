/**
 * In-app signal that the trade outcome prompt just recorded a final answer (yes / no / didn't send), so an open Trade History
 * screen can re-read quietly and show it. "Still pending" never fires it: a snooze changes nothing in Trade History.
 * Web has its own window-event version (web-next lib/tradeOutcomeEvents.ts).
 */
const listeners = new Set<() => void>();

export function emitTradeOutcomeAnswered(): void {
  for (const listener of [...listeners]) listener();
}

export function onTradeOutcomeAnswered(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
