"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/Button";
import { ErrorState } from "@/components/ErrorState";
import { Input } from "@/components/Input";
import { PlaceCrest } from "@/components/PlaceCrest";
import { PillRow } from "@/components/PillRow";
import { SkeletonBlock } from "@/components/Skeleton";
import { Icon } from "@/components/ui/Icon";
import { ListRow, Surface } from "@/components/ui/kit";
import { Sheet } from "@/components/ui/Sheet";
import { useAuth } from "@/context/AuthContext";
import { VALUATION_LENS_OPTIONS, useValuationLens } from "@/context/ValuationLensContext";
import { placeButton, type Place } from "@/lib/headerPlace";
import { buildSwitcher, type SavedLeagueLite, type SwitcherRow } from "@/lib/placeSwitcher";
import { markOverlayNavigating } from "@/lib/overlayHistory";
import { pathForSwitch } from "@/lib/placeMemoryStore";
import { readPortfolioSnapshot } from "@/lib/portfolioSnapshot";
import { standingsFromSnapshot } from "@/lib/switcherStandings";
import { useSavedLeagues } from "@/lib/useSavedLeagues";
import { useSwitcherSources } from "@/lib/useSwitcherSources";
import { useRouter } from "@/lib/useAppRouter";

/**
 * THE switcher: one list, two groups. Real leagues ("All your leagues", then each league) and Fantasy Sim ("Fantasy Sim home", then your Sim
 * leagues and unfinished solo games). A check marks where you are, a dot marks a league that needs you. A sport row sits on top once there is
 * more than one sport. Search shows from 6 leagues; a failed league read says so and offers Try again; "Add a league", the sample league
 * and the value view for a real league end the list. The rules are in lib/placeSwitcher.ts (twin of the app's PlaceSwitcherSheet).
 *
 * Hosts: `PlaceSwitcherSheet` (phones: the shared Sheet, so Escape, the phone Back button, an outside tap and swipe-down all close it
 * through the overlay manager and never change the page) and `PlaceSwitcherPopover` (computers: a menu under the header button).
 */
function Caption({ children }: { children: ReactNode }) {
  return (
    <span className="text-caption font-extrabold" style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
      {children}
    </span>
  );
}

function Dot() {
  return <span aria-hidden="true" data-testid="place-dot" className="inline-block" style={{ width: 10, height: 10, borderRadius: "50%", background: "var(--color-accent)" }} />;
}

