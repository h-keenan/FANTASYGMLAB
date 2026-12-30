"use client";

import { useMemo } from "react";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import { EmbeddedCheckout, EmbeddedCheckoutProvider } from "@stripe/react-stripe-js";

import { Sheet } from "@/components/ui/Sheet";

/**
 * Zach, 2026-10-19: "We need to try to embed stripe so theres not a
 * million redirectes" — mounts Stripe's own Checkout UI in an overlay on
 * top of this app instead of redirecting the whole browser to
 * checkout.stripe.com and back. Apple Pay shows up inside it only once
 * the domain is registered with Stripe (docs/apple-pay-domain-setup.md;
 * the association file is served from public/.well-known). Card entry and payment processing stay
 * entirely inside Stripe's own iframe; this app still never touches card
 * details, same contract as the hosted flow it's replacing.
 *
 * `publishableKey` comes from the backend (GET /v1/billing/plans), not a
 * NEXT_PUBLIC_ build-time env var — web-next isn't deployed on Render
 * (confirmed with Zach, 2026-10-19), so there's no build pipeline to bake
 * it into; it's intentionally public/safe to ship to the client either
 * way (unlike the secret key services/mobile_api_service.py uses).
 */
const stripePromiseCache = new Map<string, Promise<Stripe | null>>();

function stripePromiseFor(publishableKey: string): Promise<Stripe | null> | null {
  if (!publishableKey) return null;
  // Memoized by key (not module scope) so a dev hot-reload or a key
  // rotation never leaves a stale Stripe.js instance half-initialized,
  // while still never re-creating it on every render for the same key.
  let cached = stripePromiseCache.get(publishableKey);
  if (!cached) {
    cached = loadStripe(publishableKey);
    stripePromiseCache.set(publishableKey, cached);
  }
  return cached;
}

/**
 * The checkout pop-up is the shared Sheet (ui/Sheet): a named modal dialog, focus moved in and trapped, Escape / backdrop /
 * swipe-down / browser back close it, focus returns to the Subscribe button, scroll is locked, and the close button has the
 * full touch size. Stripe's own iframe sits inside it; nothing about what is charged or how Stripe is called lives here.
 */
export function EmbeddedCheckoutModal({
  clientSecret,
  publishableKey,
  onClose,
}: {
  clientSecret: string;
  publishableKey: string;
  onClose: () => void;
}) {
  const stripePromise = useMemo(() => stripePromiseFor(publishableKey), [publishableKey]);
  return (
    <Sheet open onClose={onClose} title="Checkout" size="md" testId="embedded-checkout">
      {stripePromise ? (
        <EmbeddedCheckoutProvider stripe={stripePromise} options={{ clientSecret }}>
          <EmbeddedCheckout />
        </EmbeddedCheckoutProvider>
      ) : (
        <p className="text-sm p-4" style={{ color: "var(--color-warning)" }}>
          Checkout isn&apos;t configured in this environment.
        </p>
      )}
    </Sheet>
  );
}
