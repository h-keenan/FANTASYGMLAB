"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/Button";
import { Input } from "@/components/Input";
import { MenuGrid, MenuHeading, type MenuGridItem } from "@/components/MenuGrid";
import { NavDestinationGlyph } from "@/components/NavDestinationGlyph";
import { PlaceCrest } from "@/components/PlaceCrest";
import { ProductCards } from "@/components/ProductCards";
import { PillRow } from "@/components/PillRow";
import { SkeletonBlock } from "@/components/Skeleton";
import { Icon } from "@/components/ui/Icon";
import { ListRow, Surface } from "@/components/ui/kit";
import { Sheet } from "@/components/ui/Sheet";
import { useAuth } from "@/context/AuthContext";
import { useDisplayPreferences } from "@/context/DisplayPreferencesContext";
import { VALUATION_LENS_OPTIONS, useValuationLens } from "@/context/ValuationLensContext";
import { topicVar } from "@/lib/destinationAccent";
import { placeButton, type Place } from "@/lib/headerPlace";
import { MENU_COPY, acrossCells, buildDeskMenu, buildSimMenu, footProLabel, leagueCells, menuInHeading, menuShowAll, menuSideOf, playItems, productCards, simGridLeague, simLeagueCells, startCells, type MenuSide } from "@/lib/headerMenu";
import { FOUNDER_DESTINATION, isFounderSession, useNavDestinations } from "@/lib/navDestinations";
import { type SavedLeagueLite, type SwitcherRow } from "@/lib/placeSwitcher";
import { OPEN_SEARCH_EVENT } from "@/lib/orbSearch";
import { markOverlayNavigating } from "@/lib/overlayHistory";
import { pathForSwitch } from "@/lib/placeMemoryStore";
import { menuItemHref } from "@/lib/placeRoutes";
import { readPortfolioSnapshot } from "@/lib/portfolioSnapshot";
import { HOME_PATH } from "@/lib/retiredRoutes";
import { SIM_MENU_GLYPH } from "@/lib/simMenuRows";
import { standingsFromSnapshot } from "@/lib/switcherStandings";
import { useIsPro } from "@/lib/useIsPro";
import { useSavedLeagues } from "@/lib/useSavedLeagues";
import { useSimSwitches } from "@/lib/useSimSwitches";
import { useSwitcherSources } from "@/lib/useSwitcherSources";
import { useRouter } from "@/lib/useAppRouter";

/**
 * THE header menu: the one menu the header button opens (rules and lists in lib/headerMenu.ts, twin of the app's PlaceSwitcherSheet). A switch at
 * the top picks FantasyDesk or Fantasy Sim and opens on the side you are in.
 *   FantasyDesk: Your leagues (with Add a league), then All your leagues; inside a real league a grid of that league's pages; the grid of pages
 *   across your leagues; Getting started; the value view. Fantasy Sim: Play, Your Sim leagues (with Start or join a league), and inside a Sim league a
 *   grid of its pages. Both end with Account and Pro.
 * A check marks where you are, a dot marks a league that needs you. Search shows from 6 leagues; with more than 5 leagues the list shows the
 * current one and the next four behind "Show all". Each side says when its own read failed and offers Try again.
 *
 * Hosts: `PlaceSwitcherSheet` (phones: the shared Sheet, so Escape, the phone Back button, an outside tap and swipe-down all close it
 * through the overlay manager and never change the page) and `PlaceSwitcherPopover` (computers: a menu under the header button; the side menu
 * already lists every page there, so the popover leaves the page grids and the Getting started pages out and keeps the switch, leagues, value view and foot).
 */
function Dot() {
  return <span aria-hidden="true" data-testid="place-dot" className="inline-block size-2.5 rounded-full" style={{ background: "var(--color-accent)" }} />;
}

const quietLink = "inline-flex min-h-11 items-center text-body-sm font-bold";

