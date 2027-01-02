"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

import { PillMorph } from "@/components/ui/PillMorph";
import { Sheet } from "@/components/ui/Sheet";
import { isSelectionAction, simAdvanceChip, simFooterTabs, simPillPlan, type PillContext, type PillContextAction } from "@/lib/bottomNav";
import type { SimTab } from "@/lib/simGameFlow";
import { shortPlayerName } from "@/lib/playerNameDisplay";
import { usePillState } from "@/lib/useBottomPillContext";
import { Button, ButtonLink } from "@/components/Button";
import { SimGlyph } from "@/components/SimGlyph";
import { TabGlyph } from "@/components/TabGlyph";
import type { SimCtx } from "@/components/SimGameParts";
import { useSimAutoSet } from "@/components/useSimAutoSet";
import { api } from "@/lib/api";
import { simAdvanceLabel } from "@/lib/simGame";
import { simAdvanceButtonLabel, simAdvanceState, simAdvanceWhenLineupUnread, simLineupIssues, type SimZeroStarter } from "@/lib/simLayout";

/**
 * The persistent bottom action bar for the in-season tabs: Advance week
 * ("Week 4 -> 5", disabled only when a cut is owed; an empty slot warns and
 * asks to confirm) and a secondary Auto-set pill. On phones it is an Advance-only floating glass pill
 * (.action-pill; Auto-set lives on Home "What to do this week") docked at the bottom of the game's in-flow
 * sticky `.bottom-stack` (one row: icon-only Sim to, the game orb, Advance; no position:fixed); sticky inside the page on desktop. Mobile twin: mobile/src/components/SimActionBar.tsx.
 */
