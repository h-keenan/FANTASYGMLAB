import type { ValuationLens } from '../lib/api';
import RefreshFailedStrip from './RefreshFailedStrip';
import { leaguePlatformName, leaguePlatformUrl } from '../lib/leaguePlatform';
import ConfirmInPlace from './ConfirmInPlace';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';
import Icon from './Icon';

import AppText from './AppText';
import Button from './Button';
import PlayerIdentityRow from './PlayerIdentityRow';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import { stubPlayer } from '../lib/playerQuickView';
import { SheetModal, SheetScrollView, SwipeDismissCard } from './SwipeDismissSheet';
import RangeCompare from './RangeCompare';
import { rangeDisplayRows } from '../lib/startSitRange';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import {
  api,
  type MatchupResponse,
  type MatchupStarter,
  type MatchupWhatIfCandidate,
  type MatchupWhatIfResponse,
  type MatchupWhatIfSlot,
} from '../lib/api';
import {
  applySwap,
  blockedLabel,
  plannerBase,
  slotsWithSwap,
  winPercent,
  type PlannerSource,
} from '../lib/matchupPlanner';
import { slotDisplayLabel } from '../lib/matchupPresentation';
import { trackUse } from '../lib/analytics';
import { toUserErrorMessage } from '../lib/errorMessages';
import { radii, scrim, spacing, type ThemeColors, FS } from '../theme';
import ErrorState from './ErrorState';
import { SkeletonText } from './Skeleton';
import { TapOutside } from './PopupBackdrop';

/**
 * Lineup swap planner for Matchup (same flow as web-next's MatchupPlanner).
 * Planner only: FantasyDesk can't change a Sleeper lineup. Every number comes
 * from POST .../matchup/what-if, which scores the edited lineup with the same
 * win-probability function as the scoreboard.
 */

export interface PlannerState {
  /** The valuation lens this plan was graded under: a plan for another lens is never shown. */
  lens: ValuationLens;
  source: PlannerSource;
  slots: MatchupWhatIfSlot[];
  starters: MatchupStarter[] | null;
  result: MatchupWhatIfResponse | null;
  baselinePct: number | null;
  busy: boolean;
  error: string | null;
}

export interface SheetState {
  /** The valuation lens these options were graded under. */
  lens: ValuationLens;
  index: number;
  data: NonNullable<MatchupWhatIfResponse['candidates']> | null;
  error: string | null;
}

function sameLens(state: PlannerState | null, lens: ValuationLens): PlannerState | null {
  return state && state.lens === lens ? state : null;
}

export function useLineupPlanner(leagueId: string, lens: ValuationLens, matchup: MatchupResponse) {
  const [planState, setPlan] = useState<PlannerState | null>(null);
  const [sheetState, setSheet] = useState<SheetState | null>(null);
  // A plan or option list graded under another lens is dropped, so the win chance never shows under a lens it was not read for.
  const plan = sameLens(planState, lens);
  const sheet = sheetState && sheetState.lens === lens ? sheetState : null;
  const counter = useRef(0);

  const evaluate = useCallback(
    async (slots: MatchupWhatIfSlot[], source: PlannerSource) => {
      const ticket = ++counter.current;
      setPlan((previous) => ({
        lens,
        source,
        slots,
        starters: sameLens(previous, lens)?.starters ?? null,
        result: sameLens(previous, lens)?.result ?? null,
        baselinePct: sameLens(previous, lens)?.baselinePct ?? null,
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
                baselinePct: current.baselinePct ?? winPercent(result.win_probability),
                busy: false,
              }
            : current,
        );
      } catch (err) {
        if (ticket !== counter.current) return;
        setPlan((current) =>
          current && current.lens === lens
            ? { ...current, busy: false, error: toUserErrorMessage(err, 'Couldn’t update the lineup. Try again.') }
            : current,
        );
      }
    },
    [leagueId, lens],
  );

  const begin = useCallback(
    (source: PlannerSource, keepBaseline: boolean, swap?: { out: string; in: string }) => {
      const base = plannerBase(matchup, source);
      if (!base) return;
      // Today's "Swap" opens the planner with that one move already made, measured against the unedited lineup.
      const slots = (swap ? slotsWithSwap(base.slots, swap.out, swap.in) : null) ?? base.slots;
      const swapBaseline = swap ? winPercent(matchup.win_probability) : null;
      if (!keepBaseline) trackUse('matchup_swap_planner', 'opened', { leagueId, props: { source_surface: source } });
      setSheet(null);
      setPlan((current) => ({
        lens,
        source,
        slots,
        starters: base.players as MatchupStarter[],
        result: keepBaseline ? (sameLens(current, lens)?.result ?? null) : null,
        baselinePct: keepBaseline ? (sameLens(current, lens)?.baselinePct ?? null) : swapBaseline,
        busy: true,
        error: null,
      }));
      void evaluate(slots, source);
    },
    [matchup, evaluate, leagueId, lens],
  );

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
        setSheet((current) => (current && current.lens === lens && current.index === index ? { lens, index, data: null, error: toUserErrorMessage(err, 'Couldn’t load options. Try again.') } : current));
      }
    },
    [plan, leagueId, lens],
  );

  /** The last lineup update failed: ask again for the lineup now on screen. */
  const retry = useCallback(() => {
    if (plan) void evaluate(plan.slots, plan.source);
  }, [plan, evaluate]);

  const pick = useCallback(
    (candidate: MatchupWhatIfCandidate) => {
      if (!plan || !sheet || !candidate.selectable) return;
      const slots = applySwap(plan.slots, sheet.index, candidate);
      trackUse('matchup_swap_planner', 'swap_applied', { leagueId });
      setSheet(null);
      void evaluate(slots, plan.source);
    },
    [plan, sheet, evaluate, leagueId],
  );

  return {
    plan,
    sheet,
    start: (source: PlannerSource, swap?: { out: string; in: string }) => begin(source, false, swap),
    resetToSuggested: () => begin('suggested', true),
    exit,
    openSlot,
    retry,
    pick,
    closeSheet: () => setSheet(null),
  };
}