export function PlaceSwitcherBody({ place, onClose, onSearch, variant = "sheet" }: { place: Place; onClose: () => void; /** A solo game searches its own players; every other page opens the one search. */ onSearch?: () => void; variant?: "sheet" | "popover" }) {
  const router = useRouter();
  const { session } = useAuth();
  const { collegeInterest } = useDisplayPreferences();
  const nav = useNavDestinations(place.kind === "league" ? place.leagueId : null, place.kind === "league" ? place.leagueName : "", collegeInterest);
  const isPro = useIsPro();
  const showPro = isPro === false;
  const founder = isFounderSession(session);
  const [side, setSide] = useState<MenuSide>(() => menuSideOf(place));
  const saved = useSavedLeagues(true);
  const { sources, reload: reloadSim } = useSwitcherSources(true);
  // The Sim switches are read for the Sim side and for the Fantasy Sim card's line (Daily is named only when the server has it on).
  const simPlace: Place = menuSideOf(place) === "sim" ? place : { kind: "simHome", page: "home" };
  const simSwitches = useSimSwitches(simPlace);
  const leagueId = place.kind === "league" ? place.leagueId : "";
  const { lens, setLens } = useValuationLens(leagueId);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState(false);
  const current = saved.rows.find((r) => r.league_id === leagueId) as (SavedLeagueLite & { sport?: string | null }) | undefined;
  const [sport, setSport] = useState<string | null>(current?.sport ?? null);
  const lensLabel = VALUATION_LENS_OPTIONS.find((o) => o.value === lens)?.label ?? "Dynasty";
  const lensHint = VALUATION_LENS_OPTIONS.find((o) => o.value === lens)?.hint;
  const currentLine = place.kind === "league" ? placeButton(place, { lensLabel }).detail : null;
  // Record and place come only from the Your leagues snapshot already on this device (no read of their own); no snapshot, the old lines.
  const userId = session?.user?.id ?? "";
  const [openedAt] = useState(() => Date.now());
  const standings = useMemo(() => {
    try {
      return userId ? standingsFromSnapshot(readPortfolioSnapshot(window.localStorage, userId, "Dynasty", openedAt)) : {};
    } catch {
      return {};
    }
  }, [userId, openedAt]);
  const input = { place, leagues: saved.rows as SavedLeagueLite[], sources, query, sport: sport ?? current?.sport ?? null, currentLine, standings };
  const desk = buildDeskMenu({ ...input, expanded });
  const sim = buildSimMenu(input);

  const go = (target: Place, isCurrent: boolean) => {
    if (isCurrent) {
      onClose();
      return;
    }
    // A button, not a link: tell the overlay history a navigation is starting, or closing the sheet walks history Back over it.
    markOverlayNavigating();
    onClose();
    router.push(pathForSwitch(target));
  };
  const renderRow = (r: SwitcherRow) => (
    <ListRow
      key={r.key}
      testId="place-row"
      avatar={<PlaceCrest crest={r.crest} name={r.title} />}
      title={r.title}
      subtitle={r.line ?? undefined}
      trailing={
        r.current ? (
          <span aria-hidden="true" style={{ color: "var(--color-accent)" }}>
            <Icon name="check" size="sm" />
          </span>
        ) : r.dot ? (
          <Dot />
        ) : undefined
      }
      chevron={false}
      ariaLabel={`${r.title}${r.line ? `, ${r.line}` : ""}${r.current ? ", you are here" : ""}${r.dot ? ", needs you" : ""}`}
      onPress={() => go(r.place, r.current)}
    />
  );

  // The grids' cells: a page's own glyph and accent and its address, from the lists the More sheet and the side menu read.
  const general = nav.generalDestinations;
  const leaguePages = [...nav.coreLeagueDestinations, ...nav.gmToolsDestinations];
  const leagueGrid: MenuGridItem[] = leagueCells().flatMap((c) => {
    const d = leaguePages.find((p) => p.key === c.key);
    return d ? [{ key: c.key, label: c.label, name: c.name, href: d.path, glyph: d.glyph, color: d.color, pro: showPro && c.pro }] : [];
  });
  const yourLeaguesDest = general.find((d) => d.path === HOME_PATH);
  const standingTab = yourLeaguesDest?.tabs?.find((t) => t.label === "Standing");
  const acrossGrid: MenuGridItem[] = acrossCells("web").flatMap((c) => {
    if (c.key === "standing") return standingTab ? [{ key: c.key, label: c.label, name: c.name, href: standingTab.path, glyph: "portfolio" as const, color: yourLeaguesDest?.color ?? "var(--color-accent)", pro: showPro && c.pro }] : [];
    const d = c.key === "moves" ? general.find((g) => g.path === "/moves") : c.key === "nfl-games" ? general.find((g) => g.path === "/nfl-games") : general.find((g) => g.key === c.key);
    return d ? [{ key: c.key, label: c.label, name: c.name, href: d.path, glyph: d.glyph, color: d.color, pro: showPro && c.pro }] : [];
  });
  const startGrid: MenuGridItem[] = startCells().flatMap((c) => {
    if (c.key === "sample") return [{ key: c.key, label: c.label, name: c.name, href: "/sample-league", glyph: "games" as const, color: topicVar("help"), pro: false }];
    const d = nav.startDestinations.find((s) => s.label === c.name);
    return d ? [{ key: c.key, label: c.label, name: c.name, href: d.path, glyph: d.glyph, color: d.color, pro: false }] : [];
  });
  const simGridItems = (id: string): MenuGridItem[] =>
    simLeagueCells(simSwitches).map((c) => ({ key: c.key, label: c.label, name: c.name, href: menuItemHref({ kind: "simLeague", id, section: "home" }, c.key), glyph: SIM_MENU_GLYPH[c.key] ?? "home", color: "var(--color-accent)", pro: false }));

  const failed = saved.status === "error";
  const loading = saved.status === "loading" && saved.rows.length === 0;
  const simLoading = sources.leagues.status === "pending" && sources.games.status === "pending";
  const currentLeagueName = desk.leagues.find((r) => r.current)?.title || (place.kind === "league" ? place.leagueName : "") || "this league";
  const simGridId = simGridLeague(place);
  const currentSimName = sim.rows.find((r) => r.current)?.title || "this league";
  const proLabel = footProLabel(isPro);
  const grids = variant === "sheet";

  return (
    <div className="flex flex-col gap-3" data-testid="place-switcher">
      {grids ? (
        <button
          type="button"
          className="glass-input inline-flex w-full items-center gap-2 px-3 text-left text-sm"
          style={{ minHeight: "var(--control-min-height)", color: "var(--color-text-secondary)" }}
          onClick={() => {
            onClose();
            if (onSearch) onSearch();
            else window.dispatchEvent(new Event(OPEN_SEARCH_EVENT));
          }}
          data-testid="menu-search"
        >
          <Icon name="search" size="sm" />
          {onSearch ? MENU_COPY.searchGame : MENU_COPY.search}
        </button>
      ) : null}
      <ProductCards
        cards={productCards(simSwitches)}
        activeKey={side === "sim" ? "sim" : sport ?? current?.sport ?? "football"}
        onChoose={(card) => {
          setSide(card.side);
          if (card.side === "desk") setSport(card.key);
        }}
      />
      {side === "desk" ? (
        <>
          {desk.sports ? (
            <PillRow variant="fill" ariaLabel="Sport" options={desk.sports.map((s) => ({ label: s.label, value: s.id }))} active={desk.sports.find((s) => s.active)?.id ?? ""} onSelect={(v) => setSport(v)} />
          ) : null}
          <div className="flex flex-col gap-1">
            <MenuHeading
              action={
                <Link href="/connect-league" onClick={onClose} className={quietLink} style={{ color: "var(--color-accent)" }}>
                  {MENU_COPY.addLeague}
                </Link>
              }
            >
              {MENU_COPY.yourLeagues}
            </MenuHeading>
            {desk.showSearch ? <Input type="search" aria-label="Search leagues" placeholder={`Search ${desk.leagueCount} leagues`} value={query} onChange={(e) => setQuery(e.target.value)} /> : null}
            {loading ? (
              <div className="flex flex-col gap-2" aria-busy="true">
                <SkeletonBlock height={52} />
                <SkeletonBlock height={52} />
              </div>
            ) : null}
            {failed ? (
              <div role="alert" className="flex flex-wrap items-center gap-2 text-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="league-switcher-error">
                <span>{MENU_COPY.desksFailed}</span>
                <Button variant="secondary" size="sm" onClick={() => saved.reload()}>
                  {MENU_COPY.tryAgain}
                </Button>
              </div>
            ) : null}
            <Surface padding="none">
              {desk.shown.map(renderRow)}
              {desk.hidden > 0 ? <ListRow title={menuShowAll(desk.leagueCount)} chevron={false} avatar={<GlyphCircle><Icon name="chevron-down" size="sm" /></GlyphCircle>} onPress={() => setExpanded(true)} /> : null}
              {renderRow(desk.all)}
            </Surface>
            {desk.noMatch ? (
              <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
                Nothing matches &ldquo;{query}&rdquo;.
              </p>
            ) : null}
          </div>
          {grids && place.kind === "league" && leagueGrid.length ? (
            <div className="flex flex-col gap-1">
              <MenuHeading>{menuInHeading(currentLeagueName)}</MenuHeading>
              <MenuGrid items={leagueGrid} onClose={onClose} label={menuInHeading(currentLeagueName)} />
            </div>
          ) : null}
          {grids ? (
            <div className="flex flex-col gap-1">
              <MenuHeading>{MENU_COPY.acrossLeagues}</MenuHeading>
              <MenuGrid items={acrossGrid} onClose={onClose} label={MENU_COPY.acrossLeagues} />
            </div>
          ) : null}
          {grids ? (
            <div className="flex flex-col gap-1">
              <MenuHeading>{MENU_COPY.gettingStarted}</MenuHeading>
              <MenuGrid items={startGrid} onClose={onClose} label={MENU_COPY.gettingStarted} />
            </div>
          ) : (
            <Link href="/sample-league" onClick={onClose} className={quietLink} style={{ color: "var(--color-accent)" }}>
              {MENU_COPY.trySample}
            </Link>
          )}
          {place.kind === "league" ? (
            <div className="flex flex-col gap-1 pt-1">
              <MenuHeading>{MENU_COPY.valueView}</MenuHeading>
              <PillRow variant="fill" ariaLabel="Value view" options={VALUATION_LENS_OPTIONS.map((o) => ({ label: o.label, value: o.value }))} active={lens} onSelect={(v) => setLens(v as typeof lens)} />
              {lensHint ? (
                <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                  {lensHint}
                </span>
              ) : null}
            </div>
          ) : null}
        </>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <MenuHeading>{MENU_COPY.play}</MenuHeading>
            <Surface padding="none">
              {playItems(simSwitches).map((item) => {
                const home = item.key === "home";
                const isCurrent = home ? sim.home?.current === true : place.kind === "simHome" && place.page === item.key;
                const crest = sim.home?.crest ?? { kind: "simHome" as const, seed: "sim" };
                return (
                  <ListRow
                    key={item.key}
                    testId="place-row"
                    avatar={
                      home ? (
                        <PlaceCrest crest={crest} name={item.label} />
                      ) : (
                        <GlyphCircle>
                          <NavDestinationGlyph name={SIM_MENU_GLYPH[item.key] ?? "fantasySim"} size={18} />
                        </GlyphCircle>
                      )
                    }
                    title={item.label}
                    subtitle={item.line}
                    trailing={
                      isCurrent ? (
                        <span aria-hidden="true" style={{ color: "var(--color-accent)" }}>
                          <Icon name="check" size="sm" />
                        </span>
                      ) : undefined
                    }
                    chevron={false}
                    ariaLabel={`${item.label}, ${item.line}${isCurrent ? ", you are here" : ""}`}
                    onPress={() => {
                      if (isCurrent) return onClose();
                      markOverlayNavigating();
                      onClose();
                      router.push(home ? pathForSwitch({ kind: "simHome", page: "home" }) : menuItemHref({ kind: "simHome", page: item.key }, item.key));
                    }}
                  />
                );
              })}
            </Surface>
          </div>
          <div className="flex flex-col gap-1">
            <MenuHeading
              action={
                <Link href={menuItemHref({ kind: "simHome", page: "leagues" }, "leagues")} onClick={onClose} className={quietLink} style={{ color: "var(--color-accent)" }}>
                  {MENU_COPY.createOrJoin}
                </Link>
              }
            >
              {MENU_COPY.yourSimLeagues}
            </MenuHeading>
            {simLoading ? (
              <div className="flex flex-col gap-2" aria-busy="true">
                <SkeletonBlock height={52} />
              </div>
            ) : null}
            {sim.failed ? (
              <div role="alert" className="flex flex-wrap items-center gap-2 text-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="sim-switcher-error">
                <span>{MENU_COPY.simFailed}</span>
                <Button variant="secondary" size="sm" onClick={reloadSim}>
                  {MENU_COPY.tryAgain}
                </Button>
              </div>
            ) : null}
            {sim.rows.length ? <Surface padding="none">{sim.rows.map(renderRow)}</Surface> : null}
            {!sim.rows.length && !simLoading && !sim.failed ? (
              <Surface padding="none">
                <ListRow
                  avatar={<GlyphCircle><Icon name="plus" size="sm" /></GlyphCircle>}
                  title={MENU_COPY.simEmpty}
                  subtitle={MENU_COPY.simEmptyLine}
                  onPress={() => {
                    markOverlayNavigating();
                    onClose();
                    router.push(menuItemHref({ kind: "simHome", page: "leagues" }, "leagues"));
                  }}
                />
              </Surface>
            ) : null}
          </div>
          {grids && simGridId ? (
            <div className="flex flex-col gap-1">
              <MenuHeading>{menuInHeading(currentSimName)}</MenuHeading>
              <MenuGrid items={simGridItems(simGridId)} onClose={onClose} label={menuInHeading(currentSimName)} />
            </div>
          ) : null}
        </>
      )}
      <div className="flex items-center justify-between gap-2 pt-1" style={{ borderTop: "var(--border-width-default) solid var(--color-border)" }} data-testid="menu-foot">
        <Link href="/account" onClick={onClose} className="inline-flex min-h-11 items-center text-body font-extrabold" style={{ color: "var(--color-text-primary)" }}>
          {MENU_COPY.account}
        </Link>
        {proLabel ? (
          <Link href="/premium" onClick={onClose} className="inline-flex min-h-11 items-center text-body font-extrabold" style={{ color: "var(--color-accent)" }}>
            {proLabel}
          </Link>
        ) : null}
      </div>
      {founder ? (
        <Link href={FOUNDER_DESTINATION.path} onClick={onClose} className={quietLink} style={{ color: "var(--color-text-secondary)" }}>
          {MENU_COPY.founder}
        </Link>
      ) : null}
    </div>
  );
}

