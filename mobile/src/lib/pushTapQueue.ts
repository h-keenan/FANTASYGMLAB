/**
 * Remembers a tapped push notification until the app can actually act on it.
 *
 * A tap can arrive before the navigator exists (cold start: the app was launched BY the tap, and
 * getLastNotificationResponseAsync resolves while RootNavigator still shows the loading screen), while the
 * signed-out stack is mounted, or while first-run onboarding owns the screen. Routing at that moment used to be
 * silently dropped, leaving the user on Home. Here the tap is stored and delivered exactly once, when BOTH the
 * navigator is ready AND the auth/onboarding gate is open. Pure (no react-native imports) so it runs under node --test.
 */

export interface PushTapQueueDeps {
  /** True when navigation.navigate can run (container mounted and ready). */
  isNavigatorReady: () => boolean;
  /** Performs the navigation for a tap payload. */
  route: (data: unknown) => void;
}

export interface PushTapQueue {
  /** A tap arrived (any launch mode). Deduped by id so the listener and the cold-start lookup never double-route. */
  enqueue(data: unknown, id?: string | null): void;
  /** The auth/onboarding gate: true once signed in with onboarding finished. */
  setGateOpen(open: boolean): void;
  /** Try to deliver now (call on navigator ready and whenever the gate changes). */
  flush(): void;
  /** A tap is waiting, or was just delivered and its screen should not be covered by launch popups. */
  isHoldingScreen(): boolean;
  /** The app went to background: launch-time popups may show again on the next foreground. */
  releaseScreen(): void;
  subscribe(listener: () => void): () => void;
}

export function createPushTapQueue(deps: PushTapQueueDeps): PushTapQueue {
  let pending: { data: unknown } | null = null;
  let gateOpen = false;
  let holding = false;
  const handled = new Set<string>();
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());

  function flush() {
    if (!pending || !gateOpen || !deps.isNavigatorReady()) return;
    const { data } = pending;
    pending = null;
    try {
      deps.route(data);
    } catch (err) {
      console.warn('[push] routeNotificationTap failed', err);
    }
    emit();
  }

  return {
    enqueue(data, id) {
      if (id) {
        if (handled.has(id)) return;
        handled.add(id);
      }
      pending = { data };
      holding = true;
      emit();
      flush();
    },
    setGateOpen(open) {
      gateOpen = open;
      flush();
    },
    flush,
    isHoldingScreen: () => holding || pending !== null,
    releaseScreen() {
      if (pending) return; // never release while a tap is still waiting
      if (!holding) return;
      holding = false;
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
