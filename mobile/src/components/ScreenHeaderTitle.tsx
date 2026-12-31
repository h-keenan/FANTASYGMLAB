import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRoute } from '@react-navigation/native';

import AppText from './AppText';
import PlaceButton from './PlaceButton';
import PlaceSwitcherSheet from './PlaceSwitcherSheet';
import { useThemeMode } from '../context/ThemeModeContext';
import { FS, type ThemeColors } from '../theme';

/**
 * The header's title, twin of web's ShellHeader. On a page the bottom bar names, the league is the title: the header button (crest, name and
 * your value view under it, components/PlaceButton.tsx), one tap opens the switcher (components/PlaceSwitcherSheet.tsx). On any other page the
 * page's name is the title and the league is a small crest beside it that opens the same switcher. Outside a league it is plain text.
 */
export default function ScreenHeaderTitle({ screen, league }: { screen: string; league?: string }) {
  const route = useRoute();
  const leagueId = (route.params as { leagueId?: unknown } | undefined)?.leagueId;
  if (league && typeof leagueId === 'string' && leagueId) return <LeagueTitle screen={screen} league={league} leagueId={leagueId} />;
  return <PlainTitle text={screen || league || ''} />;
}

function PlainTitle({ text }: { text: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return text ? (
    <AppText style={[styles.name, styles.fill]} accessibilityRole="header" numberOfLines={1} maxFontSizeMultiplier={1.3}>
      {text}
    </AppText>
  ) : null;
}

function LeagueTitle({ screen, league, leagueId }: { screen: string; league: string; leagueId: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const place = { kind: 'league', leagueId, leagueName: league } as const;
  return (
    <>
      {screen ? (
        <View style={styles.detail}>
          <PlainTitle text={screen} />
          <PlaceButton compact place={place} onOpen={() => setOpen(true)} />
        </View>
      ) : (
        <PlaceButton place={place} onOpen={() => setOpen(true)} />
      )}
      <PlaceSwitcherSheet open={open} onClose={() => setOpen(false)} place={place} />
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    detail: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
    fill: { flexShrink: 1, flexGrow: 1 },
    name: { fontSize: FS.body, lineHeight: 19, fontWeight: '700', color: colors.textPrimary },
  });
}
