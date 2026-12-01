"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useSearchParams } from "@/lib/useSearchParams";
import { SAMPLE_ACTIVE_EVENT, SAMPLE_SELECT_EVENT, SAMPLE_PATH, demoUsableDestinations, isSamplePath, signedOutSidebarPath } from "@/lib/sampleSidebar";
import { SAMPLE_CONNECT_ROUTE, SAMPLE_CTA_LABEL, SAMPLE_LEAGUE_NAME, SAMPLE_TABS, type SampleTab } from "@/lib/sampleLeague";

import { OverlayPortal } from "@/components/ui/OverlayPortal";
import { useAuth } from "@/context/AuthContext";
import { useHydrated } from "@/lib/useHydrated";
import { useDisplayPreferences } from "@/context/DisplayPreferencesContext";
import { NavProMarker } from "@/components/NavProMarker";
import { NavDestinationGlyph } from "@/components/NavDestinationGlyph";
import { useIsPro } from "@/lib/useIsPro";
import { FOUNDER_DESTINATION, isFounderSession, useNavDestinations, type NavDestination } from "@/lib/navDestinations";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";

/**
 * Desktop-width persistent left nav — coridian_, 2026-10-17: "desktop side
 * menu" (repeated across several messages), and "the explore section with
 * all the pages is redundant with the GM orb and the desktop side menu."
 * GmOrb (the mobile-width floating button + bottom sheet) is hidden at
 * this same `md:` breakpoint, and Dashboard's Explore grid is hidden at it
 * too — this sidebar is the one real desktop nav surface, not an addition
 * alongside the other two. Renders from the exact same destination list
 * GmOrb does (src/lib/navDestinations.ts) so neither surface can drift
 * out of sync with the other about what pages exist.
 */
export function DesktopSidebar() {
  const { session } = useAuth();
  const hydrated = useHydrated();
  const { collegeInterest } = useDisplayPreferences();
  const pathname = usePathname();
  const params = useParams<{ leagueId?: string }>();
  const searchParams = useSearchParams();
  const leagueId = params?.leagueId ? decodeURIComponent(params.leagueId) : null;
  const leagueName = searchParams.get("name") || (leagueId ? UNNAMED_LEAGUE : "");
  const { coreLeagueDestinations, gmToolsDestinations, generalDestinations, accountDestinations } = useNavDestinations(leagueId, leagueName, collegeInterest);
  const showProMarkers = useIsPro() === false;
  const sample = isSamplePath(pathname);
  const [sampleActive, setSampleActive] = useState<SampleTab>("dashboard");
  useEffect(() => {
    if (!sample) return;
    const onActive = (event: Event) => setSampleActive((event as CustomEvent<SampleTab>).detail);
    window.addEventListener(SAMPLE_ACTIVE_EVENT, onActive);
    return () => window.removeEventListener(SAMPLE_ACTIVE_EVENT, onActive);
  }, [sample]);

  // Gate on hydration: the session resolves client-side and can land before this Suspense boundary hydrates (React #418).
  if (!hydrated || (!session && !signedOutSidebarPath(pathname))) return null;
  // Signed out (the sample league and the league-free pages): the demo-usable destinations only, so nothing here needs an account.
  const demoOnly = sample || !session;
  // Founder-only (app_metadata.founder_ops); session is already resolved
  // here so non-founders never see a flash.
  const founderCapable = isFounderSession(session);

  return (
    <OverlayPortal>
    <nav
      className="hidden md:flex md:flex-col md:gap-5 md:overflow-y-auto"
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        bottom: 0,
        width: "15rem",
        padding: "1.25rem 1rem",
        background: "var(--color-surface-secondary)",
        borderRight: "var(--border-width-default) solid var(--color-border)",
        zIndex: 30,
      }}
    >
      <Link href="/" className="flex items-center gap-2 px-1">
        <Image src="/brand-mark.png" alt="" width={24} height={24} className="brand-mark-icon" style={{ objectFit: "contain" }} />
      </Link>

      {sample ? (
        <div className="flex flex-col gap-1" data-testid="sample-sidebar-views">
          <span className="text-xs font-bold uppercase px-1" style={{ color: "var(--color-text-secondary)", letterSpacing: "0.04em" }}>
            {SAMPLE_LEAGUE_NAME}
          </span>
          {SAMPLE_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent(SAMPLE_SELECT_EVENT, { detail: tab.value }))}
              aria-current={sampleActive === tab.value ? "page" : undefined}
              className="flex items-center gap-2.5 px-1 py-2 text-left"
              style={{ background: sampleActive === tab.value ? "var(--color-surface-raised)" : "transparent" }}
            >
              <span className="text-sm font-bold" style={{ color: sampleActive === tab.value ? "var(--color-text-primary)" : "var(--color-text-secondary)" }}>
                {tab.label}
              </span>
            </button>
          ))}
          <Link href={SAMPLE_CONNECT_ROUTE} className="px-1 py-2 text-sm font-bold" style={{ color: "var(--color-accent)" }}>
            {SAMPLE_CTA_LABEL}
          </Link>
        </div>
      ) : leagueId ? (
        <SidebarSection label={leagueName || "League"} destinations={coreLeagueDestinations} pathname={pathname} showPro={showProMarkers} />
      ) : !session ? (
        <Link href={SAMPLE_PATH} className="px-1 py-2 text-sm font-bold" style={{ color: "var(--color-accent)" }}>
          {SAMPLE_LEAGUE_NAME}
        </Link>
      ) : (
        <p className="text-xs px-1" style={{ color: "var(--color-text-muted)" }}>
          Open a league from Home to unlock Players, Waivers, Trade Analyzer, and more.
        </p>
      )}

      {leagueId ? (
        <SidebarSection label="GM Tools" destinations={gmToolsDestinations} pathname={pathname} showPro={showProMarkers} />
      ) : null}

      <SidebarSection label="General" destinations={demoOnly ? demoUsableDestinations(generalDestinations) : generalDestinations} pathname={pathname} showPro={showProMarkers} />

      <SidebarSection label="Account" destinations={demoOnly ? demoUsableDestinations(accountDestinations) : accountDestinations} pathname={pathname} showPro={showProMarkers} />

      {founderCapable ? (
        <SidebarSection label="Founder" destinations={[FOUNDER_DESTINATION]} pathname={pathname} showPro={showProMarkers} />
      ) : null}
    </nav>
    </OverlayPortal>
  );
}

function SidebarSection({
  label,
  destinations,
  pathname,
  showPro = false,
}: {
  label: string;
  destinations: NavDestination[];
  pathname: string | null;
  showPro?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span
        className="text-xs font-bold uppercase px-1"
        style={{ color: "var(--color-text-secondary)", letterSpacing: "0.04em" }}
      >
        {label}
      </span>
      <div className="flex flex-col">
        {destinations.map((destination) => {
          // Strip the ?name=... query before comparing — pathname never
          // carries it, so an exact-string match would always miss.
          const destinationPath = destination.path.split(/[?#]/)[0];
          const active = pathname === destinationPath;
          return (
            <Link
              key={destination.path}
              href={destination.path}
              className="flex items-center gap-2.5 px-1 py-2"
              style={{
                background: active ? "var(--color-surface-raised)" : "transparent",
              }}
            >
              <span className="shrink-0" style={{ color: destination.color }}>
                <NavDestinationGlyph name={destination.glyph} size={18} />
              </span>
              <span
                className="text-sm font-bold truncate"
                style={{ color: active ? "var(--color-text-primary)" : "var(--color-text-secondary)" }}
              >
                {destination.label}
              </span>
              {showPro && destination.pro ? <NavProMarker /> : null}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
