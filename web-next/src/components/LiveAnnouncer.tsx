"use client";

import { useEffect, useState } from "react";

import { subscribeAnnouncer, type AnnouncePriority } from "@/lib/announcer";

/** How long a spoken line stays in the region before it is emptied (so it is not read again when browsing the page). */
const CLEAR_MS = 6000;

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
    const unsubscribe = subscribeAnnouncer((priority, message) => {
      const set = setters[priority];
      (timers[priority] ?? []).forEach((id) => window.clearTimeout(id));
      set("");
      timers[priority] = [
        window.setTimeout(() => set(message.text), 60),
        window.setTimeout(() => set(""), CLEAR_MS),
      ];
    });
    return () => {
      unsubscribe();
      Object.values(timers).forEach((ids) => ids?.forEach((id) => window.clearTimeout(id)));
    };
  }, []);
  return (
    <>
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="announcer-polite">
        {polite}
      </div>
      <div className="sr-only" role="alert" aria-live="assertive" aria-atomic="true" data-testid="announcer-assertive">
        {assertive}
      </div>
    </>
  );
}
