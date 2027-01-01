import { SkipLink } from "@/components/SkipLink";
import { LiveAnnouncer } from "@/components/LiveAnnouncer";
import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import "./globals.css";

import { AuthProvider } from "@/context/AuthContext";
import { DisplayPreferencesProvider } from "@/context/DisplayPreferencesContext";
import { ExperienceLevelProvider } from "@/context/ExperienceLevelContext";
import { OverlayRuntime } from "@/components/OverlayRuntime";
import { PlayerQuickViewProvider } from "@/context/PlayerQuickViewContext";
import { UsernameGateProvider } from "@/context/UsernameGateContext";
import { ValuationLensProvider } from "@/context/ValuationLensContext";
import { AppContentShell } from "@/components/AppContentShell";
import { LazyDesktopSidebar } from "@/components/DesktopSidebarLazy";
import { OfflineBanner } from "@/components/OfflineBanner";
import { ServerUnreachableGate } from "@/components/ServerUnreachableGate";
import { GmOrb } from "@/components/GmOrb";
import { PasswordRecoveryGate } from "@/components/PasswordRecoveryGate";
import { PrivacyPill } from "@/components/PrivacyMode";
import { AppHeader } from "@/components/AppHeader";
import { RouteAnalytics } from "@/components/RouteAnalytics";
import { DeferredTradeOutcomePrompt } from "@/components/DeferredTradeOutcomePrompt";
import { PushKeepPrompt } from "@/components/PushKeepPrompt";
import { BRAND_NAME } from "@/lib/brand";
import { OG_IMAGE } from "@/lib/seo/site";
import { BootScripts } from "@/components/BootScripts";

// Share previews (Discord, X, iMessage): a static 1200x630 branded card
// (public/og-image.png) with the large-image Twitter card; see OG_IMAGE.
const DESCRIPTION = "Dynasty fantasy football GM assistant. Real recommendations across your Trade Hub, Waivers, and Today. Not raw data you have to interpret yourself.";

export const metadata: Metadata = {
  title: BRAND_NAME,
  description: DESCRIPTION,
  // Google Search Console ownership tags (public values). One per domain:
  // fantasygmlab.com / app.fantasygmlab.com and fantasydesk.app.
  verification: {
    google: [
      "fBEGsZjztT-g7yKvi-kNsNKzAKi39LtQ36UcqYe51iE",
      "p9D15VjX8Pr_DqegZr_0Db6n9mb4X3BLGpXSpTmm2Rc",
    ],
  },
  openGraph: {
    title: BRAND_NAME,
    description: DESCRIPTION,
    siteName: BRAND_NAME,
    type: "website",
    images: [OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: BRAND_NAME,
    description: DESCRIPTION,
    images: [OG_IMAGE.url],
  },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    // suppressHydrationWarning: the boot script below may set data-theme on
    // <html> (a forced Day/Night choice) before React hydrates.
    <html lang="en" className="antialiased" suppressHydrationWarning>
      <head>
        {/* Preconnects + THEME_BOOT_SCRIPT + early-fetch script (see components/BootScripts.tsx) (hashed by the CSP, so no nonce is read here). */}
        <BootScripts />
      </head>
      <body className="min-h-dvh flex flex-col">
        <SkipLink />
        <LiveAnnouncer />
        {/* coridian_, 2026-10-18: "Add that moving background from signup
            to be throughout the app" — same animated texture the landing
            page/onboarding carousel use, fixed behind every page via CSS
            (see .app-background-field/.app-background-sweep in
            globals.css) rather than wrapping every page's own markup. */}
        <div className="app-background-aurora app-background-aurora--top" aria-hidden="true" />
        <div className="app-background-aurora app-background-aurora--mid" aria-hidden="true" />
        <div className="app-background-aurora app-background-aurora--low" aria-hidden="true" />
        <div className="app-background-field" aria-hidden="true" />
        <div className="app-background-sweep" aria-hidden="true" />
        <RouteAnalytics />
        <OfflineBanner />
        <ServerUnreachableGate />
        <AuthProvider>
          <ExperienceLevelProvider>
            <DisplayPreferencesProvider>
            <ValuationLensProvider>
              <OverlayRuntime />
              <PlayerQuickViewProvider>
              <UsernameGateProvider>
                {/* Desktop-width persistent left nav (coridian_, 2026-10-17:
                    "desktop side menu") — fixed-position, so it sits outside
                    this flex flow; AppContentShell pushes the real content
                    clear of it via md:pl-60 instead, but only when the
                    sidebar is actually showing (signed-in) — see that
                    component's own doc comment. */}
                <Suspense fallback={null}>
                  <LazyDesktopSidebar />
                </Suspense>
                <AppContentShell>
                  {/* Header handles its own internal Suspense boundary now
                      (just around its league-aware sub-piece), so the brand
                      mark/wordmark render synchronously on every page instead
                      of waiting on hydration — a real new-user-UX-audit finding,
                      2026-10-17 (the header was invisible in the server-rendered
                      HTML of every single page). GmOrb still needs its own
                      Suspense wrap for useSearchParams — this app's static pages
                      (/, /news, /portfolio, ...) would otherwise fail to
                      prerender — but a floating button popping in a beat after
                      first paint is far less noticeable than a missing header. */}
                  <AppHeader />
                  {children}
                </AppContentShell>
                <Suspense fallback={null}>
                  <GmOrb />
                </Suspense>
                {/* "Did this trade happen?" follow-up, mounted once at the root
                    like mobile's RootNavigator does. Decides for itself
                    whether to show; see that component's doc comment. */}
                <DeferredTradeOutcomePrompt />
                <PushKeepPrompt />
                <PrivacyPill />
                <PasswordRecoveryGate />
              </UsernameGateProvider>
              </PlayerQuickViewProvider>
            </ValuationLensProvider>
            </DisplayPreferencesProvider>
          </ExperienceLevelProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
