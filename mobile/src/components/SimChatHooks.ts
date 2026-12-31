import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useIsFocused } from '@react-navigation/native';

import { useRequireUsername } from '../context/UsernameGateContext';
import { api } from '../lib/api';
import { chatWasRead } from '../lib/friendsCountStore';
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
 * THE place the username gate is called. Before a message is sent the person needs a username: with one the send goes straight on, without one the
 * "Pick a username" popup opens with the button "Save and chat", and closing it sends nothing (the controller hands the text back to the box).
 * Nothing else in the chat calls a username check.
 */
function useChatUsernameGate(): () => Promise<boolean> {
  const requireUsername = useRequireUsername();
  return useCallback(async () => (await requireUsername(() => true, 'Save and chat')).ran, [requireUsername]);
}

/** The whole chat of one league as a hook: lib/simChat.ts createChatController does the work, this only subscribes and tells it when the screen is in front. */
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
    pollNow: () => void controller.poll(),
  };
}
