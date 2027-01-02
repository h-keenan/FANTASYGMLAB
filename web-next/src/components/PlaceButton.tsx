"use client";

import type { Ref } from "react";

import { ProductTile, productColorVar } from "@/components/ProductTile";
import { Icon } from "@/components/ui/Icon";
import { VALUATION_LENS_OPTIONS, useValuationLens } from "@/context/ValuationLensContext";
import { headerSportEntry } from "@/lib/headerContext.model";
import { placeButton, type Place } from "@/lib/headerPlace";
import { simLeagueInfo } from "@/lib/placeSwitcher";
import { useSwitcherSources } from "@/lib/useSwitcherSources";

/**
 * THE header button: where you are, and the way to somewhere else. A product tile (football, the controller for every Fantasy Sim place,
 * basketball for a basketball league), the name, and a short line that names the product first in its colour ("Football · Dynasty",
 * "Fantasy Sim · Friends"); on the Sim home "Fantasy Sim"; outside any league "Your leagues, Football". One tap opens the switcher
 * (components/PlaceSwitcher.tsx). `compact` is the same tile alone, for detail pages whose header keeps its title.
 * Mobile twin: mobile/src/components/PlaceButton.tsx.
 */
export function PlaceButton({
  place,
  onOpen,
  open = false,
  compact = false,
  sport,
  teams,
  buttonRef,
}: {
  place: Place;
  onOpen: () => void;
  open?: boolean;
  compact?: boolean;
  /** The saved league's sport, when known. */
  sport?: string | null;
  teams?: number | null;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  const leagueId = place.kind === "league" ? place.leagueId : "";
  const { lens } = useValuationLens(leagueId);
  const { sources } = useSwitcherSources(place.kind === "simLeague");
  const sim = place.kind === "simLeague" ? simLeagueInfo(sources, place.id) : null;
  const hasLens = place.kind !== "league" || (headerSportEntry(sport || "football")?.hasLens ?? true);
  const lensLabel = hasLens ? VALUATION_LENS_OPTIONS.find((o) => o.value === lens)?.label ?? "Dynasty" : null;
  const model = placeButton(place, { lensLabel, teams, sport: sport || null, simName: sim?.name ?? null, simKind: sim?.kind ?? null, simCrest: sim?.crest ?? null });
  const crest = <ProductTile product={model.product} />;
  if (compact) {
    return (
      <button ref={buttonRef} type="button" onClick={onOpen} aria-label={model.ariaLabel} aria-haspopup="dialog" aria-expanded={open} className="shell-header-crest" data-testid="place-button-compact">
        {crest}
      </button>
    );
  }
  return (
    <button ref={buttonRef} type="button" onClick={onOpen} aria-haspopup="dialog" aria-expanded={open} aria-label={model.ariaLabel} className="shell-header-identity" data-testid="league-identity">
      {crest}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="shell-header-league narrow-clamp-2 break-words" title={model.title}>
          {model.title}
          {model.line ? null : <> <Icon name="chevron-down" size="sm" /></>}
        </span>
        {model.line ? (
          <span className="text-caption font-bold leading-tight" style={{ color: "var(--color-text-muted)" }}>
            {model.productLabel ? (
              <>
                <span style={{ color: productColorVar(model.product) }} data-testid="place-product">{model.productLabel}</span>
                {model.detail ? ` ·\u00a0${model.detail}` : null}{" "}
              </>
            ) : (
              `${model.detail ?? ""} `
            )}
            {/* Under 360px the line has no room for the arrow, which dropped onto a row of its own; the tile still opens the menu. */}
            <span className="max-[359.98px]:hidden"><Icon name="chevron-down" size="sm" /></span>
          </span>
        ) : null}
      </span>
    </button>
  );
}
