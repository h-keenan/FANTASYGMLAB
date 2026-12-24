import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import AppText from './AppText';
import CompactPlayerModule from './CompactPlayerModule';
import { useThemeMode } from '../context/ThemeModeContext';
import type { InjuryImpactPlayer, TeamSnapshot } from '../lib/api';
import { TEAM_HEALTH_COPY, hasHealthContext, injuryImpactContextLine, teamHealthKeyInjuries, teamHealthTitle } from '../lib/teamHealthView';
import { spacing, type ThemeColors, FS } from '../theme';

export { hasHealthContext };

/** The "why" behind an injury-driven health flag: which injuries, and which
 * players are actually carrying the impact. Same already-computed fields web
 * shows as its "Key injuries:" caption plus the injury impact note.
 *
 * Shared between Next Move's Needs Attention group (where it renders as a
 * leading block inside a larger grouped surface, `last` controlling whether
 * the divider shows) and League Overview's standalone Injury Concerns
 * section (where it's the only thing in its own card, `last=true`) — same
 * data, same presentation, promoted into one component per
 * UI_HIERARCHY_DIRECTIVE §9/§10/§23 rather than duplicated per screen.
 */
export default function TeamHealthContextBlock({
  snapshot,
  last,
  onPlayerPress,
}: {
  snapshot: TeamSnapshot;
  last: boolean;
  onPlayerPress?: (player: InjuryImpactPlayer) => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const players = snapshot.top_injury_impact_players ?? [];
  const keyInjuries = teamHealthKeyInjuries(snapshot);
  const fallbackSummary = snapshot.top_injury_impact_summary?.trim() ?? '';

  return (
    <View style={[styles.healthBlock, !last && styles.groupDivider]}>
      <View style={styles.cardHeaderRow}>
        <Ionicons name="pulse-outline" size={15} color={colors.danger} style={styles.cardIcon} />
        <AppText style={[styles.cardLabel, { color: colors.danger }]} numberOfLines={1}>
          {teamHealthTitle(snapshot).toUpperCase()}
        </AppText>
      </View>
      {keyInjuries ? <AppText style={styles.healthSummary}>{keyInjuries}</AppText> : null}
      {players.length > 0 ? (
        <View style={styles.detailListGroup}>
          <AppText style={styles.detailListLabel}>{TEAM_HEALTH_COPY.drivingFlag}</AppText>
          {players.map((player, index) => (
            <CompactPlayerModule
              key={`${player.player_id || player.name}-${index}`}
              playerId={player.player_id || null}
              name={player.name}
              position={player.position || null}
              team={player.team || null}
              tier={player.tier || null}
              value={player.player_value_score}
              valueLabel="VALUE"
              contextLine={injuryImpactContextLine(player)}
              style={styles.injuryPlayerRow}
              onPress={player.player_id && onPlayerPress ? () => onPlayerPress(player) : undefined}
            />
          ))}
        </View>
      ) : fallbackSummary ? (
        <AppText style={styles.detailListItem}>{fallbackSummary}</AppText>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    groupDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.hairline },
    healthBlock: { paddingVertical: spacing.md, gap: spacing.sm },
    cardHeaderRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.xs },
    cardIcon: { marginRight: spacing.xs },
    cardLabel: { fontSize: FS.caption, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4 },
    healthSummary: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20 },
    detailListGroup: { gap: spacing.sm },
    detailListLabel: {
      fontSize: FS.caption,
      fontWeight: '700',
      color: colors.textTertiary,
      textTransform: 'uppercase',
      letterSpacing: 0.4,
      marginBottom: 2,
    },
    detailListItem: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20 },
    injuryPlayerRow: { paddingVertical: spacing.xs },
  });
}
