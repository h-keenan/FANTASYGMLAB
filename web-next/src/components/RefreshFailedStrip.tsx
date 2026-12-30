"use client";

import { Button } from "@/components/Button";
import { REFRESH_FAILED_RETRY, REFRESH_FAILED_TEXT } from "@/lib/loadState";

/**
 * The one inline "could not refresh, Retry" strip (lib/loadState.ts): shown above data that stays on screen after a failed
 * refresh. A quiet neutral line plus a text Retry, never red, never a replacement for the content. Twin of the app's RefreshFailedStrip.
 */
export function RefreshFailedStrip({ onRetry, text = REFRESH_FAILED_TEXT, testId = "refresh-failed-strip" }: { onRetry: () => void; text?: string; testId?: string }) {
  return (
    <div role="alert" className="flex items-center justify-between gap-2" data-testid={testId}>
      <p className="m-0 min-w-0 flex-1 text-sm" style={{ color: "var(--color-text-secondary)" }}>{text}</p>
      <Button type="button" variant="ghost" size="sm" onClick={onRetry} aria-label={`${REFRESH_FAILED_RETRY}, refresh again`} data-testid={`${testId}-retry`}>
        {REFRESH_FAILED_RETRY}
      </Button>
    </div>
  );
}
