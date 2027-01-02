"use client";

import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import { shellLeagueContext } from "@/lib/shellNav";
import Image from "next/image";
import { OPEN_SEARCH_EVENT } from "@/lib/orbSearch";
import Link from "next/link";
import { usePathname, useParams } from "next/navigation";
import { useSearchParams } from "@/lib/useSearchParams";
import { Suspense, useEffect, useRef, useState, type ComponentProps } from "react";

import { AlertsBell } from "@/components/AlertsDropdown";
import { Button, ButtonLink } from "@/components/Button";
import { TrackedCtaLink } from "@/components/TrackedCtaLink";
import { publicHeaderStartHref, showsPublicHeaderStart } from "@/lib/publicHeaderStart";
import { useAuth } from "@/context/AuthContext";
import { LANDING_SIGNIN_EVENT } from "@/lib/landingSample";
import { BRAND_NAME } from "@/lib/brand";
import { PAGE_TITLE_BY_SEGMENT } from "@/lib/navDestinations";
import { PAGE_INFO_SLOT_ID } from "@/components/PageTitle";
import type { GuestSignOutSheet } from "@/components/GuestSignOutSheet";
import type { PlaceSwitcherPopover } from "@/components/PlaceSwitcher";
import { lazyOverlay } from "@/components/lazyOverlay";
import { Menu } from "@/components/ui/Menu";
import { LANDING_SIGNIN_PATH, rememberReturnPath } from "@/lib/landingEntry";
import { pathOwnsPhoneChrome } from "@/lib/bottomNav";
import { WideHeaderBack } from "@/components/HeaderBack";
import { PlaceButton } from "@/components/PlaceButton";
import { SocialIcon } from "@/components/friends/SocialIcon";
import type { IconName } from "@/lib/iconNames";
import { PlaceTracker } from "@/components/PlaceTracker";
import { ShellHeader } from "@/components/ShellHeader";
import { headerSlotsFor, headerTemplateFor, headerTitleFor } from "@/lib/appHeader";
import { useShellNav } from "@/lib/useShellNav";
import { usePlace } from "@/lib/usePlace";
import { useRouter } from "@/lib/useAppRouter";
import { useBackTrailTracker } from "@/lib/useBackTrail";
import { loadWithRetry, warmChunks, warmNow } from "@/lib/lazyChunk";

// Both only matter after a tap (the wide place menu, the guest sign-out question), so their code (and the sign-in form the second one
// carries) loads on demand instead of in every route's first-load JS. They are fetched when the browser is idle and on touch/hover, so
// the tap opens at once (components/lazyOverlay.tsx says what happens when the download fails).
const loadPlaceSwitcher = loadWithRetry(() => import("@/components/PlaceSwitcher").then((m) => m.PlaceSwitcherPopover));
const loadGuestSheet = loadWithRetry(() => import("@/components/GuestSignOutSheet").then((m) => m.GuestSignOutSheet));
const LazyPlaceSwitcherPopover = lazyOverlay<ComponentProps<typeof PlaceSwitcherPopover>>(loadPlaceSwitcher, (p) => p.onClose());
const LazyGuestSignOutSheet = lazyOverlay<ComponentProps<typeof GuestSignOutSheet>>(loadGuestSheet, (p) => p.onClose());

const LEGAL_LINKS: { pageKey: string; label: string }[] = [
  { pageKey: "about_disclaimer", label: "About / Disclaimer" },
  { pageKey: "terms", label: "Terms of Use" },
  { pageKey: "privacy", label: "Privacy Policy" },
  { pageKey: "subscription_terms", label: "Subscription Terms" },
  { pageKey: "refund", label: "Refunds and Cancellation" },
  { pageKey: "no_affiliation", label: "No-Affiliation Disclaimer" },
];
/** Each legal page's glyph in the Account menu (shared icon set); anything not listed gets the info glyph. */
const LEGAL_ICONS: Record<string, IconName> = { privacy: "lock", subscription_terms: "clock", refund: "swap" };


/**
 * The header button on the wide / signed-out bar: the SAME button and switcher the phone shell uses (PlaceButton, PlaceSwitcher), at the
 * start of the bar to the right of the side menu, opening as a menu below it. It shows on every page that is in a place (a league, the
 * Fantasy Sim, "Your leagues"); immersive pages and signed-out pages have none.
 */
