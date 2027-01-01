"use client";

import { useEffect, useRef } from "react";

import { announce, type AnnouncePriority } from "@/lib/announcer";

/**
 * Speak `message` when it CHANGES to something non-empty. The first render is skipped on purpose: content that was already on
 * screen when the page or component mounted is not news. Pass "" for "nothing to say right now". Use `announce` directly
 * for something that appears already filled and must be heard (a toast).
 */
export function useAnnounceChange(message: string, priority: AnnouncePriority = "polite"): void {
  const previous = useRef(message);
  useEffect(() => {
    if (previous.current === message) return;
    previous.current = message;
    if (message) announce(message, priority);
  }, [message, priority]);
}
