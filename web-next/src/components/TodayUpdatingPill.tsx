"use client";

/**
 * Marks Today as the last-known view while the live answer is still on its way (lib/todaySnapshot.ts). A small pill above the
 * bottom navigation: it takes no layout space, so nothing jumps when it goes. When the server could not be reached the view
 * stays and the pill says so, with a retry. Mobile keeps its persisted react-query cache and has no equivalent marker.
 */
import { OFFLINE_ACTIONS_PAUSED_TEXT } from "@/lib/offlineToday";
import { useOnline } from "@/lib/useOnline";

export function TodayUpdatingPill({ failed, onRetry }: { failed: boolean; onRetry: () => void }) {
  const online = useOnline();
  const className =
    "fixed left-1/2 z-40 -translate-x-1/2 rounded-full px-3 py-1 text-xs font-semibold shadow-sm border-0 flex items-center gap-2 min-h-11";
  const style = {
    bottom: "calc(env(safe-area-inset-bottom, 0px) + 96px)",
    background: "var(--color-surface-primary)",
    color: "var(--color-text-muted)",
    border: "1px solid var(--color-border-subtle, rgba(0,0,0,0.12))",
  } as const;
  if (!online) {
    // Offline the view is the last-known one (the shared OfflineBanner says how old); one short line, and it refreshes itself on reconnect.
    return (
      <div role="status" className={className} style={style} data-testid="today-updating" data-state="offline">
        {OFFLINE_ACTIONS_PAUSED_TEXT}
      </div>
    );
  }
  if (failed) {
    return (
      <button type="button" className={className} style={style} onClick={onRetry} data-testid="today-updating" data-state="failed">
        Could not refresh. Showing your last view. Tap to retry
      </button>
    );
  }
  return (
    <div role="status" aria-live="polite" className={className} style={style} data-testid="today-updating" data-state="updating">
      <span aria-hidden="true" className="inline-block h-2 w-2 rounded-full motion-safe:animate-pulse" style={{ background: "var(--color-accent, currentColor)" }} />
      Updating
    </div>
  );
}
