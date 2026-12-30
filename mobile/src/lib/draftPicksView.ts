/**
 * What the Draft Center Picks tab may say about "your picks" given what was actually read. A failed read is never "you hold no
 * picks": it is "unknown", and the screen shows a retry instead of an empty state.
 */
export type PickScopeKey = 'mine' | 'league';

export type PicksReads = {
  picksFailed: boolean;
  rosterFailed: boolean;
  /** The roster id once resolved, or '' (not resolved, or the read failed). */
  myRosterId: string;
};

/** My Picks cannot be answered when the picks read failed or the roster (who is "me") could not be read. */
export function picksUnknown(scope: PickScopeKey, reads: PicksReads): boolean {
  if (reads.picksFailed) return true;
  return scope === 'mine' && reads.rosterFailed && !reads.myRosterId;
}

/** The scope toggle stays whenever it is, or may soon be, meaningful: a resolved roster or a roster read that failed. */
export function showsScopeToggle(reads: PicksReads): boolean {
  return Boolean(reads.myRosterId) || reads.rosterFailed;
}

export function scopePicks<T extends { owner_roster_id?: string | null }>(picks: readonly T[], scope: PickScopeKey, myRosterId: string): T[] {
  if (scope === 'league') return [...picks];
  return myRosterId ? picks.filter((pick) => pick.owner_roster_id === myRosterId) : [];
}
