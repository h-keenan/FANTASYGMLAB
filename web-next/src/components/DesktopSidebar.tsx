"use client";

import { shellActiveTab, shellLeagueContext } from "@/lib/shellNav";
import Image from "next/image";
import { BRAND_NAME } from "@/lib/brand";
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
import { topicVar } from "@/lib/destinationAccent";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import { PAGE_TAB_FAMILIES, familyTabsFor, pageTabForSegment } from "@/lib/pageFamilies";
import { isEspnLeagueId } from "@/lib/leaguePlatform";
import { placeBarActive, placeMenuGroup } from "@/lib/headerPlace";
import { menuItemHref } from "@/lib/placeRoutes";
import { usePlace } from "@/lib/usePlace";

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
/** The Sim group's icons: the same ones a real league uses for the same page. */
const SIM_MENU_GLYPH: Record<string, NavDestination["glyph"]> = { leagues: "leagueRankings", gauntlet: "leagueRankings", daily: "matchup", team: "myTeam", players: "players", trades: "tradeHub", chat: "news" };

export function DesktopSidebar() {
  const { session } = useAuth();
  const hydrated = useHydrated();
  const { collegeInterest } = useDisplayPreferences();
  const pathname = usePathname();
  const params = useParams<{ leagueId?: string }>();
  const searchParams = useSearchParams();
  const { leagueId } = shellLeagueContext(params?.leagueId ? decodeURIComponent(params.leagueId) : null, searchParams, UNNAMED_LEAGUE);
  const leagueName = searchParams.get("name") || (leagueId ? UNNAMED_LEAGUE : "");
  const { coreLeagueDestinations, gmToolsDestinations, generalDestinations, accountDestinations } = useNavDestinations(leagueId, leagueName, collegeInterest);
  const showProMarkers = useIsPro() === false;
  // The side menu follows the place like the header button and the bar do: a Sim place adds its own group (lib/headerPlace.ts placeMenuGroup).
  const { place } = usePlace(false);
  const simGroup = placeMenuGroup(place);
  const sample = isSamplePath(pathname);
  const [sampleActive, setSampleActive] = useState<SampleTab>("dashboard");
  useEffect(() => {
    if (!sample) return;
    const onActive = (event: Event) => setSampleActive((event as CustomEvent<SampleTab>).detail);
    window.addEventListener(SAMPLE_ACTIVE_EVENT, onActive);
    return () => window.removeEventListener(SAMPLE_ACTIVE_EVENT, onActive);
  }, [sample]);

  // In a Sim place the Sim group above already has the way home, so "Fantasy Sim" is not listed (and lit) a second time below.
  // Social is its own row under General (not a Sim row): on its page that row is the one lit row and the Sim group lights none.
  const onSocial = Boolean(pathname?.startsWith("/friends")) || pathname === "/community";
  const litSim = simGroup && !onSocial
    ? (simGroup.items.find((i) => menuItemHref(place, i.key).split(/[?#]/)[0] === pathname) ?? simGroup.items.find((i) => i.key === placeBarActive(place)) ?? simGroup.items.find((i) => i.key === "home"))?.key
    : undefined;
  const general = simGroup ? generalDestinations.filter((d) => d.key !== "gm-game") : generalDestinations;

  // From 1024 the page-family tab strips (Trades / Team / League) step aside because this nav owns section navigation. A family
  // tab the sidebar has no entry of its own for (Trade Hub's Finder / Grade a trade / History) is listed under its family's first
  // destination while you are inside that family, so nothing the strip offered is lost.
  const sidebarKeys = new Set([...coreLeagueDestinations, ...gmToolsDestinations].map((d) => d.key));
  const currentFamily = pageTabForSegment(pathname?.split("/")[1])?.family ?? null;
  const familyExtras: Record<string, { label: string; path: string; segment: string }[]> = {};
  if (leagueId && currentFamily) {
    const family = PAGE_TAB_FAMILIES.find((f) => f.key === currentFamily.key);
    const host = family?.tabs.find((t) => sidebarKeys.has(t.segment));
    const missing = (family ? familyTabsFor(family, isEspnLeagueId(leagueId)) : []).filter((t) => !sidebarKeys.has(t.segment));
    if (host && missing.length > 0) {
      familyExtras[host.segment] = missing.map((t) => ({ label: t.label, segment: t.segment, path: `/${t.segment}/${encodeURIComponent(leagueId)}?name=${encodeURIComponent(leagueName)}` }));
    }
  }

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
      aria-label="Main"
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
      <Link href="/" aria-label={`${BRAND_NAME} home`} className="flex items-center gap-2 px-1">
        <Image src="/brand-mark.png" alt="" width={24} height={24} className="brand-mark-icon" style={{ objectFit: "contain" }} />
      </Link>

      {sample ? (
        <div className="flex flex-col gap-1" data-testid="sample-sidebar-views">
          <span className="text-xs font-bold  px-1" style={{ color: "var(--color-text-secondary)", letterSpacing: "0.04em" }}>
            {SAMPLE_LEAGUE_NAME}
          </span>
          {SAMPLE_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent(SAMPLE_SELECT_EVENT, { detail: tab.value }))}
              aria-current={sampleActive === tab.value ? "page" : undefined}
              className="flex items-center gap-2.5 px-1 py-2 text-left"
              style={{ background: sampleActive === tab.value ? "var(--color-accent-soft)" : "transparent", boxShadow: sampleActive === tab.value ? "inset 3px 0 0 var(--color-accent)" : undefined }}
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
        <SidebarSection label={leagueName || "League"} destinations={coreLeagueDestinations} pathname={pathname} showPro={showProMarkers} extras={familyExtras} />
      ) : simGroup ? (
        <SidebarSection
          label={simGroup.label}
          pathname={pathname}
          activeKey={`place-${litSim}`}
          destinations={simGroup.items.map((item) => ({ key: `place-${item.key}`, label: item.label, path: menuItemHref(place, item.key), glyph: SIM_MENU_GLYPH[item.key] ?? "fantasySim", color: topicVar("sim"), subtitle: "" }) as NavDestination)}
        />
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
        <SidebarSection label="GM Tools" destinations={gmToolsDestinations} pathname={pathname} showPro={showProMarkers} extras={familyExtras} />
      ) : null}

      <SidebarSection label="General" destinations={demoOnly ? demoUsableDestinations(general) : general} pathname={pathname} showPro={showProMarkers} />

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
  extras = {},
  activeKey,
}: {
  label: string;
  destinations: NavDestination[];
  pathname: string | null;
  showPro?: boolean;
  /** Family tabs with no destination of their own, by the destination key they hang under. */
  extras?: Record<string, { label: string; path: string; segment: string }[]>;
  /** The one lit row, for a group that knows its own section (a lobby lights Leagues); otherwise the row whose address is open. */
  activeKey?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span
        className="text-xs font-bold  px-1"
        style={{ color: "var(--color-text-secondary)", letterSpacing: "0.04em" }}
      >
        {label}
      </span>
      <div className="flex flex-col">
        {destinations.map((destination) => {
          // Strip the ?name=... query before comparing — pathname never
          // carries it, so an exact-string match would always miss.
          const destinationPath = destination.path.split(/[?#]/)[0];
          // Fantasy Sim's own pages (leagues, lobbies, friends) live at other addresses: its row stays lit on all of them.
          const active = activeKey ? destination.key === activeKey : pathname === destinationPath || (destinationPath === "/gm-game" && shellActiveTab(pathname, false) === "sim");
          const sub = (destination.key ? extras[destination.key] : undefined) ?? [];
          return (
            <div key={destination.path} className="flex flex-col">
              <Link
                href={destination.path}
                aria-current={active ? "page" : undefined}
                className="flex items-center gap-2.5 px-1 py-2"
                style={{
                  background: active ? "var(--color-accent-soft)" : "transparent",
                  boxShadow: active ? "inset 3px 0 0 var(--color-accent)" : undefined,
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
              {sub.map((item) => {
                const subActive = Boolean(pathname?.startsWith(`/${item.segment}/`));
                return (
                  <Link
                    key={item.path}
                    href={item.path}
                    aria-current={subActive ? "page" : undefined}
                    data-testid="sidebar-family-tab"
                    className="flex items-center py-2 pl-9 pr-1"
                    style={{ background: subActive ? "var(--color-accent-soft)" : "transparent", boxShadow: subActive ? "inset 3px 0 0 var(--color-accent)" : undefined }}
                  >
                    <span className="text-sm font-bold truncate" style={{ color: subActive ? "var(--color-text-primary)" : "var(--color-text-secondary)" }}>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
