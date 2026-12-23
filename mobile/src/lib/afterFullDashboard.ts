/**
 * The gate for Today's below-the-fold reads (guillotine, waivers, alerts, recap, season odds, sibling-tab prefetch).
 *
 * Today loads in two passes (a light first pass, then the full pass with the trade-idea search, the heaviest read). The side
 * reads used to leave the moment the first pass painted, so they competed with the full pass for the server. They now wait
 * until the full pass has SETTLED (success or error), and a safety timeout opens the gate anyway so the tiles never hang if
 * the full pass stalls. The gate opens exactly once and stays open (a later refetch never closes it).
 *
 * Pure and dependency-free so the web and mobile twins stay byte-identical. Web hook: lib/useAfterFullDashboard.ts. The mobile
 * Today screen uses the same hook against its dashboard query.
 */
export const AFTER_FULL_DASHBOARD_TIMEOUT_MS = 8000;

export type AfterFullGate = {
  /** Start the safety clock (call when the first pass lands). Does nothing once open or disposed, and only starts one clock. */
  arm: () => void;
  /** The full pass finished, by success or by error: open now. */
  settle: () => void;
  /** Stop the clock; `onOpen` never fires afterwards. */
  dispose: () => void;
  isOpen: () => boolean;
};

export type AfterFullGateOptions = {
  timeoutMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
};

export function createAfterFullGate(onOpen: () => void, options: AfterFullGateOptions = {}): AfterFullGate {
  const timeoutMs = options.timeoutMs ?? AFTER_FULL_DASHBOARD_TIMEOUT_MS;
  const setTimer = options.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  let open = false;
  let disposed = false;
  let handle: unknown = null;
  const stopClock = () => {
    if (handle !== null) clearTimer(handle);
    handle = null;
  };
  const openOnce = () => {
    if (open || disposed) return;
    open = true;
    stopClock();
    onOpen();
  };
  return {
    arm: () => {
      if (open || disposed || handle !== null) return;
      handle = setTimer(openOnce, timeoutMs);
    },
    settle: openOnce,
    dispose: () => {
      disposed = true;
      stopClock();
    },
    isOpen: () => open,
  };
}
