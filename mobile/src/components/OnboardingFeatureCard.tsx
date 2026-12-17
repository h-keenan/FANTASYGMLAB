import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import HeroCard from './HeroCard';
import PhotoRow from './PhotoRow';
import { useThemeMode } from '../context/ThemeModeContext';
import { FEATURE_SAMPLES, SAMPLE_DATA_LABEL, type FeatureKey, type SampleRow } from '../lib/onboardingFlow';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * A live example of one feature for the replay tour: the shared HeroCard and PhotoRow filled with sample data
 * (twin of web-next components/OnboardingFeatureCard.tsx). Replaces the old static screenshots so the tour always
 * matches the real components. Samples live in lib/onboardingFlow.ts and are labeled as sample data.
 */
export default function OnboardingFeatureCard({ featureKey }: { featureKey: FeatureKey }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const sample = FEATURE_SAMPLES[featureKey];
  const { hero } = sample;

  const crest = (label: string) => (
    <View style={styles.crest}>
      <AppText style={styles.crestText}>{label}</AppText>
    </View>
  );
  const rowProps = (row: SampleRow) => ({
    title: row.title,
    sub: row.sub,
    trailingValue: row.value,
    trailingLabel: row.valueLabel,
    trailingMoney: row.money,
    ...(row.crest ? { leading: crest(row.crest) } : { photo: { playerId: null, name: row.title, position: row.position } }),
  });

  return (
    <View style={styles.wrap} testID="onboarding-sample">
      {hero ? (
        <HeroCard
          kicker={hero.kicker}
          title={hero.title}
          subtitle={hero.subtitle}
          stats={hero.stats}
        />
      ) : null}
      {sample.rows.length > 0 ? (
        <View style={styles.rows}>
          {sample.rows.map((row, i) => (
            <PhotoRow key={row.title} {...rowProps(row)} last={i === sample.rows.length - 1} />
          ))}
        </View>
      ) : null}
      <AppText style={styles.note}>{SAMPLE_DATA_LABEL}</AppText>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { alignSelf: 'stretch', gap: spacing.sm, marginTop: spacing.md },
    rows: {
      paddingHorizontal: spacing.md,
      borderRadius: radii.lg,
      borderWidth: StyleSheet.hairlineWidth * 1.5,
      borderColor: colors.glassBorder,
      backgroundColor: colors.glass,
    },
    crest: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accentMuted },
    crestText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
    note: { fontSize: FS.caption, color: colors.textSecondary },
  });
}
