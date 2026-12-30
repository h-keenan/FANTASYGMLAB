import { useState } from 'react';

/**
 * The last good answer for a subject (a league), kept on screen while another view of it (a week) fails to load. React Query's
 * placeholderData only covers the wait: once the request fails its data is undefined again, so a page that wants to keep the last good
 * week has to hold it itself. Held per subject: another league never shows under this one.
 */
export type Held<T> = { subject: string; data: T } | null;

/** Only a real answer (never a placeholder) replaces what is held. Returns the same object when nothing changed. */
export function nextHeld<T>(held: Held<T>, subject: string, data: T | undefined, isPlaceholder: boolean): Held<T> {
  if (data === undefined || isPlaceholder) return held;
  return held && held.subject === subject && held.data === data ? held : { subject, data };
}

export function shownAnswer<T>(held: Held<T>, subject: string, data: T | undefined): { data: T | undefined; heldBack: boolean } {
  if (data !== undefined) return { data, heldBack: false };
  return held?.subject === subject ? { data: held.data, heldBack: true } : { data: undefined, heldBack: false };
}

/** `heldBack` is true when the data shown is the last good answer, not the one asked for. */
export function useLastGood<T>(subject: string, data: T | undefined, isPlaceholder: boolean): { data: T | undefined; heldBack: boolean } {
  const [held, setHeld] = useState<Held<T>>(null);
  const next = nextHeld(held, subject, data, isPlaceholder);
  if (next !== held) setHeld(next);
  return shownAnswer(next, subject, data);
}
