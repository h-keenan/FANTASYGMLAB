import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { api } from '../lib/api';
import { createDraftFeed, type DraftFeed, type DraftRoom, type FeedStatus } from '../lib/simLeagueDraft';

/** The room reads the page makes: the whole room with a short best-available list (the board makes its own reads for its filters). */
const ROOM_QUERY = 'page=1&page_size=5';

export interface DraftView {
  room: DraftRoom | null;
  offsetMs: number;
  status: FeedStatus;
}

const isActive = () => AppState.currentState === 'active';

/**
 * The live copy of one league's draft room (lib/simLeagueDraft.ts createDraftFeed): one read at a time, only while the app is in front,
 * backing off on errors and reading again at once when the person comes back. Web twin: web-next/src/components/SimLeagueDraftHooks.ts.
 */
export function useDraftRoom(id: string): DraftView & { feed: { current: DraftFeed | null } } {
  const [view, setView] = useState<DraftView>({ room: null, offsetMs: 0, status: { phase: 'loading', problem: null, message: '' } });
  const feedRef = useRef<DraftFeed | null>(null);
  useEffect(() => {
    const feed = createDraftFeed({
      readRoom: () => api.getLeagueDraft(id, ROOM_QUERY),
      readPoll: (since, have) => api.pollLeagueDraft(id, since, have),
      now: () => Date.now(),
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      visible: isActive,
      onChange: (next) => setView({ room: next.room, offsetMs: next.offsetMs, status: next.status }),
    });
    feedRef.current = feed;
    const sub = AppState.addEventListener('change', () => feed.setVisible(isActive()));
    feed.start();
    return () => {
      sub.remove();
      feed.stop();
      if (feedRef.current === feed) feedRef.current = null;
    };
  }, [id]);
  return { ...view, feed: feedRef };
}

/** The device time in ms, ticking every `ms` while the app is in front. The clock itself is worked out from SERVER time (clockSecondsLeft). */
export function useTicker(ms: number, on = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return undefined;
    const tick = () => {
      if (isActive()) setNow(Date.now());
    };
    tick();
    const idle = setInterval(tick, ms);
    const sub = AppState.addEventListener('change', tick);
    return () => {
      clearInterval(idle);
      sub.remove();
    };
  }, [ms, on]);
  return now;
}
