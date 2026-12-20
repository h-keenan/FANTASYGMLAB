"use client";

import { useSyncExternalStore } from "react";

function subscribeOnline(notify: () => void): () => void {
  window.addEventListener("offline", notify);
  window.addEventListener("online", notify);
  return () => {
    window.removeEventListener("offline", notify);
    window.removeEventListener("online", notify);
  };
}

/** navigator.onLine as a hook; the server snapshot is "online" so the first client render matches the server HTML. */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}