function WidePlaceControl() {
  const { session } = useAuth();
  const { place, saved } = usePlace(true);
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const signedIn = Boolean(session);
  useEffect(() => (signedIn ? warmChunks(loadPlaceSwitcher) : undefined), [signedIn]);
  // A page change closes the menu (the same page never changes by opening or closing it).
  useEffect(() => setOpen(false), [pathname]); // eslint-disable-line react-hooks/set-state-in-effect
  if (!session && place.kind !== "league") return null;
  const savedSport = (saved.rows.find((r) => place.kind === "league" && r.league_id === place.leagueId) as { sport?: string | null } | undefined)?.sport;
  return (
    <div ref={anchor} className="wide-place-control relative min-w-0" data-testid="wide-place-control" onPointerEnter={() => warmNow(loadPlaceSwitcher)} onTouchStart={() => warmNow(loadPlaceSwitcher)}>
      <PlaceButton place={place} open={open} onOpen={() => setOpen((v) => !v)} sport={savedSport} />
      <LazyPlaceSwitcherPopover open={open} onClose={() => setOpen(false)} place={place} anchorRef={anchor} />
    </div>
  );
}

/**
 * coridian_, 2026-10-18: "where it says dashboard and revivalary... I
 * think dashboard should go up into the header... so you can always see
 * what page you're on." Was only ever shown as a page-content <h1>-
 * adjacent label (e.g. DashboardContent.tsx's own "Dashboard" span),
 * which scrolls away with the rest of the page on a long screen. Derives
 * the label from the pathname's first segment against the same
 * destination list the GM orb/sidebar nav already use (PAGE_TITLE_BY_SEGMENT
 * in navDestinations.ts) rather than a second hand-maintained list, so this
 * needs no per-page wiring — it's already correct for every route today
 * and for any future one that reuses an existing path segment.
 */
/** Titles for signed-out public routes that are not league destinations (phone header has no wordmark room). */
const PUBLIC_PAGE_TITLE_BY_SEGMENT: Record<string, string> = {
  "sample-league": "Sample league",
  methodology: "Methodology",
  contact: "Contact",
  support: "Support",
  terms: "Terms",
  privacy: "Privacy",
  refund: "Refunds",
  "start-your-first-league": "First league",
  "dynasty-tools": "Dynasty tools",
  "dynasty-rankings": "Rankings",
  "dynasty-trade-value-chart": "Trade values",
  try: "Try it",
};

function HeaderPageTitle() {
  const pathname = usePathname();
  const { session, loading } = useAuth();
  const segment = (pathname || "").split("/").filter(Boolean)[0] || "";
  const title = PAGE_TITLE_BY_SEGMENT[segment];
  const template = headerTemplateFor(pathname);
  if (!title) {
    // Public pages (no league nav destination) still say where you are, compactly; they own their own <h1>.
    const publicTitle = PUBLIC_PAGE_TITLE_BY_SEGMENT[segment];
    if (!publicTitle || template === "immersive") return null;
    // Signed out on a phone the row holds Log in and Start free, and the page's own <h1> is right below: the small repeat gives way.
    const roomForStart = !session && !loading && showsPublicHeaderStart(pathname);
    return (
      <span className={`flex items-center min-w-0 text-xs font-bold leading-tight break-words${roomForStart ? " max-sm:hidden" : ""}`} style={{ color: "var(--color-text-muted)", letterSpacing: "0.03em" }} data-testid="header-public-title">
        {publicTitle}
      </span>
    );
  }
  // Rule 1 (lib/appHeader.ts): the sidebar / pill names a tab page, so only a page nothing else names shows a visible title; the h1 stays
  // for the outline and screen readers (axe page-has-heading-one). Immersive pages own their heading.
  const visible = template !== "immersive" && headerSlotsFor(template).title && headerTitleFor(title) !== "";
  return (
    <span className="flex items-center min-w-0">
      <h1 className={visible ? "shell-header-title min-w-0 break-words" : "sr-only"}>
        {title}
      </h1>
      {/* Pages portal their "?" explainer here (PageTitle `info`). */}
      <span id={PAGE_INFO_SLOT_ID} className="inline-flex" />
    </span>
  );
}

