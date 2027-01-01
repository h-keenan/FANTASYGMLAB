import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import GlassCard from './GlassCard';
import HeroCard from './HeroCard';
import PressableScale from './PressableScale';
import Tag from './Tag';
import TeamAvatar from './TeamAvatar';
import { Collapse } from './Presence';
import { SectionTitle } from './TitleKit';
import { useThemeMode } from '../context/ThemeModeContext';
import type { TeamRanking } from '../lib/api';
import {
  RANKINGS_COPY,
  hasGap,
  moreTeamsLabel,
  orderTeams,
  rankingsHeroView,
  rankingsRowView,
  seeAllTeamsLabel,
  teamsCountLabel,
  topAndYou,
  type RankBarView,
  type RankingsView,
  type SeatChip,
} from '../lib/leagueRankingsView';
import { rankingsRowSignals } from '../lib/rankingsRowSignals';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import Icon from './Icon';

/**
 * The League Rankings glass modules (twin of web-next components/RankingsGlass.tsx; every sentence and figure comes from the
 * identical lib twin lib/leagueRankingsView.ts): the "Your standing" hero (seat chips + rank bars) and the "Top 3 and you" list.
 * Strong ranks are green, everything else a muted neutral; never red.
 */

type Styles = ReturnType<typeof createStyles>;

function Seats({ label, note, chips, testID, styles, colors }: { label: string; note: string; chips: SeatChip[]; testID: string; styles: Styles; colors: ThemeColors }) {
  const chipStyle = (state: SeatChip['state']) =>
    state === 'you'
      ? { backgroundColor: colors.accent }
      : state === 'playoff'
        ? { backgroundColor: colors.successMuted }
        : { backgroundColor: 'rgba(127,127,127,0.16)' };
  return (
    <View style={{ gap: spacing.xs }} testID={testID}>
      <View style={styles.seatHead}>
        <AppText style={styles.seatLabel}>{label}</AppText>
        <AppText style={styles.muted}>{note}</AppText>
      </View>
      <View style={styles.seatRow} accessibilityLabel={`${label} seats`}>
        {chips.map((chip) => (
          <View key={chip.n} style={[styles.seat, chipStyle(chip.state)]} accessibilityState={{ selected: chip.state === 'you' }}>
            <AppText style={[styles.seatText, chip.state === 'you' ? { color: colors.onAccent } : chip.state === 'out' ? { color: colors.textSecondary } : null]}>{chip.n}</AppText>
          </View>
        ))}
      </View>
    </View>
  );
}

function RankBar({ bar, styles, colors }: { bar: RankBarView; styles: Styles; colors: ThemeColors }) {
  const positive = bar.tone === 'positive';
  return (
    <View style={styles.bar} testID={`rank-bar-${bar.key}`}>
      <View style={styles.seatHead}>
        <AppText style={styles.barLabel}>{bar.label}</AppText>
        <AppText style={[styles.barRank, { color: positive ? colors.success : colors.textSecondary }]}>{bar.rankText}</AppText>
      </View>
      <View style={styles.track} accessibilityRole="progressbar" accessibilityLabel={`${bar.label} rank`} accessibilityValue={{ min: 0, max: 100, now: Math.round(bar.fill * 100) }}>
        <View style={[styles.fill, { width: `${Math.round(bar.fill * 100)}%`, backgroundColor: positive ? colors.success : colors.textTertiary }]} />
      </View>
    </View>
  );
}

