"use client";

import Image from "next/image";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import dynamic from "next/dynamic";
import { useEffect, useState, type ReactNode } from "react";

import { PlaceButton } from "@/components/PlaceButton";
import { SHELL_PAGE_INFO_SLOT_ID } from "@/components/PageTitle";
import { headerShowsTitle, headerSlotsFor, headerTemplateFor, ribbonCollapsed, type HeaderChip } from "@/lib/appHeader";
import { useHeaderChips } from "@/lib/headerContext";
import { headerContextFor, headerSportEntry, showSportSwitcher, staticChipsFor } from "@/lib/headerContext.model";
import { PAGE_TITLE_BY_SEGMENT } from "@/lib/navDestinations";
import { SIM_TITLE } from "@/lib/headerPlace";
import { homePathFor } from "@/lib/placeRoutes";
import { shellLeagueContext, shellParent } from "@/lib/shellNav";
import { TERMS } from "@/lib/terms";
import { usePlace } from "@/lib/usePlace";
import { useSearchParams } from "@/lib/useSearchParams";
import { useShellNav } from "@/lib/useShellNav";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";

const CHIP_COLOR: Record<string, string> = {
  accent: "var(--color-accent)",
  success: "var(--color-success)",
  danger: "var(--color-danger)",
  warning: "var(--color-warning)",
  muted: "var(--color-text-secondary)",
};

/**
 * THE phone header (UI pass 7, coridian_ picked direction V2, the context ribbon). Two templates share one component:
 *  - root (a tab page: Today, Team, Trades, League and their tabs, News, Portfolio): the bottom pill already names the page, so the header
 *    does NOT repeat it (rule 1, lib/appHeader.ts). It is league identity: the crest, the league name (wraps, never ellipsized) and the lens,
 *    one tap opens the league switcher sheet; search and the bell; and a ribbon of glanceable chips the page registers (useHeaderContext)
 *    that folds away after 24px of scroll.
 *  - detail (a page nothing else names): back (named for the parent), the page title, the "?" slot, a small crest that opens the switcher,
 *    search and the bell.
 * Phones only; Header hides its own row below 768px when this renders, so there is exactly one header.
 */
// The switcher sheet (with its pill row) is only needed once the button is tapped, so its code loads on first open instead of in
// every route's first-load JS.
export const PlaceSwitcherSheet = dynamic(() => import("@/components/PlaceSwitcher").then((m) => m.PlaceSwitcherSheet), { ssr: false });

