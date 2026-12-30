import { TERMS } from '../lib/terms';
import { openInsight } from '../lib/insightNav';
import ModuleMore from './ModuleMore';
import type { InsightKey } from '../lib/insightLinks';
import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Icon from './Icon';

import AccentCard from './AccentCard';
import AppText from './AppText';
import CompactModule from './CompactModule';
import { type StatStripItem } from './DashboardStatRow';
import { StatStripModule } from './ModuleTemplates';
import ToneBadge from './ToneBadge';
import SectionHeading from './SectionHeading';
import { useThemeMode } from '../context/ThemeModeContext';
import type { DashboardItem, TeamRanking, TeamSnapshot } from '../lib/api';
import { useExperienceCopy } from '../context/ExperienceLevelContext';
import { formatRank, rankFill } from '../lib/percentile';
import { leagueAverageAge } from '../lib/teamStatus';
import type { DashboardAttentionEntry } from '../lib/dashboardLayout';
import { radii, spacing, type ThemeColors, FS } from '../theme';

type Navigate = (name: string, params?: object) => void;

const ATTENTION_ROUTE: Record<string, string> = {
  trade_hub: 'Trades',
  waivers: 'Waivers',
  my_team: 'MyTeam',
};

/** Which screen a "Needs attention" entry opens (shared by the card and the status header's player rows). */
export function attentionEntryRoute(entry: DashboardAttentionEntry<DashboardItem>): string {
  if (entry.target === 'matchup') return 'Matchup';
  if (entry.target === 'gm_plan' || !entry.item) return 'GmPlan';
  return ATTENTION_ROUTE[entry.item.destination] ?? 'GmPlan';
}

/**
 * "Needs attention": the few urgent items, one line each, each opening where it
 * is handled. Urgency is read only from existing fields
 * (lib/dashboardLayout.ts buildNeedsAttention). Mirrors web DashboardNeedsAttention.
 */
export function DashboardNeedsAttention({
  entries,
  leagueId,
  leagueName,
  onNavigate,
}: {
  entries: DashboardAttentionEntry<DashboardItem>[];
  leagueId: string;
  leagueName: string;
  onNavigate: Navigate;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (entries.length === 0) return null;
  const routeFor = attentionEntryRoute;
  return (
    <View style={styles.block}>
      <SectionHeading title="Needs attention" />
      <AccentCard accent={colors.danger} compact>
        {entries.map((entry, index) => (
          <Pressable
            key={`${entry.source}-${index}`}
            accessibilityRole="button"
            accessibilityLabel={`${entry.headline}. ${entry.why}`}
            onPress={() => onNavigate(routeFor(entry), { leagueId, leagueName })}
            style={[styles.attentionRow, index > 0 && styles.attentionDivider]}
          >
            <View style={styles.attentionBadge}>
              <ToneBadge label={entry.badge} color={colors.danger} size="xs" />
            </View>
            <View style={styles.attentionText}>
              <AppText style={styles.holdHeadline} numberOfLines={2}>
                {entry.headline}
              </AppText>
              <AppText style={styles.holdWhy}>
                {entry.why}
              </AppText>
            </View>
            <Icon name="chevron-right" size="sm" color={colors.accent} />
          </Pressable>
        ))}
      </AccentCard>
    </View>
  );
}

/**
 * My Team on the Dashboard: the league ranks and roster-health facts the
 * "Your team right now" hero does not carry (record, standing and odds live
 * there). Each tile adds context only when the data exists: team count and
 * league-average age come from the team-rankings response. Mirrors web
 * DashboardContent buildTeamStats.
 */
export function DashboardTeamStats({
  snapshot,
  teams,
  leagueId,
  leagueName,
  onNavigate,
  onOpen,
}: {
  snapshot: TeamSnapshot;
  teams: TeamRanking[] | null;
  leagueId: string;
  leagueName: string;
  onNavigate: Navigate;
  /** Trailing "Open ›" link to the My Team screen. */
  onOpen?: () => void;
}) {
  const { colors } = useThemeMode();
  const copy = useExperienceCopy();
  const open = (key: InsightKey) => openInsight(onNavigate, key, leagueId, leagueName);
  const ofTeams = teams && teams.length > 1 ? `of ${teams.length} teams` : null;
  const leagueAge = leagueAverageAge(teams);
  const rank = (label: string, icon: StatStripItem['icon'], iconColor: string, value: number | null | undefined, tied: boolean, onPress: () => void): StatStripItem => ({
    label,
    icon,
    iconColor,
    value: value != null ? formatRank(value, tied) : '—',
    note: value != null ? ofTeams : null,
    fill: rankFill(value, teams && teams.length > 1 ? teams.length : null),
    onPress,
  });
  const items: StatStripItem[] = [
    rank(TERMS.thisSeason, 'trophy-outline', colors.accent, snapshot.power_rank, !!snapshot.power_rank_tied, open('power')),
    rank(TERMS.longTerm, 'shield-outline', colors.violet, snapshot.franchise_rank, !!snapshot.franchise_rank_tied, open('franchise')),
    rank('Starter Strength', 'link-outline', colors.success, snapshot.starter_rank, !!snapshot.starter_rank_tied, open('starter')),
    rank('Bench Strength', 'layers-outline', colors.opportunity, snapshot.bench_rank, !!snapshot.bench_rank_tied, open('bench')),
    {
      label: copy.label('averageAge', 'Avg Age'),
      icon: 'hourglass-outline',
      iconColor: colors.textSecondary,
      value: snapshot.average_age != null ? snapshot.average_age.toFixed(1) : '—',
      note: snapshot.average_age != null && leagueAge ? `League avg ${leagueAge}` : null,
      onPress: open('age'),
    },
  ];
  return (
    <StatStripModule
      id="today.team"
      title="My Team"
      items={items}
      info={{ glossary: ['powerRank', 'franchiseRank', 'averageAge', 'starterStrength', 'benchStrength'] }}
      footer={onOpen ? <ModuleMore label="Open My Team" onPress={onOpen} /> : null}
    />
  );
}

/**
 * Secondary modules, collapsed (twin of nothing on web: web's Today has no More): the storylines, quick actions and standings
 * strips keep their place inside. League activity and the mini-games moved to the League tab (screens/TeamsScreen.tsx), and
 * the League type control lives on My Team's league settings.
 */
export function DashboardMore({ children }: { children?: React.ReactNode }) {
  return (
    <CompactModule id="today.more" title="More" testID="dashboard-more" tone="muted" parts={[{ key: "a", text: "Also today, quick actions, standings" }]}>
      {children}
    </CompactModule>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    block: { gap: spacing.md },
    attentionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, paddingVertical: spacing.sm },
    attentionDivider: { borderTopWidth: 1, borderTopColor: colors.border },
    attentionBadge: { width: 88, alignItems: 'flex-start' },
    attentionText: { flex: 1, minWidth: 0 },
    deadlineNote: { fontSize: FS.label, color: colors.textTertiary },
    holdHeadline: { flexShrink: 1, fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    holdWhy: { fontSize: FS.label, color: colors.textSecondary },
    link: { fontSize: FS.body, fontWeight: '700', color: colors.accent },
    moreHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 44,
      paddingHorizontal: spacing.md,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    moreHint: { flex: 1, textAlign: 'right', marginRight: spacing.sm, fontSize: FS.caption, color: colors.textTertiary },
    moreTitle: { fontSize: FS.bodySm, fontWeight: '700', letterSpacing: 0.5, color: colors.textPrimary },
    moreBody: { gap: spacing.lg, paddingTop: spacing.md },
  });
}
