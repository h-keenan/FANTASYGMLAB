import React, { useMemo } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import { useThemeMode } from '../context/ThemeModeContext';
import { trialOfferLine, trialStatusNote, type TrialStatus } from '../lib/freeTrial';
import { radii, spacing, typography, type ThemeColors } from '../theme';

/**
 * The trial, said out loud, on the plans step and the paywall (one component, so both say the same thing).
 * Length and price come from the store product, never from here:
 *   offer: "7 days free, then $19.99/yr"
 *   used:  "You've already used the free trial on this Apple ID."
 *   check: the store would not say; we do not promise one.
 * Nothing renders while the store is still being asked (`ready` false) or when there is no trial to talk about.
 */
export default function TrialNote({
  status,
  ready,
  priceString,
  priceSuffix,
}: {
  status: TrialStatus;
  ready: boolean;
  priceString: string;
  priceSuffix: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (!ready || status.kind === 'none') return null;
  if (status.kind === 'offer') {
    return (
      <View style={styles.offer} testID="trial-note-offer" accessibilityRole="text">
        <AppText style={styles.offerText}>{trialOfferLine(status.trial, priceString, priceSuffix)}</AppText>
      </View>
    );
  }
  return (
    <AppText style={styles.note} testID={`trial-note-${status.kind}`}>
      {trialStatusNote(status, Platform.OS)}
    </AppText>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    offer: { alignSelf: 'stretch', paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radii.md, backgroundColor: colors.accentMuted, marginBottom: spacing.sm },
    offerText: { ...typography.body, fontWeight: '700', color: colors.accent, textAlign: 'center' },
    note: { ...typography.caption, color: colors.textSecondary, textAlign: 'center', marginBottom: spacing.sm },
  });
}
