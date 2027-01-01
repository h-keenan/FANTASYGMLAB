import React, { useMemo } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import Icon from './Icon';

import AccentCard from './AccentCard';
import AppText from './AppText';
import Button from './Button';
import PlayerIdentityRow from './PlayerIdentityRow';
import PressableScale from './PressableScale';
import RecapReadyCard from './RecapReadyCard';
import type { AlertItem, RankedPlayer, RosterRelationship } from '../lib/api';
import type { useRosterAlerts } from '../lib/useRosterAlerts';
import { useThemeMode } from '../context/ThemeModeContext';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import { eventBadgeColors } from '../lib/eventBadgeColors';
import { simAlertTarget } from '../lib/simAlerts';
import type { RootStackParamList } from '../navigation/RootNavigator';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const EVENT_BADGE_ICONS: Record<string, IconName> = {
  'injury/status': 'medkit-outline',
  transaction: 'swap-horizontal-outline',
  'role/depth chart': 'layers-outline',
  'off-field/drama': 'alert-circle-outline',
};

const EVENT_TYPE_LABELS: Record<string, string> = {
  'injury/status': 'Injury / Status',
  transaction: 'Transaction',
  'role/depth chart': 'Role / Depth Chart',
  'off-field/drama': 'Off-Field',
};

function eventTypeLabel(eventType: string | null): string {
  if (!eventType) return 'Update';
  return (
    EVENT_TYPE_LABELS[eventType] ??
    eventType
      .split('/')
      .map((part) => part.replace(/\b\w/g, (c) => c.toUpperCase()))
      .join(' / ')
  );
}

const ROSTER_RELATIONSHIP_LABEL: Record<Exclude<RosterRelationship, null>, string> = {
  starter: 'Starter',
  bench: 'Bench',
  taxi: 'Taxi',
  ir: 'IR',
};

function rosterRelationshipColor(colors: ThemeColors): Record<Exclude<RosterRelationship, null>, string> {
  return {
    starter: colors.success,
    bench: colors.textSecondary,
    taxi: colors.violet,
    ir: colors.danger,
  };
}

export { NOT_READY_MESSAGES } from '../lib/useRosterAlerts';

function relativeTime(publishedTs: number | null): string {
  if (!publishedTs) return '';
  const seconds = Date.now() / 1000 - publishedTs;
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

interface AlertGroup {
  eventType: string | null;
  alerts: AlertItem[];
}

/**
 * Clusters consecutive alerts that share the same event_type into one group.
 * Keeps the feed's existing chronological order intact (only adjacent runs
 * merge), so a burst of same-type news shares one surface with dividers
 * instead of repeating an identical bordered card per item — the alert TYPE
 * is still communicated per-row via semantic color/icon, not by splitting
 * unrelated types into separate boxes (Magna Carta §12).
 */
function groupAlertsByType(items: AlertItem[]): AlertGroup[] {
  const groups: AlertGroup[] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && last.eventType === item.event_type) {
      last.alerts.push(item);
    } else {
      groups.push({ eventType: item.event_type, alerts: [item] });
    }
  }
  return groups;
}

/**
 * The full roster-news feed behind Today's News row (the row shows the newest item; this is "all alerts"): the watchlist
 * rows first, the weekly recap / roundup cards, then every alert about YOUR rostered players, grouped by type. League-wide
 * headlines never appear. The feed is read once by the screen (lib/useRosterAlerts.ts) for both the row and this panel.
 * Web twin: components/DashboardAlerts.tsx.
 */
