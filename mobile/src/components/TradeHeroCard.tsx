import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import AppText from './AppText';
import TradeIdeaCard from './TradeIdeaCard';
import { useThemeMode } from '../context/ThemeModeContext';
import type { TradeIdea } from '../lib/api';
import { TRADE_HUB_COPY } from '../lib/tradeHeroView';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * The Trade hub's top idea (twin of web-next components/TradeHeroCard.tsx): the shared trade card (components/TradeCard.tsx) under a
 * short kicker. Share and "Details" are the card's own buttons; Details opens the rest of the idea in place.
 */
export default function TradeHeroCard({
  idea,
  leagueId,
  leagueName,
  navigation,
  highlighted = false,
}: {
  idea: TradeIdea;
  leagueId: string;
  leagueName: string;
  navigation: NativeStackNavigationProp<RootStackParamList>;
  /** Opened from a GM Plan idea about this hero (the hub highlights it); the card is always in full view. */
  highlighted?: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.wrap} testID="trade-hub-hero">
      <AppText style={styles.kicker}>{TRADE_HUB_COPY.heroKicker}</AppText>
      <TradeIdeaCard idea={idea} leagueId={leagueId} leagueName={leagueName} navigation={navigation} defaultOpen={highlighted} />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { gap: spacing.xs, marginBottom: spacing.md },
    kicker: { fontSize: FS.label, fontWeight: '600', color: colors.textSecondary },
  });
}
