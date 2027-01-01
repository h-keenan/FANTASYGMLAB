"use client";

import { useEffect, useState } from "react";

import { subscribeAnnouncer, type AnnouncePriority } from "@/lib/announcer";

/** How long a spoken line stays in the region before it is emptied (so it is not read again when browsing the page). */
const CLEAR_MS = 6000;
/** Two different lines this close together are read as one: the second would replace the first before it was spoken. */
const JOIN_MS = 1000;

/**
 * The always-mounted announcer regions (see lib/announcer.ts). Mounted once in app/layout.tsx, visually hidden. The text is
 * written a moment after the region is emptied, which is what makes identical text speak again later.
 */
export function LiveAnnouncer() {
  const [polite, setPolite] = useState("");
  const [assertive, setAssertive] = useState("");
  useEffect(() => {
    const timers: Partial<Record<AnnouncePriority, number[]>> = {};
    const setters: Record<AnnouncePriority, (text: string) => void> = { polite: setPolite, assertive: setAssertive };
    const last: Partial<Record<AnnouncePriority, { text: string; at: number }>> = {};
    const unsubscribe = subscribeAnnouncer((priority, message) => {
      const set = setters[priority];
      const before = last[priority];
      const now = Date.now();
      const text = before && now - before.at < JOIN_MS && before.text !== message.text ? `${/[.!?]$/.test(before.text) ? before.text : `${before.text}.`} ${message.text}` : message.text;
      last[priority] = { text, at: now };
      (timers[priority] ?? []).forEach((id) => window.clearTimeout(id));
      set("");
      timers[priority] = [
        window.setTimeout(() => set(text), 60),
        window.setTimeout(() => set(""), CLEAR_MS),
      ];
    });
    return () => {
      unsubscribe();
      Object.values(timers).forEach((ids) => ids?.forEach((id) => window.clearTimeout(id)));
    };
  }, []);
  return (
    <div data-live-announcer="">
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="announcer-polite">
        {polite}
      </div>
      <div className="sr-only" role="alert" aria-live="assertive" aria-atomic="true" data-testid="announcer-assertive">
        {assertive}
      </div>
    </div>
  );
}
