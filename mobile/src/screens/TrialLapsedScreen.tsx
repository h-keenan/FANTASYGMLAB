import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Button from '../components/Button';
import PressableScale from '../components/PressableScale';
import { Ionicons } from '@expo/vector-icons';
import AppText from '../components/AppText';
import AppBackground from '../components/AppBackground';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useOrbClearance } from '../lib/orbLayout';
import { useThemeMode } from '../context/ThemeModeContext';
import { spacing, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'TrialLapsed'>;

/**
 * One-time interstitial shown right after a free trial expires without
 * converting — greets the lapsed-trial moment directly instead of letting
 * someone just quietly hit individual feature locks one at a time (Zach,
 * 2026-10-16: "if they lapsed the trial we need a page to show them the new
 * deal"). Shown at most once per lapse — see lib/trialLapsedSeen.ts.
 *
 * Deliberately thin: the actual plans/pricing/purchase flow is Paywall's
 * job (one real purchase surface, not two), this screen is just the
 * greeting + the door into it.
 */
export default function TrialLapsedScreen({ navigation }: Props) {
  const orbClearance = useOrbClearance();
  // No navigation header on this modal, so the top safe area is this page's own to respect (status bar, notch, camera cutout).
  const insets = useSafeAreaInsets();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);

  return (
    <View style={styles.root}>
      <AppBackground />
      <View style={[styles.content, { paddingTop: insets.top + spacing.sm, paddingBottom: orbClearance }]}>
        <PressableScale accessibilityRole="button" style={styles.closeButton} onPress={() => navigation.goBack()} hitSlop={8}>
          <AppText style={styles.closeButtonText}>Not now</AppText>
        </PressableScale>

        <View style={styles.body}>
          <Ionicons name="time-outline" size={48} color={colors.premium} style={styles.icon} />
          <AppText style={styles.title}>Your free trial has ended</AppText>
          <AppText style={styles.subtitle}>
            Here's the new Pro pricing. Take a look before you decide.
          </AppText>
        </View>

        <View style={styles.glowWrap}>
          <Button label="See the new plans" onPress={() => navigation.replace('Paywall')} />
        </View>
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' },
    content: { flex: 1, paddingHorizontal: spacing.lg, justifyContent: 'space-between' },
    closeButton: { alignSelf: 'flex-end', minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'flex-end' },
    closeButtonText: { fontSize: FS.body, fontWeight: '600', color: colors.textSecondary },
    body: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
    icon: { marginBottom: spacing.sm },
    title: { fontSize: FS.headline, fontWeight: '800', color: colors.textPrimary, textAlign: 'center' },
    subtitle: {
      fontSize: FS.bodyLg,
      color: colors.textSecondary,
      textAlign: 'center',
      lineHeight: 23,
      paddingHorizontal: spacing.md,
    },
    glowWrap: { marginBottom: spacing.lg },
  });
}
