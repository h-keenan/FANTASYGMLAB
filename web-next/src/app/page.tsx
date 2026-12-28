import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { InlineScript } from "@/components/InlineScript";
import { LandingAuthIsland, LandingAuthSlotPlaceholder } from "@/components/LandingAuthIsland";
import { LandingStickyCta } from "@/components/LandingStickyCta";
import {
  LANDING_HERO_CTA_ID,
  LandingBeats,
  LandingConnectStrip,
  LandingFinal,
  LandingHero,
  LandingNewToFantasy,
  LandingPlainTerms,
  LandingSim,
} from "@/components/LandingSections";
import { LoadingScreen } from "@/components/LoadingScreen";
import { ValuesCredit } from "@/components/ValuesCredit";
import { JsonLd } from "@/components/seo/SeoChrome";
import { organizationLd, webSiteLd } from "@/lib/seo/jsonld";
import { LANDING_SHARE_SCRIPT } from "@/lib/landingShare";
import { absoluteUrl, OG_IMAGE } from "@/lib/seo/site";
import { LANDING_PENDING_SCRIPT, LANDING_ROOT_ID } from "@/lib/landingPending";

/**
 * Logged-out landing page. A server component: the hero, the platform
 * buttons render into the static HTML, so crawlers and
 * link previewers that don't run JS (GPTBot, ClaudeBot, PerplexityBot, ...)
 * see what the product is instead of a bare "Loading…" splash. Same
 * pattern as legal/[pageKey] and methodology.
 *
 * Everything auth-dependent (returning-user redirect, sign-in form,
 * onboarding carousel, paywall, ?billing=success, `landing_viewed`
 * analytics) lives in the LandingAuthIsland client component, unchanged.
 *
 * Returning signed-in users still see only the branded LoadingScreen
 * before their auto-redirect, never a flash of this marketing content:
 * LANDING_PENDING_SCRIPT runs inline during HTML parsing (before first
 * paint) and flags the root as pending when a persisted Supabase session
 * is present, which CSS turns into "show the LoadingScreen, hide the
 * marketing view" (see .fd-landing-loader in globals.css). The island
 * then keeps that flag in sync with the real auth result. See
 * lib/landingPending.ts.
 */
const TITLE = "FantasyDesk: roster-aware dynasty trades, waivers and rankings";
const DESCRIPTION =
  "Fantasy football advice for your exact roster. Connect Sleeper, ESPN, Yahoo, Fleaflicker or MyFantasyLeague, or try a sample league with no account.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: absoluteUrl("/") },
  // A page-level openGraph replaces the layout's wholesale, so repeat images.
  openGraph: { title: TITLE, description: DESCRIPTION, url: absoluteUrl("/"), type: "website", siteName: "FantasyDesk", images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [OG_IMAGE.url] },
};

const FOOTER_LINKS = [
  { href: "/start-your-first-league", label: "Start your first league" },
  { href: "/trade-analyzer", label: "Is this trade fair?" },
  { href: "/dynasty-tools", label: "Player rankings" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/refund", label: "Refunds" },
  { href: "/support", label: "Support" },
  { href: "/methodology", label: "Methodology" },
] as const;

export default function LandingPage() {
  return (
    <div id={LANDING_ROOT_ID} className="flex-1 flex flex-col" suppressHydrationWarning>
      <JsonLd data={[organizationLd({ description: DESCRIPTION }), webSiteLd({ description: DESCRIPTION })]} />
      <InlineScript html={LANDING_PENDING_SCRIPT} />
      <InlineScript html={LANDING_SHARE_SCRIPT} />
      <main className="fd-landing-content fd-landing-dark flex-1 flex flex-col items-center px-4 py-4 md:py-8">
        <div className="onboarding-field" aria-hidden="true" />
        <div className="onboarding-sweep" aria-hidden="true" />
        <div className="lp lv2">
          <LandingHero />
          <div className="lp-marketing lv2-flow">
            <LandingConnectStrip />
            <LandingBeats />
            <LandingNewToFantasy />
            <LandingSim />
            <LandingPlainTerms />
            <LandingFinal />
          </div>

          <section id="get-started" aria-label="Connect your league" className="lp-section lp-start">
            {/* useSearchParams() (for ?billing=success) needs a Suspense
                boundary or this page's static prerender fails the build.
                Only the island sits inside it. */}
            <Suspense fallback={<LandingAuthSlotPlaceholder />}>
              <LandingAuthIsland />
            </Suspense>
          </section>

          <footer className="lp-footer">
            <nav aria-label="Footer">
              <ul className="lpx-footer-links">
                {FOOTER_LINKS.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href}>{l.label}</Link>
                  </li>
                ))}
              </ul>
            </nav>
            <ValuesCredit />
          </footer>
        </div>
      </main>
      <LandingStickyCta targetId={LANDING_HERO_CTA_ID} />
      {/* Hidden unless the root is flagged pending (returning user about to
          be redirected). After the marketing content in DOM order so a
          no-JS reader meets the real copy first. */}
      <div className="fd-landing-loader flex-1 flex-col">
        <LoadingScreen label="your leagues" />
      </div>
    </div>
  );
}