/** The one focal card: where you stand by record and by roster strength, plus how each part of the roster ranks. */
export function RankingsHero({ teams, myRosterId, playoffTeams, weekLabel, standingsAvailable }: { teams: TeamRanking[]; myRosterId: string; playoffTeams: number | null | undefined; weekLabel: string | undefined; standingsAvailable: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const me = myRosterId ? teams.find((team) => team.roster_id === myRosterId) : undefined;
  if (!me) return null;
  const view = rankingsHeroView(me, teams.length, { playoffTeams, weekLabel, standingsAvailable });
  return (
    <HeroCard testID="your-standing" kicker={view.kicker} title={view.title} subtitle={view.subtitle}>
      {view.standingsSeat ? <Seats {...view.standingsSeat} testID="seats-standings" styles={styles} colors={colors} /> : null}
      <Seats {...view.powerSeat} testID="seats-power" styles={styles} colors={colors} />
      {view.playoffLine ? <AppText style={styles.muted}>{view.playoffLine}</AppText> : null}
      <View style={styles.barGrid}>
        {view.bars.map((bar) => <RankBar key={bar.key} bar={bar} styles={styles} colors={colors} />)}
      </View>
    </HeroCard>
  );
}

function TeamRow({ team, view, total, myRosterId, avatarId, onOpen, divider, styles, colors }: { team: TeamRanking; view: RankingsView; total: number; myRosterId: string; avatarId: string | undefined; onOpen?: (team: TeamRanking) => void; divider: boolean; styles: Styles; colors: ThemeColors }) {
  const row = rankingsRowView(team, view, total, myRosterId);
  const signals = rankingsRowSignals(team);
  return (
    <PressableScale
      onPress={onOpen ? () => onOpen(team) : undefined}
      disabled={!onOpen}
      accessibilityRole={onOpen ? 'button' : undefined}
      accessibilityLabel={`${row.name}, ${row.rankText}, ${row.metric} ${row.metricLabel}${onOpen ? '. Open manager profile' : ''}`}
      testID={`rankings-row-${team.roster_id}`}
      style={[styles.row, divider && styles.rowDivider, row.mine && styles.rowMine]}
    >
      <AppText style={styles.rowRank}>{row.rankText}</AppText>
      <TeamAvatar avatarId={avatarId} name={row.name} size={40} />
      <View style={styles.rowMain}>
        <View style={styles.nameRow}>
          <AppText style={styles.rowName}>{row.name}</AppText>
          {row.mine ? <Tag label={RANKINGS_COPY.you} tone="positive" /> : null}
        </View>
        <AppText style={styles.muted}>{row.sub}</AppText>
        {signals.length > 0 ? <AppText style={styles.signals}>{signals.join(' · ')}</AppText> : null}
      </View>
      <View style={styles.metricCol}>
        <AppText style={[styles.metric, { color: row.tone === 'positive' ? colors.success : colors.textPrimary }]}>{row.metric}</AppText>
        <AppText style={styles.metricLabel}>{row.metricLabel}</AppText>
      </View>
    </PressableScale>
  );
}

/** "Top 3 and you": the leaders and your own row, with a "See all N teams" row that expands the rest in place. */
export function TopAndYouList({ teams, view, myRosterId, avatarIdByRoster, onOpenTeam }: { teams: TeamRanking[]; view: RankingsView; myRosterId: string; avatarIdByRoster: Record<string, string>; onOpenTeam?: (team: TeamRanking) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const ordered = orderTeams(teams, view);
  const total = ordered.length;
  const { head, pinned, rest } = topAndYou(ordered, myRosterId);
  const canExpand = rest.length > 0;
  const gap = hasGap(ordered, pinned);
  const renderRow = (team: TeamRanking, divider: boolean) => (
    <TeamRow key={team.roster_id} team={team} view={view} total={total} myRosterId={myRosterId} avatarId={avatarIdByRoster[team.roster_id]} onOpen={onOpenTeam} divider={divider} styles={styles} colors={colors} />
  );
  return (
    <View style={{ gap: spacing.sm }} testID="top-and-you">
      <SectionTitle icon="standings" topic="rankings" right={<AppText style={styles.count}>{teamsCountLabel(total)}</AppText>}>{RANKINGS_COPY.topAndYou}</SectionTitle>
      <GlassCard padding="sm">
        {head.map((team, i) => renderRow(team, i < head.length - 1 || open))}
        {canExpand ? <Collapse open={open}>{rest.map((team, i) => renderRow(team, i < rest.length - 1))}</Collapse> : null}
        {!open && pinned ? (
          <>
            {gap ? <AppText style={styles.gap} accessibilityElementsHidden importantForAccessibility="no">...</AppText> : null}
            {renderRow(pinned, false)}
          </>
        ) : null}
        {canExpand ? (
          <PressableScale onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={seeAllTeamsLabel(total, open)} style={styles.expandRow} testID="rankings-expand">
            <AppText style={styles.expandLabel}>{seeAllTeamsLabel(total, open)}</AppText>
            <AppText style={styles.muted}>{open ? null : `${moreTeamsLabel(total)}  `}<Icon name="chevron-right" size="sm" color={colors.textSecondary} /></AppText>
          </PressableScale>
        ) : null}
      </GlassCard>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    muted: { fontSize: FS.bodySm, color: colors.textSecondary },
    signals: { fontSize: FS.caption, color: colors.textTertiary, marginTop: 2 },
    count: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary },
    seatHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm },
    seatLabel: { fontSize: FS.body, fontWeight: '600', color: colors.textPrimary },
    seatRow: { flexDirection: 'row', gap: 4 },
    seat: { flex: 1, minHeight: 30, minWidth: 0, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center' },
    seatText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    barGrid: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md, rowGap: spacing.sm },
    bar: { width: '47%', flexGrow: 1, gap: 4 },
    barLabel: { fontSize: FS.bodySm, color: colors.textPrimary },
    barRank: { fontSize: FS.bodySm, fontWeight: '700' },
    track: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: 'rgba(127,127,127,0.18)' },
    fill: { height: 6, borderRadius: 3 },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm, paddingHorizontal: spacing.sm, minHeight: 64 },
    rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    rowMine: { borderRadius: radii.md, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.accentMuted },
    rowRank: { minWidth: 34, fontSize: FS.body, fontWeight: '700', color: colors.textSecondary },
    rowMain: { flex: 1, minWidth: 0 },
    nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.xs },
    rowName: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary, flexShrink: 1 },
    metricCol: { alignItems: 'flex-end' },
    metric: { fontSize: FS.title, fontWeight: '700' },
    metricLabel: { fontSize: FS.label, color: colors.textSecondary },
    gap: { textAlign: 'center', fontSize: FS.bodySm, color: colors.textSecondary, paddingVertical: 2 },
    expandRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.sm },
    expandLabel: { fontSize: FS.bodySm, fontWeight: '600', color: colors.accent },
  });
}
