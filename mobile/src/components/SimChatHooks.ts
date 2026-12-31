import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useIsFocused } from '@react-navigation/native';

import { api } from '../lib/api';
import { createChatController } from '../lib/simChat';
import { isLeaguesOff } from '../lib/simLeagues';
import { simErrorText } from '../lib/simErrorText';

export type { ChatPhase, ChatTermsInfo } from '../lib/simChat';

/** Whether the screen is in front: focused in the navigator and the app is active. Polling runs only then. */
export function useChatActive(): boolean {
  const focused = useIsFocused();
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next) => setAppActive(next === 'active'));
    return () => sub.remove();
  }, []);
  return focused && appActive;
}

/**
 * THE place the username gate is called (web twin: components/SimChatHooks.ts). feat/usernames adds `useRequireUsername()`; when that branch is
 * merged this returns `useRequireUsername()('chat', 'Save and chat')`. Until then everybody passes.
 */
function useChatUsernameGate(): () => Promise<boolean> {
  return useCallback(async () => true, []);
}

/** The whole chat of one league as a hook: lib/simChat.ts createChatController does the work, this only subscribes and tells it when the screen is in front. */
export function useChatStore(leagueId: string) {
  const gate = useChatUsernameGate();
  const controller = useMemo(
    () =>
      createChatController({
        read: (q) => api.getLeagueChat(leagueId, q),
        send: (text, commandId) => api.sendLeagueChat(leagueId, text, commandId),
        markRead: (upTo) => api.markLeagueChatRead(leagueId, upTo),
        setTimer: (fn, ms) => setTimeout(fn, ms),
        clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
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
  };
}
