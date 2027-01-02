"use client";

import { Suspense, type ReactNode } from "react";
import { usePathname } from "next/navigation";

import { useAuth } from "@/context/AuthContext";
import { EspnUnavailableState } from "@/components/EspnUnavailableState";
import { AppShellBar } from "@/components/AppShellBar";
import { pathOwnsBottomStack } from "@/lib/bottomNav";
import { useSimGameOwnsOrb } from "@/lib/simGameChrome";
import { useShellNav } from "@/lib/useShellNav";
import { espnUnavailableLeagueId } from "@/lib/leaguePlatform";
import { signedOutSidebarPath } from "@/lib/sampleSidebar";

/**
 * coridian_, 2026-10-19, screenshot: "still weird clipping and scaling on
 * the desktop welcome page" — the signed-out landing page rendered with a
 * large empty gap on the left instead of being centered.
 *
 * Root cause: layout.tsx's content wrapper applied `md:pl-60` (the space
 * reserved for DesktopSidebar) unconditionally on every page, but
 * DesktopSidebar itself already returns null for a signed-out visitor
 * (`if (!session) return null`, see that component). The padding and the
 * sidebar's own visibility were two independent checks that could drift —
 * exactly the "two sources of truth" bug class this fixes by reading the
 * same `session` check once, here, so the content can never be padded for
 * a sidebar that isn't actually there.
 *
 * Also the one place ESPN leagues are kept off pages they can't feed yet
 * (lib/leaguePlatform.ts): every league page renders through here, so one
 * check covers all of them instead of a copy per page.
 */
export function AppContentShell({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const pathname = usePathname();
  const espnLeagueId = espnUnavailableLeagueId(pathname);
  const { barVisible } = useShellNav();
  const gameStackShown = useSimGameOwnsOrb();
  return (
    // Phone: every page under a dock (the signed-in pill, the sample league's tabs) pads by the dock's measured height (`dock-clear`);
    // the signed-in pill keeps a 4.5rem floor until the dock has measured itself. A game that owns its own stack pads its own column.
    <div data-auth-ready={loading ? undefined : "true"} className={`app-shell flex flex-col flex-auto ${session ? `md:pl-60 md:pb-0 ${pathOwnsBottomStack(pathname, gameStackShown) ? "" : barVisible ? "dock-clear" : "pb-12"}` : `dock-clear ${signedOutSidebarPath(pathname) ? "md:pl-60" : ""}`}`}>
      {espnLeagueId ? (
        // EspnUnavailableState reads ?name= (useSearchParams), which Next
        // requires to sit under a Suspense boundary.
        <Suspense fallback={null}>
          <EspnUnavailableState leagueId={espnLeagueId} />
        </Suspense>
      ) : (
        children
      )}
      {/* Phone bottom pill (flag-gated): a fixed dock portaled to <body> (ui/BottomDock); the column pads by --bottom-clearance. */}
      <Suspense fallback={null}>
        <AppShellBar />
      </Suspense>
    </div>
  );
}