const ICON_BUTTON_STYLE = {
  color: "var(--color-text-secondary)",
  // The phone header drops the boxes (globals.css .shell-header): three boxed buttons side by side crowded the league name. Same as the app.
  border: "var(--border-width-default) solid var(--header-icon-border, var(--color-border))",
  borderRadius: "var(--radius-control)",
  width: "var(--touch-target-min)",
  height: "var(--touch-target-min)",
} as const;

/**
 * The people icon (Social), search and alerts, level with the page title. Search opens the GM orb's
 * destination and player search (no second search UI); the bell opens an
 * alerts dropdown (AlertsDropdown.tsx) that links to the Alerts section of Today. Alerts only exists inside a league, so the bell is
 * hidden elsewhere. Rendered only when signed in.
 */
export function HeaderIconActions() {
  const { session } = useAuth();
  const pathname = usePathname();
  const params = useParams<{ leagueId?: string }>();
  const searchParams = useSearchParams();
  const { leagueId } = shellLeagueContext(params?.leagueId ? decodeURIComponent(params.leagueId) : null, searchParams, UNNAMED_LEAGUE, pathname);
  if (!session) return null;
  const name = searchParams.get("name");
  const alertsHref = leagueId
    ? `/dashboard/${encodeURIComponent(leagueId)}${name ? `?name=${encodeURIComponent(name)}` : ""}#alerts`
    : null;
  const svg = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  return (
    <>
      <SocialIcon style={ICON_BUTTON_STYLE} />
      <button
        type="button"
        aria-label="Search players and pages"
        onClick={() => window.dispatchEvent(new Event(OPEN_SEARCH_EVENT))}
        className="inline-flex items-center justify-center"
        style={ICON_BUTTON_STYLE}
      >
        <svg {...svg}>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      </button>
      {alertsHref && leagueId ? (
        <AlertsBell key={leagueId} leagueId={leagueId} alertsHref={alertsHref} iconProps={svg} buttonStyle={ICON_BUTTON_STYLE} />
      ) : null}
    </>
  );
}

/**
 * Site-wide persistent top bar — rendered once in layout.tsx, so every
 * route gets it for free (coridian_: "add ... the header", 2026-10-16).
 * League switcher + evaluation lens (2026-10-17: "The header needs to have
 * a league switcher built into it, as well as the evaluation lens similar
 * to how the app is") only render on a league-scoped route — on `/` or
 * `/leagues`/`/news`/etc. there is no league context for either to act
 * on. Real branding (2026-10-17: "The header also needs the branding") is
 * the same brand mark mobile's splash/loading screen and GM orb use
 * (public/brand-mark.png, copied from mobile/assets/splash-icon.png) — not
 * invented fresh here.
 */
