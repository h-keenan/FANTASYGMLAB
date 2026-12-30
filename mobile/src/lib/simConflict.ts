/** What the Sim says after a 409 (the game changed somewhere else): "reloaded" only once the reload has landed. */
export function simConflictNotice(reloaded: boolean): string {
  return reloaded
    ? 'The game changed somewhere else. We reloaded it. Try again.'
    : 'The game changed somewhere else and we could not reload it. Check your connection, then try again.';
}
