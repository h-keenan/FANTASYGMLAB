import React, { useEffect, useMemo, useState, type ReactNode } from 'react';
import HoldWhileClosing from './HoldWhileClosing';
import { PickTap } from './PlayerOpenContext';
import { Pressable, StyleSheet, View } from 'react-native';
import Icon from './Icon';

import AppText from './AppText';
import Button from './Button';
import CompactModule from './CompactModule';
import { OffseasonGlyph } from './OffseasonGlyph';
import type { CompactPart } from '../lib/compactModule';
import type { OffseasonIcon } from '../lib/simOffseasonSummary';
import { SimPlayerLine, SimSheet, SimToneBadge, createSimStyles, simToneColor, type SimCtx } from './SimGameParts';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import { isSimRookieNoticeSeen, setSimRookieNoticeSeen } from '../lib/simRookieNotice';
import { PlayerBadges } from './PlayerBadge';
import { simRowBadges } from '../lib/simDraft';
import {
  SIM_GENERATED_CLASS_LABEL,
  SIM_GENERATED_CLASS_NOTICE,
  simIsPick,
  simPickGroups,
  simPickLabelText,
  simPickSlotHint,
  simPickViaLine,
  type SimGamePlayer,
  type SimGameTone,
  type SimPickAsset,
  type SimPicksResponse,
  type SimTradeAsset,
} from '../lib/simGame';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * A collapsible block for the dynasty screens: a thin adapter over the shared
 * Collapsible (mirrors web-next), so the Team tab, the offseason screens and
 * the dynasty result open, close and remember their state like every other
 * fold. Collapsed by default so a phone screen shows the summary first.
 */
export function SimCollapse({
  title,
  summary,
  parts,
  icon,
  action,
  defaultOpen = false,
  tone = 'muted',
  badge,
  children,
  testID,
}: {
  title: string;
  summary?: string;
  /** The collapsed summary line (lib/simOffseasonSummary builders); wins over `summary`. */
  parts?: ReadonlyArray<CompactPart | null | undefined | false | ''>;
  icon?: OffseasonIcon;
  /** One trailing icon action, usable while collapsed. */
  action?: ReactNode;
  defaultOpen?: boolean;
  tone?: SimGameTone;
  badge?: ReactNode;
  children: ReactNode;
  testID?: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <CompactModule
      id={`dyn.${testID ?? title}`}
      testID={testID}
      tone={tone === 'muted' ? 'accent' : tone}
      defaultOpen={defaultOpen}
      action={action}
      label={title}
      parts={parts ?? (summary ? [{ key: 's', text: summary }] : [])}
      title={
        <View style={styles.collapseTitleRow}>
          {icon ? <OffseasonGlyph name={icon} size={14} color={colors.textTertiary} /> : null}
          <AppText style={styles.collapseTitle}>{title}</AppText>
          {badge}
        </View>
      }
    >
      {children}
    </CompactModule>
  );
}

/** IR / Taxi / Rookie glyph badges for one roster player (the move sheet header); rows get the same strip from SimPlayerLine. */
export function SimPlayerChips({ player }: { player: Pick<SimGamePlayer, 'squad' | 'rookie' | 'status' | 'out_weeks'> }) {
  return <PlayerBadges badges={simRowBadges(player)} />;
}

/** One draft pick as a list row: "2027 Round 1 (early)", where it came from, and its value. */
export function SimPickLine({ pick, trailing, selected = false, draftYear }: { pick: SimPickAsset; trailing?: ReactNode; selected?: boolean; draftYear?: number | null }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const via = simPickViaLine(pick);
  const sub = [via, simPickSlotHint(pick, draftYear)].filter(Boolean).join(' · ');
  return (
    <View style={[styles.pickLine, selected && styles.pickSelected]} testID="pick-row">
      <View style={styles.pickMain}>
      <PickTap id={pick.id} label={simPickLabelText(pick)} detail={sub || null}>
        <View style={common.row}>
          <ToneBadge label={`R${pick.round}`} color={colors.accent} size="xs" />
          <View style={common.grow}>
            <AppText style={common.bodyStrong}>{simPickLabelText(pick)}</AppText>
            {sub ? <AppText style={common.muted}>{sub}</AppText> : null}
          </View>
        </View>
      </PickTap>
      </View>
      <View style={styles.pickTrailing}>
        {trailing}
      </View>
    </View>
  );
}

/** A player or a pick, whichever the asset is (counter chips, inbox offers, verdicts). */
export function SimAssetLine({ asset, trailing, onOpen }: { asset: SimTradeAsset; trailing?: ReactNode; onOpen?: (player: SimGamePlayer) => void }) {
  if (simIsPick(asset)) return <SimPickLine pick={asset} trailing={trailing} />;
  return <SimPlayerLine player={asset} onOpen={onOpen} trailing={trailing} />;
}

