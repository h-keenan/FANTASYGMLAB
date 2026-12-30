import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useIsFocused, useNavigation } from '@react-navigation/native';

import AppText from './AppText';
import Icon from './Icon';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { useAppFooterOwnsOrb } from '../lib/appFooterChrome';
import { bottomTabBadgeText } from '../lib/bottomNav';
import { isEspnLeagueId } from '../lib/leaguePlatform';
import { requestOrbMenu, requestOrbSearch } from '../lib/orbEvents';
import { pageMenuRows } from '../lib/pageMenuRows';
import { useUnreadAlerts } from '../lib/useUnreadAlerts';
import { FS, radii, spacing, type ThemeColors } from '../theme';

/**
 * The right side of every page header, the website's: search, and inside a league the alerts bell. The menu lives in the bottom bar
 * (More); a page with no bar (no league yet, a tablet) keeps a menu button here so it is always one tap away.
 */
export default function HeaderActions({ leagueId, leagueName }: { leagueId?: string; leagueName?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const navigation = useNavigation<{ navigate: (name: string, params?: object) => void }>();
  const barOwnsMenu = useAppFooterOwnsOrb();
  const hasAlerts = Boolean(leagueId) && !isEspnLeagueId(leagueId ?? '');
  // The one shared unread read (lib/useUnreadAlerts.ts): only the page on screen asks, so the kept-alive pages' headers start nothing.
  const focused = useIsFocused();
  const unread = useUnreadAlerts(leagueId, focused && hasAlerts);
  const badge = hasAlerts ? bottomTabBadgeText(unread) : null;
  return (
    <View style={styles.row}>
      <PressableScale style={styles.button} accessibilityRole="button" accessibilityLabel="Search players and pages" testID="header-search" onPress={requestOrbSearch}>
        <Icon name="search" size="md" color={colors.textPrimary} />
      </PressableScale>
      {hasAlerts ? (
        <PressableScale
          style={styles.button}
          accessibilityRole="button"
          accessibilityLabel={badge ? `Alerts, ${unread} unread` : 'Alerts'}
          accessibilityHint="Opens the news about your players"
          testID="header-alerts"
          onPress={() => navigation.navigate('Dashboard', { leagueId, leagueName, focus: 'alerts' })}
        >
          <Icon name="bell" size="md" color={colors.textPrimary} />
          {badge ? (
            <View style={styles.badge} accessibilityElementsHidden importantForAccessibility="no">
              <AppText style={styles.badgeText} maxFontSizeMultiplier={1}>{badge}</AppText>
            </View>
          ) : null}
        </PressableScale>
      ) : null}
      {barOwnsMenu ? null : (
        <PressableScale style={styles.button} accessibilityRole="button" accessibilityLabel="Menu" accessibilityHint="Leagues, pages, news and account" testID="header-menu" onPress={() => requestOrbMenu(pageMenuRows())}>
          <Icon name="more" size="md" color={colors.textPrimary} />
        </PressableScale>
      )}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center' },
    button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill },
    badge: { position: 'absolute', top: 3, right: 3, minWidth: 16, height: 16, paddingHorizontal: spacing.xs, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
    badgeText: { fontSize: FS.caption, lineHeight: 14, fontWeight: '800', color: colors.onAccent },
  });
}
