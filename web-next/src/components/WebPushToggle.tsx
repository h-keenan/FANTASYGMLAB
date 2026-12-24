"use client";

import { useEffect, useState } from "react";

import { Toggle } from "@/components/Toggle";
import { ListRow, Surface } from "@/components/ui/kit";
import { api } from "@/lib/api";
import {
  currentWebPushSubscription,
  subscribeWebPush,
  unsubscribeWebPush,
  webPushFlagOn,
  webPushSupported,
} from "@/lib/webPush";

/**
 * "Browser notifications" switch under Push notifications. Web only (the app
 * registers through Expo). Renders nothing unless NEXT_PUBLIC_WEB_PUSH=on, the
 * browser supports Web Push and the server reports it enabled. Same per-category
 * switches above decide what is sent; this only registers this browser.
 */
export function WebPushToggle() {
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    if (!webPushFlagOn() || !webPushSupported()) return;
    let cancelled = false;
    (async () => {
      try {
        const config = await api.getWebPushConfig();
        if (cancelled || !config.enabled || !config.public_key) return;
        const sub = await currentWebPushSubscription();
        if (cancelled) return;
        setOn(Boolean(sub) && Notification.permission === "granted");
        setPublicKey(config.public_key);
      } catch {
        // Fails soft: no toggle if the server cannot be reached.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!publicKey) return null;

  async function change(next: boolean) {
    setBusy(true);
    setNote(null);
    try {
      if (next) {
        const payload = await subscribeWebPush(publicKey as string);
        if (!payload) {
          setNote("Allow notifications in your browser settings to turn this on.");
          return;
        }
        const result = await api.registerWebPush(payload);
        if (!result.ok) {
          await unsubscribeWebPush();
          setNote("Could not turn on browser notifications. Try again later.");
          return;
        }
        setOn(true);
      } else {
        const endpoint = await unsubscribeWebPush();
        if (endpoint) await api.unregisterWebPush(endpoint);
        setOn(false);
      }
    } catch {
      setNote("Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Surface padding="none" className="flex flex-col">
      <ListRow
        title="Browser notifications"
        subtitle={note ?? "Get these alerts on this browser, even when FantasyDesk is closed"}
        trailing={
          <Toggle
            checked={on}
            disabled={busy}
            stateLabel={on ? "On" : "Off"}
            label="Browser notifications"
            onChange={(next) => void change(next)}
          />
        }
      />
    </Surface>
  );
}
