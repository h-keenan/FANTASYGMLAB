"use client";

import { useEffect } from "react";

import { trackClientError } from "@/lib/analytics";
import { reportError } from "@/lib/errorReporter";
import { BRAND_NAME } from "@/lib/brand";
import { ErrorCard } from "@/components/ErrorCard";

/**
 * Launch-readiness pass, 2026-10-18: without this, an uncaught render
 * error anywhere in the app fell through to Next.js's default unstyled
 * error screen with zero server-side trace of what broke — the same
 * invisible-failure gap found and fixed in three backend services earlier
 * this session (services/stripe_webhook_service.py, revenuecat_webhook_
 * service.py) and in page.tsx's saved-leagues fetch. console.error here is
 * the same minimum fix: makes the real error visible in whoever's browser
 * hits it, instead of a dead end with no trace anywhere.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("Unhandled app error", error);
    // Team-visible signal: error constructor name + sanitized route only.
    trackClientError("application_error", error);
    reportError(error, { source: "app/error.tsx", digest: error.digest });
  }, [error]);

  // The same card as every other failure (ErrorCard), on the page's own animated background (no solid slab of its own).
  return (
    <main className="flex flex-1 flex-col justify-center px-4 py-8 max-w-3xl w-full mx-auto">
      <ErrorCard
        testId="app-error"
        title="Something went wrong"
        body={`${BRAND_NAME} hit an unexpected problem. It's been logged and your data is safe. Try again, and if it keeps happening, reload the page.`}
        extra={
          error?.digest ? (
            // Raw error.message can leak internals; the digest is an opaque id
            // support can match to server logs.
            <p className="text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="app-error-digest">
              Reference: {error.digest}
            </p>
          ) : null
        }
        actionLabel="Try again"
        onAction={reset}
        help={{ topic: "error_state", detail: error?.digest ?? null }}
      />
    </main>
  );
}
