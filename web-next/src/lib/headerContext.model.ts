// Twin file: web-next/src/lib/headerContext.model.ts and mobile/src/lib/headerContext.model.ts stay byte-identical.
//
// One pure context (sport + mode) feeds the header's identity subline, its static chips and the sport switcher. Adding a sport is a
// HeaderSport edit plus one HEADER_SPORTS entry. A sport with no data gets no entry, so nothing about it can render.
import { headerTemplateFor, type HeaderChip } from "./appHeader.ts";

export type HeaderSport = "football";
export type HeaderMode = "league" | "sim" | "none";
export interface HeaderContext {
  sport: HeaderSport;
  mode: HeaderMode;
}

export interface HeaderSublineInput {
  /** The football valuation lens label ("Dynasty", "Rebuild", "Redraft"), when the caller has one. */
  lensLabel: string;
  /** True once more than one sport has data: the subline then names the sport too. */
  multiSport: boolean;
  /** The league's team count when the caller knows it ("Dynasty, 12 teams"). */
  teams?: number | null;
}

export interface HeaderSportEntry {
  id: string;
  label: string;
  /** Only sports with data count toward the switcher. */
  hasData: boolean;
  /** The identity subline, or null for none. */
  identitySubline: (ctx: HeaderContext, input: HeaderSublineInput) => string | null;
  /** Chips this sport always shows in the ribbon, after the page's own. */
  staticChips: (ctx: HeaderContext) => HeaderChip[];
  /** Present only for sports that have a valuation lens. */
  hasLens: boolean;
  /** Fantasy Sim exists for this sport, so the switcher's Fantasy Sim group shows while it is the chosen sport. Left off means no. */
  hasSim?: boolean;
}

const NO_CHIPS: HeaderChip[] = [];

/** The registry. A test may push a fixture entry and remove it again; every helper reads it at call time. */
export const HEADER_SPORTS: HeaderSportEntry[] = [
  {
    id: "football",
    label: "Football",
    hasData: true,
    hasLens: true,
    hasSim: true,
    identitySubline: (_ctx, { lensLabel, multiSport, teams }) => [multiSport ? "Football" : null, lensLabel, teams ? `${teams} teams` : null].filter(Boolean).join(", "),
    staticChips: () => NO_CHIPS,
  },
];

export const DEFAULT_HEADER_SPORT: HeaderSport = "football";

/**
 * The header context for a route. `leagueSport` is the saved league's sport; a missing value (old rows) is football, never a guess
 * from anything else. A value no registry entry knows also falls back to football, because only registered sports can render.
 */
export function headerContextFor(pathname: string | null | undefined, leagueSport?: string | null): HeaderContext {
  const template = headerTemplateFor(pathname);
  const mode: HeaderMode = template === "sim" ? "sim" : template === "immersive" ? "none" : "league";
  const known = leagueSport ? HEADER_SPORTS.find((s) => s.id === leagueSport) : undefined;
  return { sport: (known?.id ?? DEFAULT_HEADER_SPORT) as HeaderSport, mode };
}

export function headerSportEntry(sport: string): HeaderSportEntry | undefined {
  return HEADER_SPORTS.find((s) => s.id === sport);
}

/** The switcher shows only when more than one sport has data. False with one sport, so nothing renders. */
export function showSportSwitcher(): boolean {
  return HEADER_SPORTS.filter((s) => s.hasData).length > 1;
}

/** The identity subline for this context, or null (no entry, or a sport without a lens). */
export function identitySublineFor(ctx: HeaderContext, lensLabel: string, teams?: number | null): string | null {
  const entry = headerSportEntry(ctx.sport);
  if (!entry) return null;
  return entry.identitySubline(ctx, { lensLabel, multiSport: showSportSwitcher(), teams });
}

export interface SportRowOption {
  id: string;
  label: string;
  active: boolean;
}

/**
 * The switcher's sport row: one option per sport that has data, the chosen one marked. Null with one sport, so nothing about sports
 * is drawn. A chosen sport nobody knows falls back to football.
 */
export function sportRowFor(chosen: string | null | undefined): SportRowOption[] | null {
  if (!showSportSwitcher()) return null;
  const sports = HEADER_SPORTS.filter((s) => s.hasData);
  const active = sports.some((s) => s.id === chosen) ? chosen : DEFAULT_HEADER_SPORT;
  return sports.map((s) => ({ id: s.id, label: s.label, active: s.id === active }));
}

/** Whether a saved league belongs to the chosen sport. A league saved before sports existed (no value) is football. */
export function leagueInSport(leagueSport: string | null | undefined, chosen: string | null | undefined): boolean {
  if (!showSportSwitcher()) return true;
  const mine = headerSportEntry(leagueSport ?? "")?.id ?? DEFAULT_HEADER_SPORT;
  const want = headerSportEntry(chosen ?? "")?.id ?? DEFAULT_HEADER_SPORT;
  return mine === want;
}

/** Whether Fantasy Sim is offered for the chosen sport. */
export function simInSport(chosen: string | null | undefined): boolean {
  return headerSportEntry(chosen || DEFAULT_HEADER_SPORT)?.hasSim === true;
}

/** Whether the lens control applies to this sport. */
export function sportHasLens(ctx: HeaderContext): boolean {
  return headerSportEntry(ctx.sport)?.hasLens ?? false;
}

/** The sport's always-on chips; empty for a sport with no entry. */
export function staticChipsFor(ctx: HeaderContext): HeaderChip[] {
  return headerSportEntry(ctx.sport)?.staticChips(ctx) ?? NO_CHIPS;
}
