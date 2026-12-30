"use client";

import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { useCallback, useRef, useState, Fragment } from "react";

import {
  api,
  type MatchupResponse,
  type MatchupStarter,
  type MatchupWhatIfCandidate,
  type MatchupWhatIfResponse,
  type MatchupWhatIfSlot,
} from "@/lib/api";
import { trackUse } from "@/lib/analytics";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { leaguePlatformName, leaguePlatformUrl } from "@/lib/leaguePlatform";
import { Button } from "@/components/Button";
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import { PlayerRow } from "@/components/PlayerRow";
import { RangeCompare } from "@/components/RangeCompare";
import { PopupShell } from "@/components/PopupShell";

import { ToneBadge } from "@/components/ToneBadge";
import {
  applySwap,
  blockedLabel,
  plannerBase,
  slotsWithSwap,
  winPercent,
  type PlannerSource,
} from "@/lib/matchupPlanner";
import { slotDisplayLabel } from "@/lib/matchupPresentation";
import { rangeDisplayRows } from "@/lib/startSitRange";
import { SkeletonText } from "@/components/Skeleton";

/**
 * Lineup swap planner for Matchup. Planner only: FantasyDesk can't change a
 * Sleeper lineup, so the user makes the final change in Sleeper. All numbers
 * come from POST .../matchup/what-if, which scores the edited lineup with the
 * same win-probability function as the scoreboard.
 */

export interface PlannerState {
  /** The valuation lens this plan was graded under: a plan for another lens is never shown. */
  lens: string;
  source: PlannerSource;
  slots: MatchupWhatIfSlot[];
  starters: MatchupStarter[] | null;
  result: MatchupWhatIfResponse | null;
  /** Win percent of the lineup the user started from, to show the change. */
  baselinePct: number | null;
  busy: boolean;
  error: string | null;
}

export interface SheetState {
  /** The valuation lens these options were graded under. */
  lens: string;
  index: number;
  data: NonNullable<MatchupWhatIfResponse["candidates"]> | null;
  error: string | null;
}

function sameLens(state: PlannerState | null, lens: string): PlannerState | null {
  return state && state.lens === lens ? state : null;
}

export function useLineupPlanner(leagueId: string, lens: string, matchup: MatchupResponse) {
  const [planState, setPlan] = useState<PlannerState | null>(null);
  const [sheetState, setSheet] = useState<SheetState | null>(null);
  // A plan or option list graded under another lens is dropped, so the win chance never shows under a lens it was not read for.
  const plan = sameLens(planState, lens);
  const sheet = sheetState && sheetState.lens === lens ? sheetState : null;
  const counter = useRef(0);

  const evaluate = useCallback(
    async (slots: MatchupWhatIfSlot[], source: PlannerSource, baseline?: number | null) => {
      const ticket = ++counter.current;
      setPlan((previous) => ({
        lens,
        source,
        slots,
        starters: sameLens(previous, lens)?.starters ?? null,
        result: sameLens(previous, lens)?.result ?? null,
        baselinePct: baseline !== undefined ? baseline : (sameLens(previous, lens)?.baselinePct ?? null),
        busy: true,
        error: null,
      }));
      try {
        const result = await api.postMatchupWhatIf(leagueId, { lineup: slots, lens });
        if (ticket !== counter.current) return;
        setPlan((current) =>
          current && current.lens === lens
            ? {
                ...current,
                starters: result.lineup ?? current.starters,
                result,
                baselinePct:
                  baseline === undefined && current.baselinePct == null
                    ? winPercent(result.win_probability)
                    : current.baselinePct,
                busy: false,
              }
            : current,
        );
      } catch (err) {
        if (ticket !== counter.current) return;
        setPlan((current) =>
          current && current.lens === lens
            ? { ...current, busy: false, error: toUserErrorMessage(err, "Couldn't update the lineup. Try again.") }
            : current,
        );
      }
    },
    [leagueId, lens],
  );

  /** Opens the planner on `source`'s lineup. `swap` opens it with that one move already made (Today's "Swap"), measured against the unedited lineup. */
  const start = useCallback(
    (source: PlannerSource, swap?: { out: string; in: string }) => {
      const base = plannerBase(matchup, source);
      if (!base) return;
      const slots = (swap ? slotsWithSwap(base.slots, swap.out, swap.in) : null) ?? base.slots;
      const baseline = swap ? winPercent(matchup.win_probability) : undefined;
      trackUse("matchup_swap_planner", "opened", { leagueId, props: { source_surface: source } });
      setSheet(null);
      setPlan({
        lens,
        source,
        slots,
        starters: base.players as MatchupStarter[],
        result: null,
        baselinePct: baseline ?? null,
        busy: true,
        error: null,
      });
      void evaluate(slots, source, baseline);
    },
    [matchup, evaluate, leagueId, lens],
  );

  const resetToSuggested = useCallback(() => {
    const base = plannerBase(matchup, "suggested");
    if (!base) return;
    setSheet(null);
    setPlan((current) => ({
      lens,
      source: "suggested",
      slots: base.slots,
      starters: base.players as MatchupStarter[],
      result: sameLens(current, lens)?.result ?? null,
      baselinePct: sameLens(current, lens)?.baselinePct ?? null,
      busy: true,
      error: null,
    }));
    void evaluate(base.slots, "suggested");
  }, [matchup, evaluate, lens]);

  const exit = useCallback(() => {
    counter.current += 1;
    setPlan(null);
    setSheet(null);
  }, []);

  const openSlot = useCallback(
    async (index: number) => {
      if (!plan) return;
      setSheet({ lens, index, data: null, error: null });
      try {
        const result = await api.postMatchupWhatIf(leagueId, { lineup: plan.slots, edit_index: index, lens });
        setSheet((current) =>
          current && current.lens === lens && current.index === index ? { lens, index, data: result.candidates ?? null, error: null } : current,
        );
      } catch (err) {
        // Only the sheet still open on this slot hears about the failure: one the user closed (or moved to another slot) stays closed.
        setSheet((current) =>
          current && current.lens === lens && current.index === index ? { lens, index, data: null, error: toUserErrorMessage(err, "Couldn't load options. Try again.") } : current,
        );
      }
    },
    [plan, leagueId, lens],
  );

  /** The last lineup update failed: ask again for the lineup now on screen (never leaves the old win chance under the new lineup). */
  const retry = useCallback(() => {
    if (plan) void evaluate(plan.slots, plan.source);
  }, [plan, evaluate]);

  const pick = useCallback(
    (candidate: MatchupWhatIfCandidate) => {
      if (!plan || !sheet || !candidate.selectable) return;
      const slots = applySwap(plan.slots, sheet.index, candidate);
      trackUse("matchup_swap_planner", "swap_applied", { leagueId });
      setSheet(null);
      void evaluate(slots, plan.source);
    },
    [plan, sheet, evaluate, leagueId],
  );

  return { plan, sheet, start, resetToSuggested, exit, openSlot, retry, pick, closeSheet: () => setSheet(null) };
}

