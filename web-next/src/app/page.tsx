import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { InlineScript } from "@/components/InlineScript";
import { LandingAuthIsland, LandingAuthSlotPlaceholder } from "@/components/LandingAuthIsland";
import { LandingConnectLink } from "@/components/LandingConnectLink";
import { LandingPlatforms } from "@/components/LandingPlatforms";
import { LoadingScreen } from "@/components/LoadingScreen";
import { ValuesCredit } from "@/components/ValuesCredit";
import { SIM_QUICKSTART_PATH } from "@/lib/connectFlow";
import { LANDING_SHARE_SCRIPT } from "@/lib/landingShare";
import { SAMPLE_ROUTE } from "@/lib/sampleLeague";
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
  "Roster-aware dynasty trades, waivers and a weekly game plan built from your real league. Try a full sample league with no account or card.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: absoluteUrl("/") },
  // A page-level openGraph replaces the layout's wholesale, so repeat images.
  openGraph: { title: TITLE, description: DESCRIPTION, url: absoluteUrl("/"), type: "website", siteName: "FantasyDesk", images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [OG_IMAGE.url] },
};

const SHARE_HEADLINE = "Someone shared a FantasyDesk trade verdict. Get yours for your own league.";

const FOOTER_LINKS = [
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
  { href: "/refund", label: "Refunds" },
  { href: "/support", label: "Support" },
  { href: "/methodology", label: "Methodology" },
] as const;

export default function LandingPage() {
  return (
    <div id={LANDING_ROOT_ID} className="flex-1 flex flex-col" suppressHydrationWarning>
      <InlineScript html={LANDING_PENDING_SCRIPT} />
      <InlineScript html={LANDING_SHARE_SCRIPT} />
      <main className="fd-landing-content fd-landing-dark flex-1 flex flex-col items-center px-4 py-4 md:py-8">
        <div className="onboarding-field" aria-hidden="true" />
        <div className="onboarding-sweep" aria-hidden="true" />
        <div className="lp lpx">
          {/* For utm_campaign=share_card the h1 swaps to the shared-analysis line via a pre-paint flag
              (lib/landingShare.ts); no data is carried in the URL. */}
          <header className="lpx-hero lp-marketing">
            <h1 className="lpx-h1">
              <span className="lp-default-only">Dynasty fantasy football advice from your real roster.</span>
              <span className="lp-share-only">{SHARE_HEADLINE}</span>
            </h1>
            <p className="lpx-brief">
              FantasyDesk reads your Sleeper league and gives you trade, waiver and weekly lineup advice. You can also play a
              simulated league.
            </p>
            <LandingPlatforms />
            <section aria-labelledby="lpx-new-heading" className="lpx-new onboarding-glass">
              <h2 id="lpx-new-heading" className="lpx-new-h">
                New to fantasy? Start here
              </h2>
              <div className="lpx-two">
                <Link href={SIM_QUICKSTART_PATH} className="lpx-opt" data-testid="practice-season-link">
                  <b>Play a practice season</b>
                  <span>Your first simulated season is free</span>
                </Link>
                <div className="lpx-opt lpx-opt-off" aria-disabled="true" role="group" aria-label="Start a real league on Sleeper: short guide coming soon" data-testid="sleeper-guide-soon">
                  <b>Start a real league on Sleeper</b>
                  <span>Short guide, coming soon</span>
                </div>
              </div>
            </section>
            <p className="lpx-sec">
              Already have a Sleeper league?{" "}
              <LandingConnectLink data-testid="landing-connect-link">Connect it</LandingConnectLink>. Or{" "}
              <Link href={SAMPLE_ROUTE} data-testid="sample-league-link">
                look around a sample league
              </Link>
              , no account needed.
            </p>
          </header>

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
      {/* Hidden unless the root is flagged pending (returning user about to
          be redirected). After the marketing content in DOM order so a
          no-JS reader meets the real copy first. */}
      <div className="fd-landing-loader flex-1 flex-col">
        <LoadingScreen label="your leagues" />
      </div>
    </div>
  );
}