function toneColor(colors: ThemeColors, tone: 'pro' | 'con' | 'neutral'): string {
  if (tone === 'pro') return colors.successText;
  if (tone === 'con') return colors.warning;
  return colors.textTertiary;
}

function CandidateRow({
  candidate,
  onPick,
  leagueId,
  leagueName,
}: {
  candidate: MatchupWhatIfCandidate;
  onPick: () => void;
  leagueId?: string | null;
  leagueName?: string | null;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { openPlayer } = usePlayerQuickView();
  const { player } = candidate;
  const blocked = blockedLabel(candidate.blocked_reason);
  const delta = candidate.points_delta;
  return (
    <View style={[styles.candidate, !candidate.selectable && styles.candidateDisabled]}>
      {/* The photo and name open the Player Quick View (the shared opener); the swap is its own button, so a tap on a player is never swallowed by the pick action. */}
      <View style={styles.candidateTop}>
        <View style={styles.candidateIdentity}>
          <PlayerIdentityRow
            playerId={player.player_id}
            name={player.name}
            position={player.position}
            team={player.team}
            tier={player.tier}
            injuryLabel={player.injury_label}
            onPress={
              player.player_id
                ? () =>
                    openPlayer(stubPlayer({ player_id: player.player_id!, name: player.name, position: player.position, team: player.team }), {
                      leagueId,
                      leagueName,
                      sourceLabel: 'Matchup',
                    })
                : undefined
            }
            showDivider={false}
          />
        </View>
        {blocked ? null : (
          <PressableScale
            onPress={onPick}
            disabled={!candidate.selectable}
            accessibilityRole="button"
            accessibilityLabel={`Swap in ${player.name ?? 'this player'}`}
            style={styles.pickButton}
            testID="candidate-pick"
          >
            {delta != null ? (
              <AppText style={styles.pickDelta}>{`${delta > 0 ? '+' : delta < 0 ? '−' : ''}${Math.abs(delta).toFixed(1)}`}</AppText>
            ) : null}
            <AppText style={styles.pickLabel}>Swap in</AppText>
          </PressableScale>
        )}
      </View>
      {blocked ? (
        <View style={styles.blockedRow}>
          <ToneBadge label={blocked} color={colors.premium} />
        </View>
      ) : null}
      {candidate.bullets.map((bullet) => (
        <View key={bullet.text} style={styles.bulletRow}>
          <View style={[styles.dot, { backgroundColor: toneColor(colors, bullet.tone) }]} />
          <AppText style={styles.bulletText}>{bullet.text}</AppText>
        </View>
      ))}
      <RangeCompare
        rows={rangeDisplayRows(
          [
            { key: 'candidate', label: 'Option', range: candidate.compare?.candidate ?? null },
            { key: 'current', label: 'Current', range: candidate.compare?.current ?? null },
          ],
          candidate.compare?.lean?.favors ?? null,
        )}
        lean={candidate.compare?.lean ?? null}
      />
    </View>
  );
}

/** Eligible players for one slot, pros and cons each. Swipe down, back or the
 * close button dismisses it. */
export function SwapSheet({
  sheet,
  slot,
  onPick,
  onClose,
  onRetry,
  leagueId,
  leagueName,
}: {
  sheet: SheetState;
  slot: string;
  onPick: (candidate: MatchupWhatIfCandidate) => void;
  onClose: () => void;
  onRetry?: () => void;
  leagueId?: string | null;
  leagueName?: string | null;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const candidates = sheet.data?.candidates ?? [];
  return (
    <SheetModal visible transparent animationType="fade" onRequestClose={onClose}>
      <TapOutside style={styles.backdrop} onPress={onClose}>
        <SwipeDismissCard style={styles.sheet} onDismiss={onClose}>
          <View style={styles.sheetHeader}>
            <AppText style={styles.sheetTitle}>{slotDisplayLabel(slot)} options</AppText>
            <PressableScale onPress={onClose} hitSlop={8} accessibilityLabel="Close">
              <Icon name="close" size="md" color={colors.textSecondary} />
            </PressableScale>
          </View>
          <SheetScrollView style={styles.sheetBody}>
            {sheet.error ? (
              <ErrorState compact title="Couldn't load options" message={sheet.error} onRetry={onRetry} />
            ) : !sheet.data ? (
              <SkeletonText label="swap options" lines={3} />
            ) : sheet.data.slot_locked ? (
              <AppText style={styles.muted}>This player’s game has started, so the slot is locked.</AppText>
            ) : candidates.length === 0 ? (
              <AppText style={styles.muted}>No one else on your roster can fill this slot.</AppText>
            ) : (
              candidates.map((candidate, index) => {
                const previous = candidates[index - 1];
                const startsGroup = candidate.selectable && !!candidate.currently_starting
                  && (!previous || !previous.currently_starting || !previous.selectable);
                return (
                  <View key={candidate.player.player_id}>
                    {startsGroup && index > 0 ? (
                      <AppText style={[styles.muted, { marginTop: spacing.md, fontWeight: '700' }]}>
                        Swap with another starter
                      </AppText>
                    ) : null}
                    <CandidateRow candidate={candidate} onPick={() => onPick(candidate)} leagueId={leagueId} leagueName={leagueName} />
                  </View>
                );
              })
            )}
          </SheetScrollView>
        </SwipeDismissCard>
      </TapOutside>
    </SheetModal>
  );
}

/** Plan lineup, or while editing: the win change, Reset to suggested,
 * Open in Sleeper and Done. */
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
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (!editing) {
    return <Button label="Plan lineup" variant="secondary" onPress={onEdit} />;
  }
  const changed = baselinePct != null && currentPct != null && baselinePct !== currentPct;
  const platformUrl = leaguePlatformUrl(leagueId);
  return (
    <View style={styles.bar}>
      <View style={styles.barRow}>
        <ConfirmInPlace label="Reset to suggested" buttonVariant="secondary" disabled={busy} onConfirm={onReset} style={styles.barButton} />
      </View>
      <Button label="Done" onPress={onDone} />
      {platformUrl ? (
        <PressableScale
          onPress={() => void Linking.openURL(platformUrl)}
          accessibilityRole="link"
          accessibilityLabel={`Open in ${leaguePlatformName(leagueId)}`}
        >
          <AppText style={styles.link}>Open in {leaguePlatformName(leagueId)}</AppText>
        </PressableScale>
      ) : null}
      {error && onRetry ? (
        <RefreshFailedStrip text={error} onRetry={onRetry} testID="planner-failed" />
      ) : error ? (
        <AppText style={[styles.barNote, { color: colors.warning }]}>{error}</AppText>
      ) : changed ? (
        <AppText style={styles.barNote}>
          Win probability {baselinePct}% to {currentPct}% with your edits.
        </AppText>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    candidateTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    candidateIdentity: { flex: 1, minWidth: 0 },
    pickButton: { alignItems: 'flex-end', justifyContent: 'center', minHeight: 44, paddingHorizontal: spacing.xs },
    pickDelta: { color: colors.textPrimary, fontSize: FS.body, fontWeight: '800' },
    pickLabel: { color: colors.accent, fontSize: FS.caption, fontWeight: '700' },
    backdrop: { flex: 1, backgroundColor: scrim, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
    sheet: {
      backgroundColor: colors.glass,
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.glassBorder,
      padding: spacing.lg,
      width: '100%',
      maxWidth: 420,
      maxHeight: '80%',
    },
    sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm },
    sheetTitle: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary },
    sheetBody: { flexGrow: 0 },
    muted: { fontSize: FS.bodySm, color: colors.textTertiary, paddingVertical: spacing.md },
    candidate: {
      paddingVertical: spacing.sm,
      gap: 4,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    candidateDisabled: { opacity: 0.6 },
    blockedRow: { flexDirection: 'row', paddingLeft: spacing.xs },
    bulletRow: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: spacing.xs },
    dot: { width: 6, height: 6, borderRadius: 3 },
    bulletText: { fontSize: FS.label, color: colors.textSecondary },
    bar: { gap: spacing.sm },
    barRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    barButton: { flex: 1 },
    link: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
    barNote: { fontSize: FS.label, color: colors.textSecondary },
  });
}