function GlyphCircle({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden="true" className="inline-flex size-9 shrink-0 items-center justify-center text-xs font-extrabold" style={{ borderRadius: "50%", border: "var(--border-width-default) solid var(--color-border-strong)", color: "var(--color-text-secondary)" }}>
      {children}
    </span>
  );
}

/** Phones: the shared Sheet. */
export function PlaceSwitcherSheet({ open, onClose, place, onSearch }: { open: boolean; onClose: () => void; place: Place; onSearch?: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title={MENU_COPY.title} testId="league-switcher">
      <PlaceSwitcherBody place={place} onClose={onClose} onSearch={onSearch} />
    </Sheet>
  );
}

/** Computers: a menu below the header button. Escape and an outside click close it; it never touches browser history. */
export function PlaceSwitcherPopover({ open, onClose, place, anchorRef }: { open: boolean; onClose: () => void; place: Place; anchorRef: { current: HTMLElement | null } }) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (panel.current?.contains(t) || anchorRef.current?.contains(t)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        anchorRef.current?.querySelector("button")?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose, anchorRef]);
  if (!open) return null;
  return (
    <div
      ref={panel}
      role="dialog"
      aria-label="Switch league or game"
      data-testid="place-popover"
      className="glass-surface absolute left-0 top-full flex flex-col gap-3 overflow-y-auto p-3"
      style={{ zIndex: "var(--z-overlay-menu, 60)", width: "24rem", maxWidth: "calc(100vw - 1rem)", maxHeight: "min(36rem, 80vh)", marginTop: 4 }}
    >
      <PlaceSwitcherBody place={place} onClose={onClose} variant="popover" />
    </div>
  );
}
