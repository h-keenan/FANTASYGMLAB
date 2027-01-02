"use client";

import { useEffect } from "react";

import { trackClientError } from "@/lib/analytics";
import { reportError } from "@/lib/errorReporter";
import { Button, ButtonLink } from "@/components/Button";
import { StatusPage } from "@/components/StatusPage";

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

  // The shared status layout (components/StatusPage.tsx), on the page's own animated background: the title, Try again and a way home.
  return (
    <StatusPage
      testId="app-error"
      title="Something went wrong"
      body="This page didn't load. Your data is safe. If it keeps happening, reload the page."
    >
      <Button onClick={reset}>Try again</Button>
      <ButtonLink href="/" variant="secondary">
        Go to the home page
      </ButtonLink>
      {error?.digest ? (
        // Raw error.message can leak internals; the digest is an opaque id support can match to server logs.
        <p className="status-page-ref" data-testid="app-error-digest">
          Reference: {error.digest}
        </p>
      ) : null}
    </StatusPage>
  );
}
