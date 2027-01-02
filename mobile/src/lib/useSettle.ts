// Twin file: web-next/src/lib/useSettle.ts and mobile/src/lib/useSettle.ts stay identical.
//
// The React side of "the page settles together" (rules in lib/settle.ts). `useSettleGate` is what SettleGate calls; `useSettleSource`
// is what a module calls to say whether its own data has answered. Outside a gate a source does nothing, so a module can always call it.
import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

import { createSettleStore, SETTLE_DEADLINE_MS, settleReady, type SettleStore } from "./settle";

export const SettleContext = createContext<SettleStore | null>(null);

/**
 * Tell the nearest gate whether this module has heard back yet. `answered` is true for data, for "nothing there" and for a failure
 * alike (a failed module shows its own Try again); only "still waiting" holds the page. Call it unconditionally in the module that
 * owns the request.
 */
export function useSettleSource(answered: boolean): void {
  const store = useContext(SettleContext);
  const id = useId();
  // Layout effects: a module that already has its answer reports before the first paint, so a page that is ready at once never shows its skeleton.
  useLayoutEffect(() => {
    store?.report(id, answered);
  }, [store, id, answered]);
  useEffect(
    () => () => {
      store?.drop(id);
    },
    [store, id],
  );
}

/**
 * The gate's state. `settled` latches: once the page has been shown it is never hidden again, so a refetch never brings the skeleton
 * back. `animate` is true only when the skeleton was really on screen, so a page that was ready at once appears with no fade.
 */
export function useSettleGate(ownAnswered: boolean, deadlineMs: number = SETTLE_DEADLINE_MS): { store: SettleStore; settled: boolean; animate: boolean } {
  const [store] = useState(createSettleStore);
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const [timedOut, setTimedOut] = useState(false);
  const [latched, setLatched] = useState(false);
  const [waited, setWaited] = useState(false);

  useLayoutEffect(() => {
    store.open();
  }, [store]);
  useEffect(() => {
    const timer = setTimeout(() => setTimedOut(true), deadlineMs);
    return () => clearTimeout(timer);
  }, [store, deadlineMs]);

  const ready = latched || timedOut || settleReady(snapshot, ownAnswered);
  if (ready && !latched) setLatched(true);
  // Decided one tick after the first paint: the skeleton was really seen, so the reveal fades. A page that was ready by then just appears.
  const readyNow = useRef(ready);
  useLayoutEffect(() => {
    readyNow.current = ready;
  }, [ready]);
  useEffect(() => {
    const tick = setTimeout(() => {
      if (!readyNow.current) setWaited(true);
    }, 0);
    return () => clearTimeout(tick);
  }, []);
  return { store, settled: ready, animate: waited };
}
