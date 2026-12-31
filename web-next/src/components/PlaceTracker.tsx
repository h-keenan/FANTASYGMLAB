"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { usePlace } from "@/lib/usePlace";
import { rememberPage } from "@/lib/placeMemoryStore";
import { useSearchParams } from "@/lib/useSearchParams";

/**
 * Remembers the page you are on in the place you are in (lib/headerPlace.ts rememberPlacePage), so the header switcher can bring you back
 * to it. Draws nothing. A league's page is remembered with its name so landing on it later reads right straight away.
 */
export function PlaceTracker() {
  const pathname = usePathname();
  const search = useSearchParams();
  const { place } = usePlace(false);
  const query = search.toString();
  useEffect(() => {
    if (!pathname || pathname === "/" || pathname.startsWith("/friends")) return;
    const placeName = place.kind === "league" ? place.leagueName : "";
    const qs = query || (place.kind === "league" && placeName ? `name=${encodeURIComponent(placeName)}` : "");
    rememberPage(place, qs ? `${pathname}?${qs}` : pathname);
    // The place key and the page are the whole input.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, query, place.kind, place.kind === "league" ? place.leagueId : "", place.kind === "simLeague" ? place.id : ""]);
  return null;
}
