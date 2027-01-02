"use client";

import { useEffect } from "react";

import { AccentCard } from "@/components/AccentCard";
import { ButtonLink } from "@/components/Button";
import { ToneBadge } from "@/components/ToneBadge";
import { trackUse } from "@/lib/analytics";
import type { PremiumUpsell } from "@/lib/api";
import { paidPreview } from "@/lib/paidPreviews";

// Kickers that are also a nav label: those pages get the page name as the H1.
const NAV_PAGE_KICKERS = new Set(["Draft Center", "College Scouting", "Commissioner", "Live Draft", "Portfolio", "GM Plan", "Trade Finder", "Fantasy Sim"]);

/**
 * The lock/upsell card every Premium-only page shows a Free caller instead
 * of real data: one plain glass card (title left, small gold Pro badge right,
 * the pitch, plain bullet rows with hairline dividers, a full-width Upgrade
 * button, the "Free keeps..." line under it). No gold outline or glow. Mirrors
 * mobile's PremiumLock.
 */
export function PremiumUpsellCard({
  kicker,
  upsell,
  fallbackTitle,
  fallbackBody,
  // GM Plan renders this mid-page, inside its OWN <main> (Protected
  // Players/Watching stay free below it). `bare` drops this component's own
  // <main> wrapper so it composes as a plain section instead of nesting one
  // <main> inside another (invalid HTML). Every other caller omits it.
  bare = false,
  leagueName,
  example,
}: {
  kicker: string;
  upsell: PremiumUpsell | null;
  fallbackTitle: string;
  fallbackBody: string;
  bare?: boolean;
  /** Names the person's own league in the preview bullets. */
  leagueName?: string;
  /** One real fact from the person's own league that the page already has
   * (never invented), shown under the preview bullets. */
  example?: string;
}) {
  const title = upsell?.title ?? fallbackTitle;
  const body = upsell?.body ?? fallbackBody;
  const Wrapper = bare ? "section" : "main";
  // Conversion-by-feature: which locked card was seen and which upsell was
  // tapped, keyed by the kicker (stable per gated surface).
  const gateFeature = kicker.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "premium";
  useEffect(() => {
    trackUse(gateFeature, "gate_seen", { tier: "free" });
  }, [gateFeature]);
  const preview = paidPreview(gateFeature, leagueName);

  // The title sits inside the card, so it is the page's one H1 unless the page already has one (a nav-labelled page keeps the
  // kicker as its H1; a `bare` card sits under the host page's own H1): then it is an H2. It is never drawn twice.
  const navPage = NAV_PAGE_KICKERS.has(kicker);
  const TitleTag = bare || navPage ? "h2" : "h1";

  return (
    <Wrapper className={bare ? "flex flex-col gap-4" : "flex-1 flex flex-col gap-4 px-4 py-8 max-w-3xl w-full mx-auto"}>
      {bare ? (
        <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {kicker}
        </span>
      ) : (
        <header className="flex flex-col gap-1">
          {leagueName ? (
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              {leagueName}
            </span>
          ) : null}
          {navPage ? (
            // A whole paid page: the H1 is the page name (the nav label), the pitch is the title in the card.
            <h1 style={{ font: "var(--font-page-title)" }}>{kicker}</h1>
          ) : (
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              {kicker}
            </span>
          )}
        </header>
      )}
      <AccentCard accent="var(--color-premium)" as="div">
        <div className="flex items-start justify-between gap-3">
          <TitleTag className="min-w-0 break-words" style={{ fontSize: "var(--text-title)", fontWeight: 700, lineHeight: 1.25 }}>
            {title}
          </TitleTag>
          <span className="shrink-0 pt-0.5">
            <ToneBadge label="Pro" color="var(--color-premium)" />
          </span>
        </div>
        <p style={{ fontSize: "var(--text-body)", color: "var(--color-text-muted)" }}>{body}</p>
        {preview ? (
          <div className="flex flex-col" data-testid="paid-preview">
            <span className="sr-only">What you get with Pro</span>
            <ul className="flex flex-col text-sm">
              {preview.bullets.map((bullet, i) => (
                <li key={bullet} className="min-w-0 break-words py-3" style={i > 0 ? { borderTop: "1px solid var(--color-border)" } : undefined}>
                  {bullet}
                </li>
              ))}
            </ul>
            {example ? (
              <p className="text-sm font-bold pt-3" style={{ borderTop: "1px solid var(--color-border)" }} data-testid="paid-preview-example">
                {example}
              </p>
            ) : null}
          </div>
        ) : null}
        <ButtonLink href="/premium" variant="primary" fullWidth onClick={() => trackUse(gateFeature, "upsell_tapped", { tier: "free" })}>
          {upsell?.cta || "Upgrade"}
        </ButtonLink>
        {preview?.freeIncludes ? (
          <p className="text-center text-xs" style={{ color: "var(--color-text-muted)" }}>
            {preview.freeIncludes}
          </p>
        ) : null}
      </AccentCard>
    </Wrapper>
  );
}
