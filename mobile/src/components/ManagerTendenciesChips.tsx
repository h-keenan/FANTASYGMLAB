import React, { useEffect, useMemo } from 'react';
import { closeOverlaysThen } from '../lib/afterOverlays';
import { StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useQuery } from '@tanstack/react-query';

import { Ionicons } from '@expo/vector-icons';

import AppText from './AppText';
import ToneBadge from './ToneBadge';
import { api } from '../lib/api';
import { trackUse } from '../lib/analytics';
import { findManagerRow, headlineChips } from '../lib/managerTendencies';
import { queryKeys } from '../lib/queryKeys';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';

/**
 * Compact "How this manager trades" chips for a trade partner. Uses the one
 * league-wide summary request (react-query cached, shared by every card);
 * free users get a one-line Premium link, no readable signals renders nothing.
 */
export default function ManagerTendenciesChips({
  leagueId,
  teamName,
  rosterId,
}: {
  leagueId: string;
  teamName: string;
  rosterId?: string | number;
}) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const query = useQuery({
    queryKey: queryKeys.managerTendencies(leagueId),
    queryFn: () => api.getManagerTendencies(leagueId),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const data = query.data;
  const chipList = data?.is_premium ? headlineChips(findManagerRow(data, teamName, rosterId)?.headline) : [];
  const state = !data ? null : !data.is_premium ? 'locked' : chipList.length > 0 ? 'chips' : null;
  useEffect(() => {
    if (state === 'chips') trackUse('manager_tendencies', 'viewed', { leagueId, tier: 'pro' });
    else if (state === 'locked') trackUse('manager_tendencies', 'gate_seen', { leagueId, tier: 'free' });
  }, [state, leagueId]);
  if (!data) return null;

  if (!data.is_premium) {
    return (
      <PressableScale
        onPress={() => {
          trackUse('manager_tendencies', 'upsell_tapped', { leagueId, tier: 'free' });
          closeOverlaysThen(() => navigation.navigate('Paywall'));
        }}
        hitSlop={6}
        accessibilityRole="link"
        style={styles.upsellRow}
      >
        <Ionicons name="lock-closed-outline" size={14} color={colors.premium} />
        <AppText style={styles.upsell}>How this manager trades</AppText>
        <ToneBadge label="Pro" color={colors.premium} size="xs" />
      </PressableScale>
    );
  }
  const chips = headlineChips(findManagerRow(data, teamName, rosterId)?.headline);
  if (chips.length === 0) return null;
  return (
    <View style={styles.block} accessibilityLabel="How this manager trades">
      <AppText style={styles.label}>Their history</AppText>
      <View style={styles.row}>
        {chips.map((chip) => (
          <View key={chip} style={styles.chip}>
            <AppText style={styles.chipText} numberOfLines={1}>
              {chip}
            </AppText>
          </View>
        ))}
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    block: { gap: spacing.xs, marginTop: spacing.xs },
    row: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.xs, rowGap: spacing.xs },
    label: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary },
    chip: {
      minHeight: 28,
      justifyContent: 'center',
      maxWidth: '100%',
      paddingHorizontal: spacing.sm,
      paddingVertical: 3,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.glassBorder,
      backgroundColor: colors.glass,
    },
    chipText: { fontSize: FS.caption, fontWeight: '600', color: colors.textSecondary },
    upsellRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.xs },
    upsell: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
  });
}
