"use client";

import { useParams, usePathname } from "next/navigation";

import { UNNAMED_LEAGUE } from "@/lib/leagueName";
import type { Place } from "@/lib/headerPlace";
import { placeForRoute } from "@/lib/placeRoutes";
import { useSavedLeagues } from "@/lib/useSavedLeagues";
import { useSearchParams } from "@/lib/useSearchParams";

/**
 * Where this page is (lib/headerPlace.ts), for the header button, the bottom bar, the side menu and the switcher. A real league's name
 * comes from `?name=`, else from the saved list, else "Your league" (never the raw id).
 */
export function usePlace(loadSaved: boolean): { place: Place; saved: ReturnType<typeof useSavedLeagues> } {
  const pathname = usePathname();
  const params = useParams<{ leagueId?: string }>();
  const searchParams = useSearchParams();
  const paramId = params?.leagueId ? decodeURIComponent(params.leagueId) : null;
  const raw = placeForRoute(pathname, searchParams, paramId);
  const saved = useSavedLeagues(loadSaved && raw.kind === "league");
  const place: Place =
    raw.kind === "league" ? { ...raw, leagueName: raw.leagueName || saved.rows.find((r) => r.league_id === raw.leagueId)?.league_name || UNNAMED_LEAGUE } : raw;
  return { place, saved };
}