const TONE_COLOR = {
  pro: "var(--color-success)",
  con: "var(--color-warning)",
  neutral: "var(--color-text-muted)",
} as const;

function Bullet({ tone, text }: { tone: keyof typeof TONE_COLOR; text: string }) {
  return (
    <li className="flex items-center gap-1.5 text-xs">
      <span
        aria-hidden="true"
        className="inline-block shrink-0"
        style={{ width: 6, height: 6, borderRadius: "50%", background: TONE_COLOR[tone] }}
      />
      <span style={{ color: tone === "neutral" ? "var(--color-text-muted)" : "var(--color-text-secondary)" }}>
        {text}
      </span>
    </li>
  );
}

function CandidateRow({ candidate, onPick }: { candidate: MatchupWhatIfCandidate; onPick: () => void }) {
  const { player } = candidate;
  const blocked = blockedLabel(candidate.blocked_reason);
  const delta = candidate.points_delta;
  const deltaNode =
    delta != null ? (
      <span
        className="text-base font-extrabold tabular-nums"
        style={{
          color: Math.abs(delta) < 0.05 ? "var(--color-text-muted)" : delta > 0 ? "var(--color-success)" : "var(--color-warning)",
        }}
      >
        {delta > 0 ? "+" : delta < 0 ? "−" : ""}
        {Math.abs(delta).toFixed(1)}
      </span>
    ) : null;
  return (
    <li className="py-2.5 flex flex-col gap-1.5" style={{ borderBottom: "var(--border-width-default) solid var(--color-border)", opacity: candidate.selectable ? 1 : 0.6 }}>
      {/* The photo and name open the Player Quick View (the shared opener); the swap is its own button on the right, so
          a tap on a player is never swallowed by the pick action. */}
      <PlayerRow
        identity={{
          player_id: player.player_id ?? "",
          name: player.name,
          position: player.position,
          team: player.team,
          tier: player.tier,
          sourceLabel: "Matchup",
        }}
        playerId={player.player_id}
        name={player.name ?? "Unknown player"}
        position={player.position}
        tier={player.tier}
        injuryStatus={player.injury_label || null}
        className="py-0"
        trailing={
          blocked ? (
            <ToneBadge label={blocked} color="var(--color-warning)" />
          ) : (
            <button
              type="button"
              disabled={!candidate.selectable}
              onClick={onPick}
              aria-label={`Swap in ${player.name ?? "this player"}`}
              className="flex flex-col items-end min-h-[var(--touch-target-min)] justify-center text-right"
              style={{ cursor: candidate.selectable ? "pointer" : "not-allowed" }}
              data-testid="candidate-pick"
            >
              {deltaNode}
              <span className="text-caption font-bold" style={{ color: "var(--color-accent)" }}>Swap in</span>
            </button>
          )
        }
      >
        {player.team || "FA"}
      </PlayerRow>
      {candidate.bullets.length ? (
        <ul className="flex flex-col gap-0.5 pl-1">
          {candidate.bullets.map((bullet) => (
            <Bullet key={bullet.text} tone={bullet.tone} text={bullet.text} />
          ))}
        </ul>
      ) : null}
      <RangeCompare
        rows={rangeDisplayRows(
          [
            { key: "candidate", label: "Option", range: candidate.compare?.candidate ?? null },
            { key: "current", label: "Current", range: candidate.compare?.current ?? null },
          ],
          candidate.compare?.lean?.favors ?? null,
        )}
        lean={candidate.compare?.lean ?? null}
      />
    </li>
  );
}

