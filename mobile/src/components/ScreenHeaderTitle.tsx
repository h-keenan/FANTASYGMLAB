import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRoute } from '@react-navigation/native';

import AppText from './AppText';
import Icon from './Icon';
import LeagueCrest from './LeagueCrest';
import { LeagueSwitcher } from './LeagueSwitcherHeaderButton';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import type { ThemeColors } from '../theme';

import { FS, spacing } from '../theme';
/**
 * The app header's title, twin of web's ShellHeader. Inside a league the league is a button (crest, name, chevron): tap it for the
 * league switcher (the same sheet and the same switch action as the menu, which resets every tab to the new league). On a tab page
 * (the bottom bar names the page) that button is the whole title, like web's root template; on a detail page the page name sits on top
 * and the small league button under it. Outside a league (no leagueId on the route) it is plain text.
 */
export default function ScreenHeaderTitle({ screen, league }: { screen: string; league?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const route = useRoute();
  const leagueId = (route.params as { leagueId?: unknown } | undefined)?.leagueId;
  const switchable = typeof leagueId === 'string' && leagueId.length > 0 && Boolean(league);
  const [open, setOpen] = useState(false);
  const root = !screen;
  return (
    <View style={styles.container}>
      {screen ? (
        <AppText style={styles.screen} numberOfLines={1}>
          {screen}
        </AppText>
      ) : null}
      {league && switchable ? (
        <>
          <PressableScale
            onPress={() => setOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={`${league}. Switch league`}
            accessibilityHint="Opens your leagues"
            hitSlop={{ top: 10, bottom: 10, left: 8, right: 8 }}
            style={[styles.switch, root ? styles.switchRoot : styles.switchSub]}
            testID="header-league-switch"
          >
            <LeagueCrest leagueId={leagueId as string} name={league} size={root ? 26 : 16} />
            <AppText style={root ? styles.leagueRoot : styles.league} numberOfLines={1}>
              {root ? league : league.toUpperCase()}
            </AppText>
            <Icon name="chevron-down" size="sm" color={colors.textSecondary} />
          </PressableScale>
          <LeagueSwitcher leagueId={leagueId as string} leagueName={league} controlled={{ open, onClose: () => setOpen(false) }} />
        </>
      ) : league ? (
        <AppText style={screen ? styles.league : styles.screen} numberOfLines={1}>
          {screen ? league.toUpperCase() : league}
        </AppText>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: { alignItems: 'center', maxWidth: 240 },
    screen: { fontSize: FS.titleSm, fontWeight: '600', color: colors.textPrimary },
    switch: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2, maxWidth: 240 },
    switchRoot: { minHeight: 44 },
    switchSub: { minHeight: 24, marginTop: 1 },
    leagueRoot: { flexShrink: 1, fontSize: FS.titleSm, fontWeight: '600', color: colors.textPrimary },
    league: { flexShrink: 1, fontSize: FS.caption, fontWeight: '600', color: colors.textSecondary, letterSpacing: 0.8 },
  });
}