export function ShellHeader({ actions }: { actions: ReactNode }) {
  const { barVisible } = useShellNav();
  const pathname = usePathname();
  const params = useParams<{ leagueId?: string }>();
  const searchParams = useSearchParams();
  const chips = useHeaderChips();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [switcherSeen, setSwitcherSeen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const { leagueId, leagueName: paramName } = shellLeagueContext(params?.leagueId ? decodeURIComponent(params.leagueId) : null, searchParams, UNNAMED_LEAGUE);
  const { place, saved } = usePlace(barVisible);

  useEffect(() => {
    if (!barVisible) return;
    let was = false;
    const onScroll = () => {
      const next = ribbonCollapsed(window.scrollY, was);
      if (next !== was) {
        was = next;
        setCollapsed(next);
      }
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [barVisible, pathname]);

  if (!barVisible) return null;
  const segment = (pathname || "").split("/").filter(Boolean)[0] ?? "";
  const title = segment ? PAGE_TITLE_BY_SEGMENT[segment] ?? "" : TERMS.yourLeagues;
  // Social opened from a Fantasy Sim page goes back to that Sim place, which the address carries but a real-league context cannot say.
  const parent = pathname === "/friends" && place.kind !== "all" && place.kind !== "league" ? { label: place.kind === "simLeague" ? "League" : SIM_TITLE, href: homePathFor(place) } : shellParent(pathname, { leagueId, leagueName: paramName });
  const template = headerTemplateFor(pathname);
  const showTitle = headerShowsTitle(pathname);
  const slots = headerSlotsFor(template);
  // One context (sport + mode) feeds the identity subline, the static chips and the sport switcher. Football: no extra chips, no switcher.
  const savedSport = (saved.rows.find((r) => r.league_id === leagueId) as { sport?: string | null } | undefined)?.sport;
  const headerCtx = headerContextFor(pathname, savedSport);
  const staticChips = staticChipsFor(headerCtx);
  const ribbonChips = staticChips.length ? [...chips, ...staticChips] : chips;
  const sportSwitcher = showSportSwitcher();
  const openSwitcher = () => {
    setSwitcherSeen(true);
    setSwitcherOpen(true);
  };
  // Root pages and the Sim home carry the whole button; a detail page keeps its title and gets the crest alone.
  // A shared Sim league shows its own name too: its pages are named by the bar (Home, Team, Players, Trades), so the header needs no title.
  const identity = template === "root" || template === "sim" || place.kind === "simLeague";
  return (
    <header className="shell-header md:hidden" data-testid="shell-header" data-template={template} data-collapsed={collapsed ? "true" : "false"}>
      <div className="shell-header-row">
        {template !== "root" && parent ? (
          <Link href={parent.href} className="shell-header-back" aria-label={`Back to ${parent.label}`}>
            <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m15 18-6-6 6-6" />
            </svg>
            <span className="truncate text-xs font-bold">{parent.label}</span>
          </Link>
        ) : null}
        {identity ? (
          <PlaceButton place={place} open={switcherOpen} onOpen={openSwitcher} sport={savedSport} />
        ) : (
          <>
            {!parent ? (
              <Link href="/" aria-label="FantasyDesk home" className="shell-header-back">
                <Image src="/brand-mark.png" alt="" width={26} height={26} className="brand-mark-icon" style={{ objectFit: "contain" }} />
              </Link>
            ) : null}
            <div className="flex min-w-0 flex-1 items-center">
              <h1 className="min-w-0 shrink break-words text-sm font-extrabold leading-tight" data-testid="shell-title">{title}</h1>
              <span id={SHELL_PAGE_INFO_SLOT_ID} className="inline-flex" />
            </div>
            {slots.crest ? <PlaceButton compact place={place} open={switcherOpen} onOpen={openSwitcher} sport={savedSport} /> : null}
          </>
        )}
        {identity ? (
          <>
            {/* The page's "?" explainer (PageTitle info) still has its slot; the h1 stays for the outline and screen readers. */}
            <span id={SHELL_PAGE_INFO_SLOT_ID} className="inline-flex" />
            {!showTitle && title ? <h1 className="sr-only" data-testid="shell-title">{title}</h1> : null}
          </>
        ) : null}
        {slots.actions ? <div className="flex shrink-0 items-center">{actions}</div> : null}
      </div>
      {template === "root" && (ribbonChips.length > 0 || sportSwitcher) ? <Ribbon chips={ribbonChips} sportLabel={sportSwitcher ? headerSportEntry(headerCtx.sport)?.label ?? null : null} /> : null}
      {switcherOpen || switcherSeen ? <PlaceSwitcherSheet open={switcherOpen} onClose={() => setSwitcherOpen(false)} place={place} /> : null}
    </header>
  );
}

function Ribbon({ chips, sportLabel }: { chips: HeaderChip[]; sportLabel: string | null }) {
  return (
    <div className="shell-header-ribbon" data-testid="header-ribbon" role="group" aria-label="This page at a glance">
      <div className="shell-header-ribbon-inner" tabIndex={0}>
        {sportLabel ? (
          <span className="shell-header-chip" data-testid="sport-switcher" style={{ color: CHIP_COLOR.accent }}>
            {sportLabel}
          </span>
        ) : null}
        {chips.map((chip) => (
          <span key={chip.key} className="shell-header-chip" style={{ color: CHIP_COLOR[chip.tone ?? "muted"] }}>
            {chip.text}
          </span>
        ))}
      </div>
    </div>
  );
}
