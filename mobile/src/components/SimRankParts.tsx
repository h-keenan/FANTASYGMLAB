import React from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import AppText from './AppText';
import Delta from './Delta';
import Tag from './Tag';
import { withAlpha } from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { simGradeTone, type SimGradeTone } from '../lib/simGrade';
import { METAL_BASE, mixHex, moveChip, shieldLabel, stepChevrons, stepFraction, type RankInfo, type RankMetal, type RankStep } from '../lib/simLeagueRanks';
import { radii, type ThemeColors } from '../theme';

function gradeColor(tone: SimGradeTone, colors: ThemeColors): string {
  switch (tone) {
    case 'grade-a': return colors.gradeA;
    case 'grade-b': return colors.gradeB;
    case 'grade-c': return colors.gradeC;
    case 'grade-d': return colors.gradeD;
    default: return colors.gradeF;
  }
}

const SHIELD = 'M20 2 L36 8 V22 C36 33 29 40 20 44 C11 40 4 33 4 22 V8 Z';

/**
 * THE rank shield: one vector, five metals and three steps (one, two or three chevrons for III, II, I). No images. The metal is the
 * one colour; the fill is a light wash of it and the rim and chevrons mix it with the text colour, so it reads in light and dark.
 * Web twin: components/SimRankParts.tsx. Named by its rank unless `decorative` (the rank is printed beside it).
 */
export function RankShield({ rank, size = 36, decorative = false }: { rank: { metal: RankMetal; step: RankStep; label: string }; size?: number; decorative?: boolean }) {
  const { colors } = useThemeMode();
  const base = METAL_BASE[rank.metal];
  const ink = mixHex(base, colors.textPrimary, 0.38);
  return (
    <Svg
      width={size}
      height={(size * 46) / 40}
      viewBox="0 0 40 46"
      accessible={!decorative}
      accessibilityRole={decorative ? undefined : 'image'}
      accessibilityLabel={decorative ? undefined : shieldLabel(rank)}
      importantForAccessibility={decorative ? 'no-hide-descendants' : 'yes'}
      testID="rank-shield"
    >
      <Path d={SHIELD} fill={withAlpha(base, 0.34)} stroke={ink} strokeWidth={2} strokeLinejoin="round" />
      {stepChevrons(rank.step).map((y) => (
        <Path key={y} d={`M13 ${y} L20 ${y - 5} L27 ${y}`} fill="none" stroke={ink} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </Svg>
  );
}

/** The season grade as a ring with the letter inside, in the shared grade colour. */
export function GradeRing({ letter, size = 72 }: { letter: string; size?: number }) {
  const { colors } = useThemeMode();
  const color = gradeColor(simGradeTone(letter), colors);
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Season grade ${letter}`}
      testID="grade-ring"
      style={{ width: size, height: size, borderRadius: radii.pill, borderWidth: 4, borderColor: color, backgroundColor: withAlpha(color, 0.14), alignItems: 'center', justifyContent: 'center' }}
    >
      <AppText importantForAccessibility="no" style={{ fontSize: size * 0.36, fontWeight: '800', color: colors.textPrimary }}>{letter}</AppText>
    </View>
  );
}

/** The progress inside the current step. A bar and the number beside it, never colour alone. */
export function RankBar({ rank, label }: { rank: RankInfo; label: string }) {
  const { colors } = useThemeMode();
  const pct = Math.round(stepFraction(rank) * 100);
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: pct }}
      testID="rank-bar"
      style={{ height: 8, borderRadius: radii.pill, backgroundColor: colors.border, overflow: 'hidden' }}
    >
      <View style={{ width: `${pct}%`, height: '100%', borderRadius: radii.pill, backgroundColor: colors.accentStrong }} />
    </View>
  );
}

/** The change in points: a gain is the shared green delta, any other change is a neutral tag (a loss is never red). */
export function MoveChip({ change }: { change: number }) {
  const chip = moveChip(change);
  if (chip.tone === 'positive') return <Delta value={change} testID="rank-change" />;
  return (
    <View accessible accessibilityLabel={chip.spoken} testID="rank-change">
      <Tag label={chip.text} tone="neutral" />
    </View>
  );
}