export function AppHeader() {
  const { session, isGuest, loading, signOut } = useAuth();
  const [guestLeaving, setGuestLeaving] = useState(false);
  const router = useRouter();
  useBackTrailTracker();
  const pathname = usePathname();
  // Pages with their own phone header + bottom bar (the Fantasy Sim game) hide this one below 768px.
  const ownChrome = Boolean(session) && pathOwnsPhoneChrome(pathname);
  // Phone shell flag (Phase B): the standard ShellHeader replaces this row below 768px.
  const { barVisible } = useShellNav();
  // Immersive pages (landing, onboarding, paywall, connect, live draft) get the minimal bar: brand + account, no league identity / search / bell.
  const slots = headerSlotsFor(headerTemplateFor(pathname));
  const minimal = !slots.identity && !slots.actions;
  useEffect(() => (isGuest ? warmChunks(loadGuestSheet) : undefined), [isGuest]);

  return (
    <>
    <Suspense fallback={null}>
      <PlaceTracker />
    </Suspense>
    {barVisible ? (
      // The wide header is already hidden on phones at this point, so an empty fallback would let the page jump up and back down.
      <Suspense fallback={<div className="shell-header md:hidden" data-testid="shell-header-holding" aria-hidden="true" />}>
        <ShellHeader actions={<HeaderIconActions />} visible />
      </Suspense>
    ) : null}
    <header
      // `data-own-chrome`: a page with its own phone header hides this row on phones; with a saved sign-in (globals.css) it is hidden from the first paint, not once the session answers.
      data-own-chrome={pathOwnsPhoneChrome(pathname) ? "true" : undefined}
      className={`flex flex-col px-2 py-0.5 relative${ownChrome || barVisible ? " max-md:hidden" : ""}`}
      style={{ borderBottom: "var(--border-width-default) solid var(--color-border)" }}
    >
      {/* Signed in, a phone shows this row only until the phone header takes over: one line of the same height, so nothing below it moves. */}
      <div className={`wide-header-row flex items-center justify-between gap-x-1 max-md:min-h-12 ${session ? "max-md:flex-nowrap md:flex-wrap" : "flex-wrap"}`}>
      <div className="flex items-center min-w-0">
        <Suspense fallback={null}>
          <WideHeaderBack />
        </Suspense>
        {minimal ? null : (
          <Suspense fallback={null}>
            <WidePlaceControl />
          </Suspense>
        )}
        <Link href="/" className={`flex items-center gap-2 p-2 -m-2 mr-0 shrink-0${!minimal && session ? " md:hidden" : ""}`} aria-label={`${BRAND_NAME} home`}>
          <Image src="/brand-mark.png" alt="" width={28} height={28} className="brand-mark-icon" style={{ objectFit: "contain" }} />
          <span className="hidden sm:inline text-sm font-extrabold " style={{ color: "var(--color-text-primary)", letterSpacing: "0.03em" }}>
            {BRAND_NAME}
          </span>
        </Link>
        <HeaderPageTitle />
      </div>

      <div className="flex items-center shrink-0 ml-auto">
        {minimal ? null : (
          <Suspense fallback={null}>
            <HeaderIconActions />
          </Suspense>
        )}

        {/* Signed out: a labeled Log in on EVERY public page (the person icon alone was easy to miss). On the landing it opens
            the log in pop-up; elsewhere it goes there with the pop-up open and brings the person back to this page. */}
        {!session && !loading ? (
          pathname === "/" ? (
            <Button
              variant="secondary"
              size="sm"
              className="mr-1"
              data-testid="header-sign-in"
              onClick={() => window.dispatchEvent(new Event(LANDING_SIGNIN_EVENT))}
            >
              Log in
            </Button>
          ) : (
            <ButtonLink variant="secondary" size="sm" className="mr-1" href={LANDING_SIGNIN_PATH} data-testid="header-sign-in" onClick={() => rememberReturnPath()}>
              Log in
            </ButtonLink>
          )
        ) : null}

        {/* One quiet way in on every public page that is not itself the connect flow or the landing (which has its own big button). */}
        {!session && !loading && showsPublicHeaderStart(pathname) ? (
          <TrackedCtaLink href={publicHeaderStartHref()} surface="public_header" destination="connect_league" variant="primary" size="sm" className="mr-1 whitespace-nowrap" data-testid="header-start-free">
            Start free
          </TrackedCtaLink>
        ) : null}

        <Menu
          label="Account"
          testId="account-menu"
          trigger={
            <span className="inline-flex items-center justify-center" style={ICON_BUTTON_STYLE}>
              <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <circle cx="12" cy="8" r="4" />
                <path d="M4 21c0-4 3.5-7 8-7s8 3 8 7" />
              </svg>
            </span>
          }
          items={[
            { key: "methodology", icon: "info" as const, label: "How We Evaluate", href: "/methodology" },
            // Account/Settings (coridian_, 2026-10-19): account chrome, not a feature page, so it lives in this menu.
            ...(session ? [{ key: "account", icon: "settings" as const, label: "Account", href: "/account" }] : []),
            ...LEGAL_LINKS.map((item) => ({ key: item.pageKey, icon: LEGAL_ICONS[item.pageKey] ?? ("info" as const), label: item.label, href: `/legal/${item.pageKey}` })),
            ...(session
              ? [
                  {
                    key: "sign-out",
                    icon: "arrow-right" as const,
                    label: "Sign out",
                    destructive: true,
                    confirm: !isGuest,
                    onSelect: () => {
                      // A guest loses their leagues by signing out, so they get the full question (GuestSignOutSheet).
                      if (isGuest) setGuestLeaving(true);
                      else void signOut().then(() => router.replace("/"));
                    },
                  },
                ]
              : []),
          ]}
        />
      </div>
      </div>
    </header>
    <LazyGuestSignOutSheet open={guestLeaving} onClose={() => setGuestLeaving(false)} onLeave={() => signOut().then(() => router.replace("/"))} />
    </>
  );
}
