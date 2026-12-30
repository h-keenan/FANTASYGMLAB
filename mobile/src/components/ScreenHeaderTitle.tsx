import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRoute } from '@react-navigation/native';

import AppText from './AppText';
import Icon from './Icon';
import LeagueCrest from './LeagueCrest';
import { LENS_LABELS } from './EvaluationLensHeaderButton';
import { LeagueSwitcher } from './LeagueSwitcherHeaderButton';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { useValuationLens } from '../context/ValuationLensContext';
import { headerContextFor, identitySublineFor } from '../lib/headerContext.model';
import { FS, spacing, type ThemeColors } from '../theme';

/**
 * The header's title, twin of web's ShellHeader. On a page the bottom bar names, the league is the title: crest, name and your value view
 * under it, one tap opens the league switcher (the same sheet and switch action as the menu). On any other page the page's name is the
 * title and the league is a small crest beside it that opens the same switcher. Outside a league it is plain text.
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
  const { lens } = useValuationLens(leagueId);
  const [open, setOpen] = useState(false);
  const lensLabel = LENS_LABELS.find((o) => o.value === lens)?.label ?? 'Dynasty';
  const subline = identitySublineFor(headerContextFor(null), lensLabel);
  const button = {
    onPress: () => setOpen(true),
    accessibilityRole: 'button',
    accessibilityLabel: `${league}${!screen && subline ? `, ${subline}` : ''}. Switch league`,
    accessibilityHint: 'Opens your leagues',
    testID: 'header-league-switch',
  } as const;
  return (
    <>
      {screen ? (
        <View style={styles.detail}>
          <PlainTitle text={screen} />
          <PressableScale {...button} style={styles.crest}>
            <LeagueCrest leagueId={leagueId} name={league} size={28} />
          </PressableScale>
        </View>
      ) : (
        <PressableScale {...button} style={styles.identity}>
          <LeagueCrest leagueId={leagueId} name={league} size={32} />
          <View style={styles.text}>
            <AppText style={styles.name} numberOfLines={1} maxFontSizeMultiplier={1.2}>
              {league}
            </AppText>
            <View style={styles.sublineRow}>
              {subline ? (
                <AppText style={styles.subline} maxFontSizeMultiplier={1.2}>
                  {subline}
                </AppText>
              ) : null}
              <Icon name="chevron-down" size="sm" color={colors.textSecondary} />
            </View>
          </View>
        </PressableScale>
      )}
      <LeagueSwitcher leagueId={leagueId} leagueName={league} controlled={{ open, onClose: () => setOpen(false) }} />
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    detail: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
    fill: { flexShrink: 1, flexGrow: 1 },
    crest: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    identity: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, maxWidth: '100%' },
    text: { flexShrink: 1, minWidth: 0 },
    name: { fontSize: FS.body, lineHeight: 19, fontWeight: '700', color: colors.textPrimary },
    sublineRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
    subline: { fontSize: FS.caption, lineHeight: 15, fontWeight: '600', color: colors.textSecondary },
  });
}
