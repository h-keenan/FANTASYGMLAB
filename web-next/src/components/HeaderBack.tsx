"use client";

import Link from "next/link";
import { useParams, usePathname } from "next/navigation";

import { headerTemplateFor } from "@/lib/appHeader";
import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import { SIM_TITLE } from "@/lib/headerPlace";
import { homePathFor } from "@/lib/placeRoutes";
import { shellLeagueContext, shellParent, type ShellContext } from "@/lib/shellNav";
import { useBackLink } from "@/lib/useBackTrail";
import { usePlace } from "@/lib/usePlace";
import { useSearchParams } from "@/lib/useSearchParams";
import { useShellNav } from "@/lib/useShellNav";
import type { Place } from "@/lib/headerPlace";

type Parent = { label: string; href: string };

/** The page's parent, the same for the phone and the wide header. Social opened from a Fantasy Sim page goes back to that Sim place. */
export function headerParentFor(pathname: string | null, place: Place, ctx: ShellContext): Parent | null {
  if (pathname === "/friends" && place.kind !== "all" && place.kind !== "league") return { label: place.kind === "simLeague" ? "League" : SIM_TITLE, href: homePathFor(place) };
  return shellParent(pathname, ctx);
}

/**
 * THE Back control (phone header and wide header): a real link to the parent that steps back to the page the person came from when there
 * is one. `pageTitle` is the title shown right beside it: the same word twice ("Players Players") shows the arrow alone.
 */
export function HeaderBack({ parent, className = "", pageTitle }: { parent: Parent; className?: string; pageTitle?: string }) {
  const back = useBackLink(parent);
  const sameWord = back.label === pageTitle;
  return (
    <Link href={back.href} onClick={back.onClick} className={`shell-header-back${sameWord ? " shell-header-back--arrow" : ""}${className ? ` ${className}` : ""}`} aria-label={back.label === "Back" ? "Back" : `Back to ${back.label}`} data-testid="header-back">
      <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m15 18-6-6 6-6" />
      </svg>
      {sameWord ? null : <span className="shell-header-back-label truncate text-xs font-bold">{back.label}</span>}
    </Link>
  );
}

/** Wide screens (768px and up): the same Back control at the far left of the header, on every page where the phone header shows one. */
export function WideHeaderBack() {
  const { barVisible } = useShellNav();
  const pathname = usePathname();
  const params = useParams<{ leagueId?: string }>();
  const searchParams = useSearchParams();
  const { place } = usePlace(barVisible);
  if (!barVisible || headerTemplateFor(pathname) === "root") return null;
  const ctx = shellLeagueContext(params?.leagueId ? decodeURIComponent(params.leagueId) : null, searchParams, UNNAMED_LEAGUE, pathname);
  const parent = headerParentFor(pathname, place, ctx);
  return parent ? <HeaderBack parent={parent} className="max-md:hidden" /> : null;
}