export function SimActionBar({ ctx, paywalled, advancing, onAdvance, onSimTo, onTab, orb, tab }: { ctx: SimCtx; paywalled: boolean; advancing: boolean; onAdvance: () => void; onSimTo?: () => void; onTab?: (tab: SimTab) => void; orb?: ReactNode; /** The lit page (Home / Team / ...): the phone pill lights its tab. */ tab?: string }) {
  const pill = usePillState();
  const { gameId, game } = ctx;
  const [issues, setIssues] = useState<{ empty: string[]; zero: SimZeroStarter[] }>({ empty: [], zero: [] });
  // The latest lineup read failed: that is "not checked", never "no empty slots" (Advance then asks before it plays).
  const [lineupUnread, setLineupUnread] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const auto = useSimAutoSet(ctx);
  const issuesSig = useRef("");

  // Empty starter slots, so Advance can say "Fill 1 empty slot" from any tab.
  useEffect(() => {
    let cancelled = false;
    api
      .getSimLineup(gameId)
      .then((body) => {
        if (cancelled) return;
        setLineupUnread(false);
        const next = simLineupIssues(body.slots ?? [], body.warnings ?? []);
        const sig = JSON.stringify([next.empty, next.zero]);
        setIssues(next);
        // Ask again only when the lineup's problems really changed (a slot was filled). A refetch that finds the same problems (every tick,
        // and the one right after Advance) must not close the confirm or re-render the footer.
        if (sig !== issuesSig.current) setConfirming(false);
        issuesSig.current = sig;
      })
      .catch(() => {
        if (!cancelled) setLineupUnread(true);
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, ctx.tick, game]);

  const baseState = simAdvanceState(game, issues.empty, issues.zero);
  const state = lineupUnread ? simAdvanceWhenLineupUnread(baseState) : baseState;
  const tapAdvance = () => {
    if (state.confirm && !confirming) setConfirming(true);
    else {
      setConfirming(false);
      onAdvance();
    }
  };
  const plan = simPillPlan({ context: pill.barPresent ? pill.ctx : null, simToAvailable: Boolean(onSimTo), paywalled });
  // Phones (concept A): orb | Home / Team / Players / Trades | ONE chip. The chip is the advance control on every page; with lineup
  // problems it is amber ("1 . Set lineup") and opens a confirm sheet (the same guard as the desktop "Advance anyway"). A page's
  // selection submit ("3 selected . Claim") takes the chip and the tabs step aside.
  const issueCount = issues.empty.length + issues.zero.length;
  const chip = simAdvanceChip({ phase: game.phase, week: game.week, issues: state.confirm ? issueCount : 0 });
  const selection = pill.barPresent && isSelectionAction(pill.ctx?.primary) ? pill.ctx?.primary ?? null : null;
  const tapChip = () => {
    if (state.confirm) setSheetOpen(true);
    else onAdvance();
  };
  const primary: PillContextAction = selection ?? (paywalled
    ? { key: "go-pro", label: "Go Pro", href: "/premium", onPress: () => {} }
    : { key: "advance", label: chip.label, tone: chip.warn ? "warning" : undefined, busy: advancing, disabled: state.blocked, onPress: tapChip });
  const phoneSegment: PillContext | null = pill.barPresent
    ? { id: selection ? "sim-selection" : "sim-season", label: "Fantasy Sim pages", tabs: selection ? [] : simFooterTabs({ chipLabel: primary.label }), activeKey: tab ?? "home", onSelect: (key) => onTab?.(key as SimTab), primary }
    : null;
  const lineupText = [
    ...issues.zero.map((z) => `${shortPlayerName(z.name)} (${z.label}) ${z.reason === "bye" ? "is on a bye" : "is out"} and will score 0 this week.`),
    ...(issues.empty.length > 0 ? [`${issues.empty.join(", ")} ${issues.empty.length === 1 ? "is" : "are"} empty and will score 0 unless a healthy bench player fits.`] : []),
    ...(lineupUnread && issues.empty.length + issues.zero.length === 0 ? ["We could not check your lineup for empty slots."] : []),
  ].join(" ");
  const reasonId = "sim-advance-reason";
  // The accessible name starts with the visible text (WCAG 2.5.3), then adds the plain-language detail.
  const advanceText = confirming ? "Advance anyway" : simAdvanceButtonLabel(game);
  return (
    <div className="sim-action-bar action-pill max-md:relative md:sticky md:inset-x-auto md:bottom-4 md:mx-auto md:flex md:w-full md:flex-wrap md:items-center md:justify-between md:gap-4 md:px-4 md:py-2" data-testid="sim-action-bar">
      {confirming && state.confirm && !paywalled ? (
        <div className="sim-advance-confirm px-4 pt-1.5 text-center text-xs font-bold md:basis-full md:p-0 md:text-left md:text-sm" role="alertdialog" aria-label="Confirm advance" data-testid="sim-advance-confirm" style={{ color: "var(--color-warning)" }}>
          <p>{state.confirm}</p>
          {onTab ? (
            <p className="mt-1 flex flex-wrap justify-center gap-x-4 whitespace-nowrap md:justify-start">
              <Button variant="ghost" size="sm" flush onClick={() => { setConfirming(false); onTab("team"); }}>Fill from bench</Button>
              <Button variant="ghost" size="sm" flush onClick={() => { setConfirming(false); onTab("players"); }}>Free agents</Button>
              <Button variant="ghost" size="sm" flush onClick={() => setConfirming(false)}>Cancel</Button>
            </p>
          ) : null}
        </div>
      ) : state.warning && !state.reason && !paywalled ? (
        <p className="max-md:hidden px-4 pt-1.5 text-center text-xs font-bold md:min-w-64 md:flex-1 md:p-0 md:text-left md:text-sm" style={{ color: "var(--color-warning)" }} role="status" data-testid="sim-advance-warning">
          {state.warning}
        </p>
      ) : null}
      {state.reason && !paywalled ? (
        <p id={reasonId} className="px-4 pt-1.5 text-center text-xs font-bold md:min-w-64 md:flex-1 md:p-0 md:text-left md:text-sm" style={{ color: "var(--color-warning)" }} role="status">
          {state.reason}
        </p>
      ) : confirming && state.confirm && !paywalled ? null : state.warning && !paywalled ? null : (
        <p className="hidden text-sm font-bold md:block md:flex-1" style={{ color: "var(--color-text-secondary)" }} data-testid="sim-action-bar-status">
          Week {game.week}{game.phase !== "playoffs" && game.settings?.regular_weeks ? ` of ${game.settings.regular_weeks}` : ""}
          <span aria-hidden="true"> &middot; </span>
          <span style={{ color: auto.optimal ? "var(--color-success)" : undefined }}>{auto.optimal ? "Lineup optimal" : "Lineup can improve"}</span>
        </p>
      )}
      <PillMorph segment={phoneSegment ?? plan.segment} orb={orb}>
      <div className="mx-auto flex max-w-3xl items-center gap-2 max-md:p-0 md:mx-0 md:max-w-none md:flex-none md:flex-wrap md:gap-2 md:p-0">
        {plan.simTo ? (
          <Button variant="secondary" size="sm" className={`min-w-0 shrink-0 max-md:flex-col max-md:gap-0 max-md:self-stretch max-md:px-2${confirming ? " md:hidden" : ""}`} disabled={advancing} onClick={onSimTo} aria-label="Sim to..." data-testid="sim-to-button">
            <SimGlyph name="matchup" size={16} />
            <span className="max-md:text-xs max-md:leading-4 md:ml-1.5">Sim to<span className="max-md:hidden">...</span></span>
          </Button>
        ) : null}
        {plan.inlineAction ? (
          <Button variant="secondary" size="sm" className="pill-inline-action min-w-0 shrink-0 max-md:self-stretch" loading={plan.inlineAction.busy} disabled={plan.inlineAction.disabled} onClick={plan.inlineAction.onPress} aria-label={plan.inlineAction.label} data-testid="pill-inline-action">
            {plan.inlineAction.glyph ? <TabGlyph name={plan.inlineAction.glyph} size={16} /> : null}
            <span className="pill-inline-label ml-1.5">{plan.inlineAction.label}</span>
          </Button>
        ) : null}
        <Button className="shrink-0 whitespace-nowrap max-md:hidden" variant="secondary" size="sm" loading={auto.busy} disabled={auto.optimal || paywalled} onClick={auto.run} aria-label={auto.optimal ? "Lineup is optimal" : "Auto-set best lineup"}>
          <SimGlyph name={auto.optimal ? "check" : "checklist"} size={16} />
          <span className="ml-1.5">{auto.optimal ? "Optimal" : "Auto-set"}</span>
        </Button>
        {paywalled ? (
          <ButtonLink href="/premium" variant="primary" size="sm">Go Pro to continue</ButtonLink>
        ) : (
          <Button className="min-w-0 whitespace-nowrap max-md:flex-1 max-md:self-stretch" loading={advancing} disabled={state.blocked} onClick={tapAdvance} aria-label={`${advanceText}. ${simAdvanceLabel(game)}`} aria-describedby={state.reason ? reasonId : undefined}>
            {advanceText}
          </Button>
        )}
      </div>
      </PillMorph>
      <Sheet open={sheetOpen} onClose={() => setSheetOpen(false)} title="Set your lineup first?" description={lineupText}>
        <div className="flex flex-col gap-2" data-testid="sim-lineup-confirm">
          <Button fullWidth loading={auto.busy} onClick={() => { void Promise.resolve(auto.run()).finally(() => setSheetOpen(false)); }}>Fix now (Auto-set best lineup)</Button>
          <Button fullWidth variant="secondary" onClick={() => { setSheetOpen(false); onAdvance(); }}>Play anyway</Button>
        </div>
      </Sheet>
    </div>
  );
}
