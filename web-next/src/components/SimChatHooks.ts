"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type MouseEvent as ReactMouseEvent, type RefObject } from "react";

import { useRequireUsername } from "@/context/UsernameGateContext";
import { api } from "@/lib/api";
import { chatWasRead } from "@/lib/friendsCountStore";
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
 * THE place the username gate is called. Before a message is sent the person needs a username: with one the send goes straight on, without one the
 * "Pick a username" popup opens with the button "Save and chat", and closing it sends nothing (the controller hands the text back to the box).
 * Nothing else in the chat calls a username check.
 */
function useChatUsernameGate(): () => Promise<boolean> {
  const requireUsername = useRequireUsername();
  return useCallback(async () => (await requireUsername(() => true, "Save and chat")).ran, [requireUsername]);
}

export const LONG_PRESS_MS = 400;
const LONG_PRESS_SLOP = 10;

/**
 * Hold a message on a touch screen (about 400 ms): opens its actions. Moving, scrolling (the browser cancels the pointer) or letting go
 * cancels it. A mouse never holds; the long-press menu of the browser (text selection, copy) is suppressed on the held bubble only.
 */
export function useLongPress(onHold: () => void) {
  const timer = useRef<number | null>(null);
  const origin = useRef<{ x: number; y: number } | null>(null);
  const touch = useRef(false);
  const cancel = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    origin.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);
  return {
    onPointerDown: (e: ReactPointerEvent) => {
      touch.current = e.pointerType !== "mouse";
      if (!touch.current) return;
      cancel();
      origin.current = { x: e.clientX, y: e.clientY };
      timer.current = window.setTimeout(() => {
        timer.current = null;
        onHold();
      }, LONG_PRESS_MS);
    },
    onPointerMove: (e: ReactPointerEvent) => {
      const o = origin.current;
      if (o && Math.hypot(e.clientX - o.x, e.clientY - o.y) > LONG_PRESS_SLOP) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    onContextMenu: (e: ReactMouseEvent) => {
      if (touch.current) e.preventDefault();
    },
  };
}

/** The whole chat of one league as a hook: lib/simChat.ts createChatController does the work, this only subscribes and tells it when the page is in front. */
export function useChatStore(leagueId: string) {
  const gate = useChatUsernameGate();
  const controller = useMemo(
    () =>
      createChatController({
        read: (q) => api.getLeagueChat(leagueId, q),
        send: (text, commandId) => api.sendLeagueChat(leagueId, text, commandId),
        markRead: async (upTo) => {
          const res = await api.markLeagueChatRead(leagueId, upTo);
          if (res.ok) chatWasRead(() => api.getFriendsCount());
          return res;
        },
        setTimer: (fn, ms) => window.setTimeout(fn, ms),
        clearTimer: (h) => window.clearTimeout(h as number),
        nowIso: () => new Date().toISOString(),
        isOff: isLeaguesOff,
        errorText: simErrorText,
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
    controller.setGate(gate);
  }, [controller, gate]);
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
    pollNow: () => void controller.poll(),
    setPhase: controller.setPhase,
  };
}

/**
 * iPhone Safari slides the whole page up when the keyboard opens instead of making it shorter. The chat page is pinned to the screen, so it moves
 * its top edge down by that slide (`--chat-top`) and the league's name stays in view; the bottom edge follows the keyboard through `--kb-inset`.
 */
export function useVisibleTop(page: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return undefined;
    const set = () => page.current?.style.setProperty("--chat-top", `${Math.max(0, Math.round(vv.offsetTop))}px`);
    vv.addEventListener("resize", set);
    vv.addEventListener("scroll", set);
    return () => {
      vv.removeEventListener("resize", set);
      vv.removeEventListener("scroll", set);
    };
  }, [page]);
}
