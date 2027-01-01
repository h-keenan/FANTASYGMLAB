"use client";

import { useState } from "react";

import { trackFeatureUse } from "@/lib/analytics";
import type { ReferralStatusResponse } from "@/lib/api";
import { SkeletonText } from "@/components/Skeleton";
import { REFERRAL_COUNTED_LABEL, referralHasData, referralProgressCopy, referralRewardCopy } from "@/lib/referralCopy";

/**
 * Account page (2026-10-19) — the referral program's own invite surface.
 * `modules/referrals.py` (a complete per-user invite link, leaguemate-
 * connection tracking, and a capped free-month GM Pro reward) was already
 * fully built, but only ever wired into the legacy Streamlit app — this is
 * its first appearance on web-next. Backed by GET /v1/referrals/my-code;
 * `referral === null && !error` is "still loading", `error` is a failed
 * fetch, and a populated response with `connected_count === 0` is just the
 * normal "share your link" empty state, not a separate layout.
 *
 * Copy-to-clipboard mirrors TradeIdeaCard.tsx's ShareTradeButton — the only
 * other clipboard write in web-next: a real `navigator.clipboard.writeText`
 * call, fail-soft (no Share API fallback needed here, this is a plain copy
 * action) if the browser/permission denies it.
 */
export function ReferralCard({
  referral,
  error,
  onRetry,
}: {
  referral: ReferralStatusResponse | null;
  error: string | null;
  onRetry: () => void;
}) {
  const [copied, setCopied] = useState(false);
  // A loaded answer without a link or reward numbers is not an invite: hide the block rather than print "undefined".
  const hasData = referralHasData(referral);

  const handleCopy = async () => {
    if (!referral?.link) return;
    try {
      await navigator.clipboard.writeText(referral.link);
      setCopied(true);
      // `referral_sent` is already in the canonical taxonomy
      // (modules.launch_analytics.TRACKED_EVENTS) and paired server-side
      // with `referral_connected` (modules/referrals.py) -- this invite
      // action itself was never tracked (Founder Analytics audit, 2026-10).
      trackFeatureUse("referral_sent", { dedupe: false, props: { source_surface: "account" } });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard permission in this browser -- nothing more to do.
    }
  };

  if (referral && !error && !hasData) return null;

  return (
    <section className="glass-surface p-4 flex flex-col gap-3" aria-labelledby="account-referral-heading">
      <h2
        id="account-referral-heading"
        className="text-xs font-bold "
        style={{ color: "var(--color-text-muted)", letterSpacing: "0.03em" }}
      >
        Invite friends
      </h2>

      {error ? (
        <>
          <p role="alert" className="text-xs" style={{ color: "var(--color-warning)" }}>
            {error}
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="px-4 py-2 text-sm font-bold self-start min-h-[var(--touch-target-min)]"
            style={{ border: "var(--border-width-default) solid var(--color-border)", color: "var(--color-text-secondary)" }}
          >
            Try again
          </button>
        </>
      ) : !referral ? (
        <SkeletonText label="your invite link" lines={2} />
      ) : (
        <>
          <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
            {referralRewardCopy(referral)}
          </p>

          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={referral.link}
              aria-label="Your referral link"
              className="flex-1 min-w-0 px-3 py-2 text-sm min-h-[var(--touch-target-min)]"
              style={{
                border: "var(--border-width-default) solid var(--color-border)",
                background: "transparent",
                color: "var(--color-text-primary)",
              }}
              onFocus={(event) => event.currentTarget.select()}
            />
            <button
              type="button"
              onClick={handleCopy}
              className="shrink-0 px-4 py-2 text-sm font-bold"
              style={{ minHeight: "var(--touch-target-min)", border: "var(--border-width-default) solid var(--color-border)", color: "var(--color-text-secondary)" }}
            >
              {copied ? "Copied!" : "Copy link"}
            </button>
          </div>

          <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
            {referralProgressCopy(referral)}
          </p>

          <dl className="flex flex-col gap-2 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt style={{ color: "var(--color-text-secondary)" }}>{REFERRAL_COUNTED_LABEL}</dt>
              <dd className="font-semibold">
                {referral.connected_count === 0 ? "None yet, share your link" : referral.connected_count}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt style={{ color: "var(--color-text-secondary)" }}>Free months earned</dt>
              <dd className="font-semibold">
                {referral.comp_months_granted} / {referral.max_comp_months}
              </dd>
            </div>
            {referral.comp_is_active ? (
              <div className="flex items-center justify-between gap-3">
                <dt style={{ color: "var(--color-text-secondary)" }}>Reward status</dt>
                <dd className="font-semibold" style={{ color: "var(--color-success)" }}>
                  Active{referral.comp_until ? ` through ${new Date(referral.comp_until).toLocaleDateString()}` : ""}
                </dd>
              </div>
            ) : null}
          </dl>
        </>
      )}
    </section>
  );
}
