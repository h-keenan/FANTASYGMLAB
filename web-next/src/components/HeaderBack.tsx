"use client";

import { useParams, usePathname } from "next/navigation";

import { RoundLink } from "@/components/ui/RoundButton";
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
 * THE Back control (phone header and wide header): the round Back button (the shared RoundLink, 44px), arrow only. It is a real link to the
 * parent that steps back to the page the person came from when there is one; its accessible name still says where it goes ("Back to Leagues").
 */
export function HeaderBack({ parent, className = "" }: { parent: Parent; className?: string }) {
  const back = useBackLink(parent);
  return <RoundLink href={back.href} onClick={back.onClick} icon="chevron-left" label={back.label === "Back" ? "Back" : `Back to ${back.label}`} className={`shell-header-back${className ? ` ${className}` : ""}`} testId="header-back" />;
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