/** Eligible players for one slot, pros and cons each. Swipe down, Esc or the
 * backdrop closes it. */
export function SwapSheet({
  sheet,
  slot,
  onPick,
  onClose,
  onRetry,
}: {
  sheet: SheetState;
  slot: string;
  onPick: (candidate: MatchupWhatIfCandidate) => void;
  onClose: () => void;
  onRetry?: () => void;
}) {
  const candidates = sheet.data?.candidates ?? [];
  return (
    <PopupShell title={`${slotDisplayLabel(slot)} options`} onClose={onClose} labelledBy="swap-sheet-title" closeLabel="Close">
        <div className="pqv-scroll">
          <h2 id="swap-sheet-title" className="text-lg font-extrabold pr-10">
            {slotDisplayLabel(slot)} options
          </h2>
          {sheet.error ? (
            onRetry ? (
              <RefreshFailedStrip text={sheet.error} onRetry={onRetry} testId="swap-sheet-failed" />
            ) : (
              <p className="text-sm" style={{ color: "var(--color-warning)" }} role="alert">
                {sheet.error}
              </p>
            )
          ) : !sheet.data ? (
            <SkeletonText label="swap options" lines={3} />
          ) : sheet.data.slot_locked ? (
            <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
              This player&apos;s game has started, so the slot is locked.
            </p>
          ) : candidates.length === 0 ? (
            <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
              No one else on your roster can fill this slot.
            </p>
          ) : (
            <ul className="flex flex-col" aria-label="Eligible players">
              {candidates.map((candidate, index) => {
                const previous = candidates[index - 1];
                const startsGroup = candidate.selectable && !!candidate.currently_starting
                  && (!previous || !previous.currently_starting || !previous.selectable);
                return (
                  <Fragment key={candidate.player.player_id || `${candidate.player.name}-${index}`}>
                    {startsGroup && index > 0 ? (
                      <li
                        className="pt-3 pb-1 text-xs font-bold "
                        style={{ color: "var(--color-text-muted)", letterSpacing: "0.03em" }}
                      >
                        Swap with another starter
                      </li>
                    ) : null}
                    <CandidateRow candidate={candidate} onPick={() => onPick(candidate)} />
                  </Fragment>
                );
              })}
            </ul>
          )}
        </div>
    </PopupShell>
  );
}

/** Controls above the lineup table: Edit lineup, or while editing the win
 * change, Reset to suggested, Open in Sleeper and Done. */
export function PlannerBar({
  editing,
  busy,
  error,
  baselinePct,
  currentPct,
  leagueId,
  onEdit,
  onReset,
  onDone,
  onRetry,
}: {
  onRetry?: () => void;
  editing: boolean;
  busy: boolean;
  error: string | null;
  baselinePct: number | null;
  currentPct: number | null;
  leagueId: string;
  onEdit: () => void;
  onReset: () => void;
  onDone: () => void;
}) {
  if (!editing) {
    return (
      <Button variant="secondary" size="sm" onClick={onEdit}>
        Edit lineup
      </Button>
    );
  }
  const changed = baselinePct != null && currentPct != null && baselinePct !== currentPct;
  const platformUrl = leaguePlatformUrl(leagueId);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2 flex-wrap">
        <ConfirmInPlace label="Reset to suggested" buttonVariant="secondary" size="sm" disabled={busy} onConfirm={onReset} />
        {platformUrl ? (
          <a
            href={platformUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center px-3 text-xs font-bold"
            style={{ color: "var(--color-accent)" }}
          >
            Open in {leaguePlatformName(leagueId)}
          </a>
        ) : null}
        <Button variant="ghost" size="sm" onClick={onDone} className="ml-auto">
          Done
        </Button>
      </div>
      {error && onRetry ? (
        <RefreshFailedStrip text={error} onRetry={onRetry} testId="planner-failed" />
      ) : error ? (
        <p className="text-xs" style={{ color: "var(--color-warning)" }} role="alert">
          {error}
        </p>
      ) : changed ? (
        <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
          Win probability {baselinePct}% to {currentPct}% with your edits.
        </p>
      ) : null}
    </div>
  );
}
