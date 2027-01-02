import React, { useEffect, useMemo } from 'react';
import { closeOverlaysThen } from '../lib/afterOverlays';
import { StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { trackUse } from '../lib/analytics';
import { paidPreview } from '../lib/paidPreviews';
import AccentCard from './AccentCard';
import AppText from './AppText';
import Button from './Button';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';

interface Props {
  title: string;
  description: string;
  /** The button word the server chose for this person; "Upgrade" when it sent none. */
  cta?: string;
  /** Stable analytics id of the gated feature (defaults to a slug of title). */
  feature?: string;
  /** Key into lib/paidPreviews when it differs from `feature` (e.g. games_what_if -> what_if). */
  previewKey?: string;
  /** Names the person's own league in the preview bullets. */
  leagueName?: string;
  /** One real fact about the person's own league the screen already has (never invented). */
  example?: string;
}

/**
 * The locked card shown wherever a Free account has content withheld
 * server-side: one plain glass card (title left, small gold Pro badge right, the pitch, plain bullet rows with hairline dividers, a full-width
 * Upgrade button, the "Free keeps..." line under it) that goes straight to Paywall. Mirrors web-next's
 * PremiumUpsellCard.
 */
export default function PremiumLock({ title, description, cta, feature, previewKey, leagueName, example }: Props) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // Conversion-by-feature: locked card seen / upsell tapped (same events as web).
  const gateFeature =
    feature ?? (title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'premium');
  useEffect(() => {
    trackUse(gateFeature, 'gate_seen', { tier: 'free' });
  }, [gateFeature]);

  const preview = paidPreview(previewKey ?? gateFeature, leagueName);

  return (
    <AccentCard accent={colors.premium} style={styles.card}>
      <View style={styles.titleRow}>
        <AppText style={styles.title} accessibilityRole="header">{title}</AppText>
        <ToneBadge label="Pro" color={colors.premium} />
      </View>
      <AppText style={styles.description}>{description}</AppText>
      {preview ? (
        <View testID="paid-preview" accessibilityLabel="What you get with Pro">
          {preview.bullets.map((bullet, i) => (
            <View key={bullet} style={[styles.bulletRow, i > 0 ? styles.divider : null]}>
              <AppText style={styles.bulletText}>{bullet}</AppText>
            </View>
          ))}
          {example ? (
            <View style={[styles.bulletRow, styles.divider]}>
              <AppText style={styles.example}>{example}</AppText>
            </View>
          ) : null}
        </View>
      ) : null}
      <Button
        label={cta || 'Upgrade'}
        variant="primary"
        onPress={() => {
          trackUse(gateFeature, 'upsell_tapped', { tier: 'free' });
          closeOverlaysThen(() => navigation.navigate('Paywall'));
        }}
        style={styles.button}
      />
      {preview?.freeIncludes ? <AppText style={styles.freeIncludes}>{preview.freeIncludes}</AppText> : null}
    </AccentCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: {},
    titleRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
    title: { flex: 1, fontSize: FS.title, lineHeight: 25, fontWeight: '700', color: colors.textPrimary },
    description: { fontSize: FS.body, lineHeight: 21, color: colors.textTertiary },
    button: { alignSelf: 'stretch' },
    bulletRow: { paddingVertical: spacing.sm },
    divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    bulletText: { fontSize: FS.bodySm, lineHeight: 20, color: colors.textPrimary },
    example: { fontSize: FS.bodySm, lineHeight: 20, fontWeight: '700', color: colors.textPrimary },
    freeIncludes: { fontSize: FS.caption, lineHeight: 17, textAlign: 'center', color: colors.textTertiary },
  });
}
