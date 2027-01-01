"use client";

import { useEffect, useRef } from "react";

import { announce } from "@/lib/announcer";

/** Typing must stop for this long before the result count is spoken. */
export const SEARCH_SETTLE_MS = 700;

export function searchResultsMessage(count: number): string {
  if (count <= 0) return "No results.";
  return count === 1 ? "1 result." : `${count} results.`;
}

/**
 * Say how many results a search has, once typing settles: "12 results." or "No results." Silent while the box is empty, while
 * the answer is still loading (`pending`), and for a query that was already there when the screen opened. The same query with
 * the same count is said once, so a list that re-renders does not repeat itself.
 */
export function useSearchAnnouncement({ query, count, pending = false, settleMs = SEARCH_SETTLE_MS }: { query: string; count: number; pending?: boolean; settleMs?: number }): void {
  const initialQuery = useRef(query.trim());
  const typed = useRef(false);
  const said = useRef("");
  useEffect(() => {
    const text = query.trim();
    if (text !== initialQuery.current) typed.current = true;
    if (text === "") {
      said.current = "";
      return undefined;
    }
    if (!typed.current || pending) return undefined;
    const timer = window.setTimeout(() => {
      const key = `${text}\u0000${count}`;
      if (said.current === key) return;
      said.current = key;
      announce(searchResultsMessage(count));
    }, settleMs);
    return () => window.clearTimeout(timer);
  }, [query, count, pending, settleMs]);
}