export function PlaceSwitcherBody({ place, onClose }: { place: Place; onClose: () => void }) {
  const router = useRouter();
  const saved = useSavedLeagues(true);
  const { sources, reload: reloadSim } = useSwitcherSources(true);
  const leagueId = place.kind === "league" ? place.leagueId : "";
  const { lens, setLens } = useValuationLens(leagueId);
  const [query, setQuery] = useState("");
  const current = saved.rows.find((r) => r.league_id === leagueId) as (SavedLeagueLite & { sport?: string | null }) | undefined;
  const [sport, setSport] = useState<string | null>(current?.sport ?? null);
  const lensLabel = VALUATION_LENS_OPTIONS.find((o) => o.value === lens)?.label ?? "Dynasty";
  const lensHint = VALUATION_LENS_OPTIONS.find((o) => o.value === lens)?.hint;
  const currentLine = place.kind === "league" ? placeButton(place, { lensLabel }).line : null;
  // Record and place come only from the Your leagues snapshot already on this device (no read of their own); no snapshot, the old lines.
  const userId = useAuth().session?.user?.id ?? "";
  const [openedAt] = useState(() => Date.now());
  const standings = useMemo(() => {
    try {
      return userId ? standingsFromSnapshot(readPortfolioSnapshot(window.localStorage, userId, "Dynasty", openedAt)) : {};
    } catch {
      return {};
    }
  }, [userId, openedAt]);
  const model = buildSwitcher({ place, leagues: saved.rows as SavedLeagueLite[], sources, query, sport: sport ?? current?.sport ?? null, currentLine, standings });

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
  const failed = saved.status === "error";
  const loading = saved.status === "loading" && saved.rows.length === 0;

  return (
    <div className="flex flex-col gap-3" data-testid="place-switcher">
      {model.sports ? (
        <PillRow variant="fill" ariaLabel="Sport" options={model.sports.map((s) => ({ label: s.label, value: s.id }))} active={model.sports.find((s) => s.active)?.id ?? ""} onSelect={(v) => setSport(v)} />
      ) : null}
      {model.showSearch ? <Input type="search" aria-label="Search leagues" placeholder={`Search ${model.leagueCount} leagues`} value={query} onChange={(e) => setQuery(e.target.value)} /> : null}
      <div className="flex flex-col gap-1">
        <Caption>Real leagues</Caption>
        {loading ? (
          <div className="flex flex-col gap-2" aria-busy="true">
            <SkeletonBlock height={52} />
            <SkeletonBlock height={52} />
          </div>
        ) : null}
        {failed ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 text-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="league-switcher-error">
            <span>{model.simFailed ? "Couldn't load your leagues" : "Couldn't load your other leagues"}.</span>
            <Button variant="secondary" size="sm" onClick={() => { saved.reload(); if (model.simFailed) reloadSim(); }}>
              Try again
            </Button>
          </div>
        ) : null}
        <Surface padding="none">{model.real.map(renderRow)}</Surface>
      </div>
      {model.sim.length ? (
        <div className="flex flex-col gap-1">
          <Caption>Fantasy Sim</Caption>
          {model.simFailed && !failed ? <ErrorState compact message="Couldn't load your Fantasy Sim leagues." onRetry={reloadSim} /> : null}
          <Surface padding="none">{model.sim.map(renderRow)}</Surface>
        </div>
      ) : null}
      {model.noMatch ? (
        <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
          Nothing matches &ldquo;{query}&rdquo;.
        </p>
      ) : null}
      <Surface padding="none">
        <div onClick={onClose}>
          <ListRow href="/connect-league" title="Add a league" avatar={<GlyphCircle><Icon name="plus" size="sm" /></GlyphCircle>} />
        </div>
        <div onClick={onClose}>
          <ListRow href="/sample-league" title="Try the sample league" avatar={<GlyphCircle><Icon name="star" size="sm" /></GlyphCircle>} />
        </div>
      </Surface>
      {place.kind === "league" ? (
        <div className="flex flex-col gap-1 pt-1">
          <Caption>Value view</Caption>
          <PillRow variant="fill" ariaLabel="Value view" options={VALUATION_LENS_OPTIONS.map((o) => ({ label: o.label, value: o.value }))} active={lens} onSelect={(v) => setLens(v as typeof lens)} />
          {lensHint ? (
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              {lensHint}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function GlyphCircle({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center text-xs font-extrabold" style={{ width: 36, height: 36, borderRadius: "50%", border: "var(--border-width-default) solid var(--color-border-strong)", color: "var(--color-text-secondary)" }}>
      {children}
    </span>
  );
}

/** Phones: the shared Sheet. */
export function PlaceSwitcherSheet({ open, onClose, place }: { open: boolean; onClose: () => void; place: Place }) {
  return (
    <Sheet open={open} onClose={onClose} title="Your leagues" testId="league-switcher">
      <PlaceSwitcherBody place={place} onClose={onClose} />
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
      className="absolute left-0 top-full flex flex-col gap-3 overflow-y-auto p-3"
      style={{ zIndex: "var(--z-overlay-menu, 60)", width: "24rem", maxWidth: "calc(100vw - 1rem)", maxHeight: "min(36rem, 80vh)", marginTop: 4, background: "var(--color-surface-primary, var(--color-surface-secondary))", border: "var(--border-width-default) solid var(--color-border)", borderRadius: "var(--radius-card, 12px)" }}
    >
      <PlaceSwitcherBody place={place} onClose={onClose} />
    </div>
  );
}
