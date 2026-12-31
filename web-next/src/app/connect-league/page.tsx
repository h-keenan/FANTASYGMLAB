"use client";

import { useEffect } from "react";

import { useAuth } from "@/context/AuthContext";
import { FreeLeagueLimitNote } from "@/components/FreeLeagueLimitNote";
import { LoadingScreen } from "@/components/LoadingScreen";
import { SleeperImportForm } from "@/components/SleeperImportForm";
import type { ConnectPlatformKey } from "@/lib/connectFlow";
import { pathAfterLeagueChosen } from "@/lib/tradeBridge";
import { LANDING_CONNECT_PATH, rememberReturnPath } from "@/lib/landingEntry";
import { useRouter } from "@/lib/useAppRouter";

// coridian_, screenshot of the league switcher: "how do i add leauges" —
// SleeperImportForm (the real "load my Sleeper leagues, pick one, save it"
// flow) already existed and already supports adding a league on top of
// ones a signed-in user already has (api.saveLeague is additive, not a
// replace — AppHeader.tsx's league switcher lists every saved_leagues
// row). It just had no route of its own once a user was already past
// onboarding: "/" auto-redirects anyone with 1+ saved leagues straight to
// their Dashboard/Portfolio before this form ever renders again. This page
// is that missing route, linked from the league switcher's new "+ Add
// another league" row.
/** `?platform=yahoo|espn` opens the connect step for a saved league whose login ended (the shared error state links here). */
function platformFromUrl(): ConnectPlatformKey | null {
  if (typeof window === "undefined") return null;
  const value = new URLSearchParams(window.location.search).get("platform");
  return value === "yahoo" || value === "espn" ? value : null;
}

export default function ConnectLeaguePage() {
  const router = useRouter();
  const { session, loading } = useAuth();

  useEffect(() => {
    if (loading) return;
    if (!session) {
      // P0 UX audit, 2026-10-27: this used to silently drop a signed-out
      // visitor on "/" with no way back to this page once they signed in.
      // The landing is the real sign-in/signup surface; it opens straight on
      // its connect step (LANDING_CONNECT_PATH) rather than the marketing hero. Consumed by LandingAuthIsland's
      // existing-saved-leagues branch (an account that's already past
      // onboarding), never by a brand-new signup still going through the
      // carousel/paywall -- see protectedRouteReturn.ts's own comment.
      rememberReturnPath();
      router.replace(LANDING_CONNECT_PATH);
    }
  }, [loading, session, router]);

  if (loading || !session) {
    return <LoadingScreen label="your leagues" />;
  }

  return (
    <main className="flex-1 flex flex-col items-center px-4 py-12 gap-6">
      <div className="w-full max-w-sm text-center">
        <h1 style={{ font: "var(--font-page-title)" }}>Add a league</h1>
      </div>
      <div className="w-full max-w-sm flex flex-col gap-3">
        <FreeLeagueLimitNote />
        <SleeperImportForm initialPlatform={platformFromUrl()} onLeagueChosen={(leagueId, leagueName) => router.push(pathAfterLeagueChosen(leagueId, leagueName))} />
      </div>
    </main>
  );
}
