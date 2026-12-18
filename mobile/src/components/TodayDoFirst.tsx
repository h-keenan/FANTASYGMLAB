import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import CompactModule from './CompactModule';
import HeroCard from './HeroCard';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import PressableScale from './PressableScale';
import SectionHeading from './SectionHeading';
import { useThemeMode } from '../context/ThemeModeContext';
import type { Decision } from '../lib/decisionQueue';
import { TODAY_COPY, todayAlsoRows, todayDoFirstView, type TodayHeroPlayer } from '../lib/todayHeroView';
import type { OverviewRow } from '../lib/todayOverview';
import { spacing, type ThemeColors, FS } from '../theme';

/** Where a ranked decision's one button opens. Web twin: components/TodayDoFirst.tsx (decisionHref). */
export function decisionRoute(d: Decision, leagueId: string, leagueName: string): { name: string; params: object } {
  const base = { leagueId, leagueName };
  const p = d.primary;
  const swap = d.kind === 'lineup' ? d.swaps[0] : null;
  if (swap) return { name: 'Matchup', params: swap.out?.id && swap.replacement?.id ? { ...base, plan: 'swap', out: swap.out.id, in: swap.replacement.id } : { ...base, plan: 'all' } };
  if (p.target === 'matchup') return { name: 'Matchup', params: base };
  if (p.target === 'waivers') return { name: 'Waivers', params: { ...base, ...(p.playerId ? { playerId: p.playerId } : {}) } };
  if (p.target === 'trade_hub') return { name: 'Trades', params: { ...base, ...(p.playerId ? { playerId: p.playerId } : {}) } };
  if (p.target === 'draft_center' || p.target === 'live_draft') return { name: 'DraftCenter', params: base };
  return { name: 'GmPlan', params: base };
}

const ref = (p: TodayHeroPlayer) => ({ id: p.id, name: p.name, position: p.position, team: p.team, tier: p.tier });

/**
 * "Do this first" (twin of web-next TodayDoFirstCard): the top-ranked action as ONE hero card: its photo, the action as a
 * sentence, the money figure in green, and the FULL reason (no clamp, no ellipsis).
 */
export function TodayDoFirstCard({ decision, onPress, bidLine }: { decision: Decision; onPress: () => void; bidLine?: string | null }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const view = todayDoFirstView(decision, bidLine);
  return (
    <HeroCard
      kicker={view.kicker}
      title={view.title}
      subtitle={view.subtitle ?? undefined}
      leading={view.lead ? <PlayerAvatarSlot player={ref(view.lead)} tier="sheet" /> : undefined}
      stats={view.bid ? [{ value: view.bid.value, label: view.bid.label, money: true }] : undefined}
      primaryLabel={view.primaryLabel}
      onPrimary={onPress}
      testID="today-do-first"
    >
      {view.reason ? (
        <AppText style={styles.reason} testID="today-do-first-reason">
          {view.reason}
        </AppText>
      ) : null}
      {view.covers ? (
        <View style={styles.covers} testID="today-do-first-covers">
          <PlayerAvatarSlot player={ref(view.covers.player)} tier="row" nonInteractive="context line" />
          <AppText style={styles.coversText}>
            {view.covers.note}: {view.covers.player.name}
          </AppText>
        </View>
      ) : null}
    </HeroCard>
  );
}

/** "Also today": the next ranked actions after the hero, compact. */
export function TodayAlsoSection({ decisions, onOpen }: { decisions: ReadonlyArray<Decision>; onOpen: (d: Decision) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const rows = todayAlsoRows(decisions, 3);
  if (rows.length === 0) return null;
  return (
    <View style={styles.also} testID="today-also">
      <SectionHeading title={TODAY_COPY.alsoToday} />
      {rows.map((row, i) => (
        <PressableScale key={row.key} accessibilityRole="button" accessibilityLabel={`${row.title}. ${row.tag}`} onPress={() => onOpen(decisions[i])} style={styles.alsoRow} testID="today-also-row">
          {row.lead ? <PlayerAvatarSlot player={ref(row.lead)} tier="row" nonInteractive="the row is the tap target" /> : null}
          <View style={styles.alsoText}>
            <AppText style={styles.alsoTitle}>{row.title}</AppText>
            <AppText style={styles.alsoDetail}>
              {row.tag}
              {row.detail ? ` · ${row.detail}` : ''}
            </AppText>
          </View>
          <AppText style={styles.arrow}>{'→'}</AppText>
        </PressableScale>
      ))}
    </View>
  );
}

/** The rows that are already handled (an `ok` overview row that is not a standing or a feed), for the one "All clear" group. */
export function handledRows(rows: ReadonlyArray<OverviewRow>): OverviewRow[] {
  return rows.filter((r) => r.state === 'ok' && r.key !== 'playoffs' && r.key !== 'news');
}

/** ONE collapsed group that folds everything already handled; tap to expand. Renders nothing when nothing is handled. */
export function TodayAllClear({ rows }: { rows: ReadonlyArray<OverviewRow> }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const handled = handledRows(rows);
  if (handled.length === 0) return null;
  return (
    <CompactModule
      id="today.all_clear"
      testID="today-all-clear"
      title={TODAY_COPY.allClear}
      icon="today"
      tone="success"
      value={`${handled.length} handled`}
      parts={handled.map((r, i) => ({ key: r.key, text: r.status, strong: i === 0 }))}
    >
      <View>
        {handled.map((r, i) => (
          <View key={r.key} style={[styles.clearRow, i > 0 ? styles.divider : null]} testID="today-all-clear-row">
            <AppText style={styles.alsoTitle}>{r.status}</AppText>
            <AppText style={styles.alsoDetail}>
              {r.label}
              {r.note ? ` · ${r.note}` : ''}
            </AppText>
          </View>
        ))}
      </View>
    </CompactModule>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    reason: { fontSize: FS.body, color: colors.textPrimary },
    covers: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderRadius: 14, backgroundColor: colors.backgroundElevated },
    coversText: { flex: 1, minWidth: 0, fontSize: FS.bodySm, color: colors.textSecondary },
    also: { gap: spacing.sm },
    alsoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44, padding: spacing.md, borderRadius: 14, backgroundColor: colors.glass, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder },
    alsoText: { flex: 1, minWidth: 0 },
    alsoTitle: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    alsoDetail: { fontSize: FS.bodySm, color: colors.textSecondary },
    arrow: { fontSize: FS.titleSm, color: colors.accent },
    clearRow: { paddingVertical: spacing.sm },
    divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  });
}