export default function AlertsSection({
  leagueId,
  leagueName,
  alerts,
  watchBody,
}: {
  leagueId: string;
  leagueName: string;
  alerts: Pick<ReturnType<typeof useRosterAlerts>, 'rostered' | 'roundupNotice' | 'recapReadyWeek' | 'markRead'>;
  /** The watchlist rows, shown at the top of the panel. */
  watchBody?: React.ReactNode;
}) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { rostered, roundupNotice, recapReadyWeek, markRead } = alerts;
  const groupedAlerts = useMemo(() => groupAlertsByType(rostered), [rostered]);

  const unread = rostered.filter((item) => !item.read);

  const openAndMarkRead = (item: AlertItem) => {
    if (!item.read) markRead(item.alert_key);
    const sim = simAlertTarget(item);
    if (sim) {
      // A Fantasy Sim league alert opens its own screen in the app, never a web page.
      (navigation.navigate as (screen: string, params?: object) => void)(sim.screen, sim.params);
      return;
    }
    if (item.link) void Linking.openURL(item.link);
    else openPlayer(item);
  };

  const openPlayer = (item: AlertItem) => {
    if (!item.matched_player_id || !item.matched_player) return;
    const player: RankedPlayer = {
      player_id: item.matched_player_id,
      name: item.matched_player,
      position: null,
      team: null,
      age: null,
      status: null,
      injury_status: null,
      tier: null,
      score: null,
      overall_rank: null,
      position_rank: null,
      rank_unavailable_reason: null,
      opportunity_label: null,
    };
    openQuickView(player, { leagueId, leagueName });
  };

  return (
    <View style={styles.fullFeed} testID="dashboard-alerts">
      {watchBody}
      {recapReadyWeek != null ? (
        <RecapReadyCard week={recapReadyWeek} onPress={() => navigation.navigate('News', { initialTab: 'league', leagueId, leagueName })} />
      ) : null}
      {roundupNotice ? (
        <RecapReadyCard
          week={roundupNotice.week}
          title={roundupNotice.title}
          subtitle={roundupNotice.body}
          icon="stats-chart-outline"
          onPress={() => navigation.navigate('News', { initialTab: 'league', leagueId, leagueName, recapsTab: 'roundup', week: roundupNotice.week })}
        />
      ) : null}
      {unread.length > 1 ? (
        <View style={styles.markAll}>
          <Button label="Mark all read" variant="ghost" size="sm" onPress={() => unread.forEach((item) => markRead(item.alert_key))} />
        </View>
      ) : null}
      {groupedAlerts.map((group) => {
        const accentColor = eventBadgeColors(colors)[group.eventType ?? ''] ?? colors.textSecondary;
        const icon = EVENT_BADGE_ICONS[group.eventType ?? ''] ?? 'information-circle-outline';
        return (
          <View key={`${group.eventType ?? 'other'}-${group.alerts[0]?.alert_key}`} style={styles.group}>
            <View style={styles.groupHeaderRow}>
              <View style={[styles.groupAccentBar, { backgroundColor: accentColor }]} />
              <Ionicons name={icon} size={13} color={accentColor} style={styles.groupIcon} />
              <AppText style={[styles.groupLabel, { color: accentColor }]} numberOfLines={1}>
                {eventTypeLabel(group.eventType)}
              </AppText>
            </View>
            <View style={styles.groupCards}>
              {group.alerts.map((alert) => (
                <AccentCard key={alert.alert_key} accent={alert.read ? colors.border : accentColor} compact>
                  <AlertRow alert={alert} showDivider={false} onPress={() => openAndMarkRead(alert)} onPressPlayer={() => openPlayer(alert)} />
                </AccentCard>
              ))}
            </View>
          </View>
        );
      })}
    </View>
  );
}

