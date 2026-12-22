# Web security headers (web-next)

Set in `web-next/next.config.ts` (static baseline) and `web-next/src/proxy.ts` + `src/lib/csp.ts` (per-request CSP).

| Header | State |
| --- | --- |
| `Strict-Transport-Security` | 2 years, includeSubDomains, preload |
| `X-Frame-Options` | DENY |
| `X-Content-Type-Options` | nosniff |
| `Referrer-Policy` | strict-origin-when-cross-origin |
| `Permissions-Policy` | camera, microphone, geolocation off |
| `X-Powered-By` | removed (`poweredByHeader: false`) |
| `Content-Security-Policy-Report-Only` | **report-only**, not enforcing |

## Why the CSP is still report-only

A production build (`next build --webpack`, `next start`) was rendered at phone width in headless Chrome with a `securitypolicyviolation` listener on: `/`, `/start-your-first-league`, `/connect-league`, `/sample-league`, `/gm-game`, `/dynasty-players/<slug>`, `/pricing`, `/premium`. Result: zero violations on all of them (a deliberately injected cross-origin image and fetch were reported, so the listener works). Signed-in screens, the practice season, and checkout steps could not be rendered without a session.

Flipping to enforcing is not safe yet because of a source that is known statically but not exercised by those pages: embedded Stripe checkout (`components/EmbeddedCheckoutModal.tsx`, `@stripe/stripe-js`). Under the current policy these would be blocked:

- `script-src`: `https://js.stripe.com` (on hash-policy prerendered routes there is no `strict-dynamic`, so the injected script is blocked)
- `frame-src` (falls back to `default-src 'self'`): `https://js.stripe.com`, `https://hooks.stripe.com`, `https://checkout.stripe.com`
- `connect-src`: `https://api.stripe.com`, `https://m.stripe.network`, `https://r.stripe.com`
- `img-src`: Stripe asset hosts if the Payment Element shows them

Also unverified: Sign in with Apple/Google use a full-page redirect (no embedded frame), so they should not need entries; Sentry's ingest host is added only when `NEXT_PUBLIC_SENTRY_DSN` is set.

To enforce: add the Stripe sources above to `buildCsp`, render `/premium` with a test publishable key and open the checkout overlay while watching `securitypolicyviolation`, check signed-in pages, then change `CSP_HEADER_NAME` in `src/lib/csp.ts` to `Content-Security-Policy` (the test in `src/lib/securityHeaders.test.ts` will need updating with it).

## Reports

`POST /api/csp-report` logs a sampled, sanitized line (directive, blocked origin, page path). The body is size-checked (Content-Length, then a capped stream) before it is buffered.
