import React, { useEffect, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import CompactModule from './CompactModule';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import PressableScale from './PressableScale';
import { useExperienceLevel } from '../context/ExperienceLevelContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { trackWeeklyItemTapped, trackWeeklyViewed } from '../lib/beginnerAnalytics';
import { beginnerWeeklySummary, beginnerWeeklyTitle, showsBeginnerWeekly, type BeginnerWeeklyItem } from '../lib/beginnerWeekly';
import { radii, spacing, type ThemeColors, FS } from '../theme';

export function beginnerWeeklyRoute(item: BeginnerWeeklyItem, leagueId: string, leagueName: string): { name: string; params: object } {
  if (item.target === 'waivers') return { name: 'Waivers', params: { leagueId, leagueName, ...(item.playerId ? { playerId: item.playerId } : {}) } };
  const swap = item.swap;
  return { name: 'Matchup', params: swap?.out?.id && swap.replacement?.id ? { leagueId, leagueName, plan: 'swap', out: swap.out.id, in: swap.replacement.id } : { leagueId, leagueName } };
}

/**
 * "Your 3 things this week" (twin of web-next's BeginnerWeeklyCard): ONE compact card on Today for new_to_fantasy and
 * beginner accounts only. Collapsed it is the title plus the first action; tap expands up to three plain actions, each
 * with a one-sentence why and a destination. Items come from lib/beginnerWeekly.ts (data Today already loads); a missing
 * item is left out.
 */
export default function BeginnerWeeklyCard({
  items,
  leagueId,
  leagueName,
  onNavigate,
}: {
  items: readonly BeginnerWeeklyItem[];
  leagueId: string;
  leagueName: string;
  onNavigate: (name: string, params: object) => void;
}) {
  const { level } = useExperienceLevel();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const visible = showsBeginnerWeekly(level) && items.length > 0;
  const keys = items.map((i) => i.key).join(',');
  useEffect(() => {
    if (visible) trackWeeklyViewed(keys.split(','));
  }, [visible, keys]);
  if (!visible) return null;
  return (
    <CompactModule
      id="today.beginner_weekly"
      testID="beginner-weekly"
      title={beginnerWeeklyTitle(items.length)}
      icon="today"
      parts={beginnerWeeklySummary(items).map((text, i) => ({ key: `p${i}`, text, strong: i === 0 }))}
    >
      <View>
        {items.map((item, i) => (
          <PressableScale
            key={item.key}
            accessibilityRole="button"
            accessibilityLabel={`${item.title}. ${item.why}`}
            onPress={() => {
              trackWeeklyItemTapped(item.key);
              const route = beginnerWeeklyRoute(item, leagueId, leagueName);
              onNavigate(route.name, route.params);
            }}
            style={[styles.row, i > 0 ? styles.divider : null]}
            testID={`beginner-weekly-${item.key}`}
          >
            <View style={styles.lead}>
              {item.player ? (
                <PlayerAvatarSlot player={item.player} tier="row" nonInteractive="the row is the tap target" />
              ) : (
                <View style={styles.vs}>
                  <AppText style={styles.vsText}>vs</AppText>
                </View>
              )}
            </View>
            <View style={styles.text}>
              <AppText style={styles.title}>{item.title}</AppText>
              <AppText style={styles.why}>{item.why}</AppText>
            </View>
            <AppText style={styles.arrow}>{'→'}</AppText>
          </PressableScale>
        ))}
      </View>
    </CompactModule>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, paddingVertical: spacing.sm },
    divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    lead: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
    vs: { width: 36, height: 36, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.glass, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder },
    vsText: { fontSize: FS.bodySm, fontWeight: '800', color: colors.accent },
    text: { flex: 1, minWidth: 0 },
    title: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    why: { fontSize: FS.bodySm, color: colors.textSecondary },
    arrow: { fontSize: FS.titleSm, color: colors.accent },
  });
}
