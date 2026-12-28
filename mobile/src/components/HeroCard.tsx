import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import CardFrost, { FrostScope } from './CardFrost';
import AppText from './AppText';
import Button from './Button';
import Tag from './Tag';
import { HeroEnter } from './Enter';
import { useThemeMode } from '../context/ThemeModeContext';
import { teamBlockColor, teamBlockInk } from '../lib/teamBlockColors';
import { PRIMITIVE_TEST_IDS, type TagTone } from '../lib/uiPrimitives';
import { radii, spacing, type ThemeColors, FS } from '../theme';

export interface HeroStat {
  value: string;
  label: string;
  /** `money` draws the value green; everything else is white. */
  money?: boolean;
}

/**
 * The one focal card of a screen (batch-1 primitive; twin of web-next components/ui/HeroCard.tsx, same props and
 * test ids): a glass layer with an accent rim and a soft accent wash, a leading photo or crest, a sentence-case
 * kicker and title, an optional tag, a row of big-number stat tiles, free content (photo rows) and one primary
 * button. Use at most one per screen.
 */
export default function HeroCard({
  kicker,
  title,
  subtitle,
  leading,
  tag,
  stats,
  children,
  primaryLabel,
  onPrimary,
  testID = PRIMITIVE_TEST_IDS.heroCard,
  enterScope,
  team,
  blockColor,
}: {
  kicker?: string;
  title: string;
  /** Quiet line under the title (position, team, age). */
  subtitle?: string;
  leading?: React.ReactNode;
  tag?: { label: string; tone?: TagTone };
  stats?: HeroStat[];
  children?: React.ReactNode;
  primaryLabel?: string;
  onPrimary?: () => void;
  testID?: string;
  /** Plays the screen entrance once per session for this screen (see Enter.tsx). Defaults to the testID. */
  enterScope?: string;
  /** The lead player's NFL team: the header then sits on that team's colour with computed readable text (lib/teamBlockColors). */
  team?: string | null;
  /** A fixed header colour (the labelled sample league's made-up team); wins over `team`. */
  blockColor?: string | null;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const block = blockColor ?? teamBlockColor(team);
  const ink = block ? teamBlockInk(block) : null;
  return (
    <HeroEnter scope={enterScope ?? testID}>
    <View testID={testID} style={styles.card}>
      <CardFrost radius={radii.lg} />
      <FrostScope>
      <View style={[styles.header, block ? { backgroundColor: block, padding: spacing.lg, borderRadius: radii.lg } : null]} testID={block ? 'hero-team-block' : undefined}>
        {leading}
        <View style={styles.headerText}>
          {kicker ? <AppText style={[styles.kicker, ink ? { color: ink } : null]}>{kicker}</AppText> : null}
          <AppText style={[styles.title, ink ? { color: ink } : null]}>{title}</AppText>
          {subtitle ? <AppText style={[styles.subtitle, ink ? { color: ink } : null]}>{subtitle}</AppText> : null}
        </View>
        {tag ? <Tag label={tag.label} tone={tag.tone} /> : null}
      </View>
      {stats && stats.length > 0 ? (
        <View style={styles.statRow}>
          {stats.map((stat) => (
            <View key={stat.label} style={styles.stat}>
              <AppText style={[styles.statValue, stat.money && styles.statMoney]}>{stat.value}</AppText>
              {stat.label ? <AppText style={styles.statLabel}>{stat.label}</AppText> : null}
            </View>
          ))}
        </View>
      ) : null}
      {children}
      {primaryLabel && onPrimary ? (
        <View testID={PRIMITIVE_TEST_IDS.heroAction}>
          <Button label={primaryLabel} onPress={onPrimary} variant="primary" />
        </View>
      ) : null}
      </FrostScope>
    </View>
    </HeroEnter>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: {
      overflow: 'hidden',
      gap: spacing.md,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: colors.glass,
      borderWidth: 1,
      borderColor: colors.glassGlowBorder,
    },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    headerText: { flex: 1, minWidth: 0 },
    kicker: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary },
    title: { fontSize: FS.title, lineHeight: 26, fontWeight: '700', color: colors.textPrimary },
    subtitle: { fontSize: FS.bodySm, color: colors.textSecondary },
    statRow: { flexDirection: 'row', gap: spacing.sm },
    stat: { flex: 1, minWidth: 0 },
    statValue: { fontSize: FS.title, lineHeight: 26, fontWeight: '700', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    statMoney: { color: colors.success },
    statLabel: { fontSize: FS.label, color: colors.textSecondary },
  });
}