function AlertRow({
  alert,
  showDivider,
  onPress,
  onPressPlayer,
}: {
  alert: AlertItem;
  showDivider: boolean;
  onPress: () => void;
  onPressPlayer: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createRowStyles(colors), [colors]);
  const relationshipColors = rosterRelationshipColor(colors);
  // "Unconfirmed / speculative" used to sit in the same neutral gray line as
  // "Source: X", so a rumor read with the same visual confidence as a
  // confirmed report. Split out and given the same amber/bold caution
  // treatment PlayerDetailScreen's own news modal already uses for the
  // identical speculative flag (modalSpeculative) — not a new convention,
  // just applied consistently here too.
  const sourceBit = alert.source ? `Source: ${alert.source}` : null;
  // Alert rows have no visible affordance today (no chevron, no icon) even
  // though tapping one opens an external article — the Recap card in this
  // same list already signals "tap to open" with a trailing chevron, so
  // these rows looked like static text by comparison. Only show it when
  // there's actually somewhere to go: the article, or the player the alert
  // is about; with neither, a tap only marks it read.
  const opensSomething = Boolean(alert.link || alert.matched_player_id);

  return (
    <PressableScale accessibilityRole="button"
      style={[styles.row, showDivider && styles.rowDivider, alert.read && styles.rowRead]}
      onPress={onPress}
    >
      <View style={styles.metaRow}>
        {!alert.read ? <View style={styles.unreadDot} /> : null}
        {alert.roster_relationship ? (
          <View
            style={styles.relationshipPill}
          >
            <AppText
              style={[styles.relationshipPillText, { color: relationshipColors[alert.roster_relationship] }]}
            >
              {ROSTER_RELATIONSHIP_LABEL[alert.roster_relationship]}
            </AppText>
          </View>
        ) : null}
        <View style={styles.metaSpacer} />
        <AppText style={styles.time}>{relativeTime(alert.published_ts)}</AppText>
        {opensSomething ? (
          <View style={styles.linkChevron}><Icon name="chevron-right" size="sm" color={colors.textTertiary} /></View>
        ) : null}
      </View>
      {alert.matched_player ? (
        <PlayerIdentityRow
          playerId={alert.matched_player_id}
          name={alert.matched_player}
          position={alert.matched_player_position}
          team={alert.matched_player_team}
          tier={alert.matched_player_tier}
          onPress={alert.matched_player_id ? onPressPlayer : undefined}
        />
      ) : null}
      <AppText style={[styles.title, alert.read && styles.titleRead]} numberOfLines={2}>
        {alert.title}
      </AppText>
      {alert.summary ? (
        <AppText style={styles.summary}>
          {alert.summary}
        </AppText>
      ) : null}
      {alert.speculative ? <AppText style={styles.speculative}>Unconfirmed / speculative</AppText> : null}
      {sourceBit ? <AppText style={styles.footerMeta}>{sourceBit}</AppText> : null}
    </PressableScale>
  );
}

function createRowStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { paddingVertical: 0 },
    rowRead: { opacity: 0.6 },
    rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.xs },
    unreadDot: { width: 9, height: 9, borderRadius: 4.5, backgroundColor: colors.accent },
    relationshipPill: { paddingVertical: 1 },
    relationshipPillText: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1 },
    metaSpacer: { flex: 1 },
    time: { fontSize: FS.caption, color: colors.textTertiary },
    linkChevron: { marginLeft: spacing.xs },
    title: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary, marginTop: spacing.xs, marginBottom: 3 },
    titleRead: { fontWeight: '500', color: colors.textSecondary },
    summary: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20 },
    // Matches PlayerDetailScreen's modalSpeculative treatment for the same
    // flag — bold amber/"pending" tone (Magna Carta §3) rather than the
    // plain gray metadata line below it.
    speculative: { fontSize: FS.caption, color: colors.premium, fontWeight: '700', marginTop: spacing.xs },
    footerMeta: { fontSize: FS.caption, color: colors.textTertiary, marginTop: spacing.xs },
  });
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    fullFeed: { gap: spacing.md },
    markAll: { alignItems: 'flex-end' },
    group: { marginBottom: spacing.xs },
    groupHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.sm },
    groupAccentBar: { width: 3, height: 14, borderRadius: radii.pill },
    groupIcon: { marginLeft: -2 },
    groupLabel: { flex: 1, fontSize: FS.label, fontWeight: '700', letterSpacing: 0.1 },
    groupCards: { gap: spacing.sm },
  });
}
