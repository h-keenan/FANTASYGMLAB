"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { api } from "@/lib/api";
import { createChatController } from "@/lib/simChat";
import { isLeaguesOff } from "@/lib/simLeagues";
import { simErrorText } from "@/lib/simErrorText";

export type { ChatPhase, ChatTermsInfo } from "@/lib/simChat";

/** Whether the page is in front: visible and focused. Polling runs only then. */
export function useChatActive(): boolean {
  const read = () => typeof document !== "undefined" && document.visibilityState === "visible" && (typeof document.hasFocus !== "function" || document.hasFocus());
  const [active, setActive] = useState(read);
  useEffect(() => {
    const update = () => setActive(read());
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    update();
    return () => {
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
    };
  }, []);
  return active;
}

/**
 * THE place the username gate is called. Another branch (feat/usernames) is building `requireUsername(action, label)`; when it is on main this
 * function becomes `return requireUsername("chat", "Save and chat")` (resolves true when the person has a username and may go on, false when
 * they backed out). Until then everybody passes. Nothing else in the chat calls a username check.
 */
export async function chatUsernameGate(): Promise<boolean> {
  return true;
}

/** The whole chat of one league as a hook: lib/simChat.ts createChatController does the work, this only subscribes and tells it when the page is in front. */
export function useChatStore(leagueId: string) {
  const controller = useMemo(
    () =>
      createChatController({
        read: (q) => api.getLeagueChat(leagueId, q),
        send: (text, commandId) => api.sendLeagueChat(leagueId, text, commandId),
        markRead: (upTo) => api.markLeagueChatRead(leagueId, upTo),
        setTimer: (fn, ms) => window.setTimeout(fn, ms),
        clearTimer: (h) => window.clearTimeout(h as number),
        nowIso: () => new Date().toISOString(),
        isOff: isLeaguesOff,
        errorText: simErrorText,
        usernameGate: chatUsernameGate,
      }),
    [leagueId],
  );
  const snap = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const active = useChatActive();
  useEffect(() => {
    controller.start();
    return () => controller.stop();
  }, [controller]);
  useEffect(() => {
    controller.setActive(active);
  }, [controller, active]);
  return {
    state: snap.chat,
    phase: snap.phase,
    error: snap.error,
    terms: snap.terms,
    olderState: snap.older,
    active: snap.active,
    dispatch: controller.dispatch,
    reload: () => void controller.reload(),
    loadOlder: () => void controller.loadOlder(),
    markVisible: controller.markVisible,
    send: controller.send,
    retry: controller.retry,
    discard: controller.discard,
    wake: controller.wake,
    setPhase: controller.setPhase,
  };
}