/** The picks of the game (every team's), or null until loaded; null for a redraft game. During a draft that can be traded in, the picks that can move now (this draft's later picks and any future ones). */
export function useSimPicks(ctx: Pick<SimCtx, 'gameId' | 'game' | 'tick'>): SimPicksResponse | null {
  const dynasty = ctx.game.settings.mode === 'dynasty';
  const inDraft = ctx.game.phase === 'draft' && ctx.game.can_trade;
  const [picks, setPicks] = useState<SimPicksResponse | null>(null);
  useEffect(() => {
    if (!dynasty && !inDraft) return;
    let cancelled = false;
    const load: Promise<SimPicksResponse> = inDraft
      ? api.getSimDraftTradeAssets(ctx.gameId).then((body) => ({ ...body, enabled: true, you: body.teams?.find((t) => t.is_you)?.picks ?? [], teams: body.teams?.map((t) => ({ team_id: t.team_id, name: t.name, is_you: t.is_you, picks: t.picks })) }))
      : api.getSimPicks(ctx.gameId);
    load
      .then((body) => {
        if (!cancelled && !body.reason) setPicks(body);
      })
      .catch(() => {
        /* the picks group just stays empty */
      });
    return () => {
      cancelled = true;
    };
  }, [dynasty, inDraft, ctx.gameId, ctx.tick]);
  return dynasty || inDraft ? picks : null;
}

/**
 * The Picks group inside a trade asset picker: one team's picks grouped by
 * year then round. `selected` / `onToggle` are the same id-based state as the
 * players beside it (pick ids are plain strings).
 */
export function SimPickGroup({
  picks,
  selected,
  onToggle,
  side,
  draftYear,
  full = false,
}: {
  picks: SimPickAsset[];
  selected: string[];
  onToggle: (id: string) => void;
  side: 'give' | 'get';
  draftYear?: number | null;
  /** The side already holds its maximum; unselected picks are disabled. */
  full?: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const groups = simPickGroups(picks);
  if (groups.length === 0) return null;
  return (
    <View testID={`pick-group-${side}`}>
      <AppText style={styles.groupKicker}>{side === 'give' ? 'Your picks' : 'Their picks'}</AppText>
      {groups.map((group) => (
        <View key={group.season}>
          <AppText style={styles.yearLabel}>{group.label}</AppText>
          {group.rounds
            .flatMap((r) => r.picks)
            .map((pick) => {
              const on = selected.includes(pick.id);
              return (
                <SimPickLine
                  key={pick.id}
                  pick={pick}
                  selected={on}
                  draftYear={draftYear}
                  trailing={
                    <Button
                      size="sm"
                      variant={on ? 'primary' : 'secondary'}
                      disabled={!on && full}
                      label={on ? (side === 'give' ? 'Giving' : 'Getting') : side === 'give' ? 'Give' : 'Get'}
                      onPress={() => onToggle(pick.id)}
                    />
                  }
                />
              );
            })}
        </View>
      ))}
    </View>
  );
}

/**
 * The small "Generated class - strong" chip with an info affordance. Tapping it
 * opens the notice (the parent owns the sheet). hitSlop keeps a 44pt target.
 */
export function SimGeneratedChip({ label = SIM_GENERATED_CLASS_LABEL, onInfo, compact = false }: { label?: string; onInfo: () => void; compact?: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <Pressable
      onPress={onInfo}
      hitSlop={compact ? { top: 14, bottom: 14, left: 8, right: 8 } : { top: 8, bottom: 8, left: 8, right: 8 }}
      accessibilityRole="button"
      accessibilityLabel={`${label}. ${SIM_GENERATED_CLASS_NOTICE}`}
      testID="generated-chip"
      style={styles.generatedChip}
    >
      <AppText style={styles.generatedChipText} numberOfLines={1}>{label}</AppText>
      <Icon name="info" size="sm" color={colors.accent} />
    </Pressable>
  );
}

/** The notice sheet behind every Generated class chip and the first-time popup. */
export function SimGeneratedNoticeSheet({ onClose }: { onClose: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <SimSheet title="Simulated rookie class" onClose={onClose}>
      <View style={styles.noticeBody} testID="generated-notice">
        <AppText style={styles.noticeText}>{SIM_GENERATED_CLASS_NOTICE}</AppText>
        <Button label="Got it" onPress={onClose} />
      </View>
    </SimSheet>
  );
}

/** Shows the notice once per game, the first time a rookie draft screen opens. */
export function SimRookieNoticeGate({ gameId }: { gameId: string }) {
  const [notice, setNotice] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void isSimRookieNoticeSeen(gameId).then((seen) => {
      if (!cancelled) setNotice(!seen);
    });
    return () => {
      cancelled = true;
    };
  }, [gameId]);
  const close = () => {
    void setSimRookieNoticeSeen(gameId);
    setNotice(false);
  };
  return <HoldWhileClosing>{notice ? <SimGeneratedNoticeSheet onClose={close} /> : null}</HoldWhileClosing>;
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    collapseHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, minHeight: 44 },
    collapseText: { flex: 1, minWidth: 0 },
    collapseTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    collapseTitle: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary },
    collapseSummary: { fontSize: FS.label, color: colors.textTertiary },
    collapseBody: { gap: spacing.xs, paddingTop: spacing.xs },
    pickLine: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      flexWrap: 'wrap',
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      minHeight: 44,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.border,
    },
    pickSelected: { backgroundColor: colors.accentMuted },
    pickMain: { flex: 1, minWidth: 180 },
    pickTrailing: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginLeft: 'auto' },
    groupKicker: { paddingTop: spacing.sm, fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1, color: colors.textTertiary },
    generatedChip: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 4,
      paddingHorizontal: spacing.sm,
      paddingVertical: 3,
    },
    generatedChipText: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1, color: colors.accent },
    noticeBody: { gap: spacing.md, paddingBottom: spacing.sm },
    noticeText: { fontSize: FS.body, lineHeight: 22, color: colors.textSecondary },
    yearLabel: { paddingTop: spacing.xs, fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
  });
}
