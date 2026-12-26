"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/Button";
import { Surface } from "@/components/ui/Surface";
import { ToastSlot } from "@/components/ui/UndoToast";
import { useAuth } from "@/context/AuthContext";
import { api, type PushCategory } from "@/lib/api";
import {
  claimKeepPrompt,
  keepPromptStorageKey,
  keepPromptTitle,
  KEEP_PROMPT_KEEP_LABEL,
  KEEP_PROMPT_OFF_FAILED,
  KEEP_PROMPT_OFF_LABEL,
} from "@/lib/pushKeepPrompt";

/** Query param the service worker adds to the URL a push tap opens (push-sw.js); the payload `category` rides in it. */
export const PUSH_CATEGORY_PARAM = "push";

function readShownDay(prefKey: PushCategory): Promise<string | null> {
  try {
    return Promise.resolve(window.localStorage.getItem(keepPromptStorageKey(prefKey)));
  } catch {
    return Promise.resolve(null);
  }
}

function writeShownDay(prefKey: PushCategory, day: string): Promise<void> {
  try {
    window.localStorage.setItem(keepPromptStorageKey(prefKey), day);
  } catch {
    // Storage blocked: the prompt may show again, which is harmless.
  }
  return Promise.resolve();
}

/**
 * "Keep getting injury alerts?" on the page a push tap opened. Mounted once in the root layout: the service worker opens
 * the page with ?push=<category>, this strips it and asks (at most once per alert type per day on this device, never for a
 * type that is already off). "Turn off" flips the same per-category preference as the account page toggles.
 */
export function PushKeepPrompt() {
  const { session, loading } = useAuth();
  const [prefKey, setPrefKey] = useState<PushCategory | null>(null);
  const [failed, setFailed] = useState(false);
  const claimed = useRef(false);

  useEffect(() => {
    if (loading || claimed.current) return;
    const url = new URL(window.location.href);
    const category = url.searchParams.get(PUSH_CATEGORY_PARAM);
    if (!category) return;
    claimed.current = true;
    url.searchParams.delete(PUSH_CATEGORY_PARAM);
    window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
    if (!session) return;
    claimKeepPrompt({
      category,
      now: new Date(),
      loadCategories: () => api.getPushPreferences().then((result) => result.categories),
      readShownDay,
      writeShownDay,
    }).then((key) => {
      if (key) setPrefKey(key);
    });
  }, [loading, session]);

  const close = () => {
    setPrefKey(null);
    setFailed(false);
  };

  const turnOff = () => {
    if (!prefKey) return;
    api
      .updatePushPreference(prefKey, false)
      .then(close)
      .catch(() => setFailed(true));
  };

  return (
    <ToastSlot show={prefKey !== null}>
      {prefKey ? (
        <Surface padding="md" testId="push-keep-prompt">
          <p className="text-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
            {keepPromptTitle(prefKey)}
          </p>
          {failed ? (
            <p className="mt-1 text-xs" style={{ color: "var(--color-text-muted)" }} role="status">
              {KEEP_PROMPT_OFF_FAILED}
            </p>
          ) : null}
          <div className="mt-2 flex gap-2">
            <Button variant="primary" size="sm" onClick={close}>
              {KEEP_PROMPT_KEEP_LABEL}
            </Button>
            <Button variant="secondary" size="sm" onClick={turnOff}>
              {KEEP_PROMPT_OFF_LABEL}
            </Button>
          </div>
        </Surface>
      ) : null}
    </ToastSlot>
  );
}
