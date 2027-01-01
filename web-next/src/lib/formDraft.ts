import { useCallback, useState } from "react";

import { registerAccountCacheReset } from "./accountCaches.ts";

/**
 * What someone typed into a page and has not sent yet, kept in memory while they look at something else: going back, or a swipe that
 * leaves the page, never throws it away (byte-identical lib twin). Never written to the device or sent anywhere, gone when the app or tab
 * closes, and wiped when the account changes. Whoever sends the form calls `clear`.
 */
const kept = new Map<string, unknown>();
registerAccountCacheReset(() => kept.clear());

export function readFormDraft<T>(key: string, initial: T): T {
  return kept.has(key) ? (kept.get(key) as T) : initial;
}

export function writeFormDraft(key: string, value: unknown): void {
  kept.set(key, value);
}

/** Forgets every value whose key starts with `prefix` (one form keeps several: "new-league:name", "new-league:teams"). */
export function clearFormDraft(prefix: string): void {
  for (const key of [...kept.keys()]) if (key.startsWith(prefix)) kept.delete(key);
}

/** useState that remembers its value under `key` when the page goes away. The key must not change while the page is open. */
export function useFormDraft<T>(key: string, initial: T): [T, (next: T | ((now: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => readFormDraft(key, initial));
  const set = useCallback(
    (next: T | ((now: T) => T)) => {
      // From what is kept, not from the screen: an answer that comes back after the page closed still puts the text back.
      const now = readFormDraft(key, initial);
      const to = typeof next === "function" ? (next as (now: T) => T)(now) : next;
      writeFormDraft(key, to);
      setValue(() => to);
    },
    [key, initial],
  );
  return [value, set];
}
