import React from 'react';
import { StyleSheet, View } from 'react-native';

import LeagueCrest from './LeagueCrest';
import SimCrest from './SimCrest';
import TabIcon from './TabIcon';
import { useThemeMode } from '../context/ThemeModeContext';
import type { SwitcherCrest } from '../lib/placeSwitcher.ts';

/** The picture for a place: a league crest, a Sim crest, or the overview / Fantasy Sim glyph in a soft circle. Web twin: components/PlaceCrest.tsx. */
export default function PlaceCrest({ crest, name, size = 36 }: { crest: SwitcherCrest; name: string; size?: number }) {
  const { colors } = useThemeMode();
  if (crest.kind === 'league') return <LeagueCrest leagueId={crest.seed} name={name} size={size} />;
  if (crest.kind === 'sim') return <SimCrest name={crest.seed} seat={crest.seat} size={size} />;
  return (
    <View testID={`place-crest-${crest.kind}`} style={[styles.circle, { width: size, height: size, borderRadius: size / 2, backgroundColor: colors.accentMuted, borderColor: colors.glassBorder }]}>
      <TabIcon name={crest.kind === 'all' ? 'leagues' : 'fantasySim'} color={colors.accentOnTint} size={Math.round(size * 0.55)} />
    </View>
  );
}

const styles = StyleSheet.create({ circle: { alignItems: 'center', justifyContent: 'center', borderWidth: 1 } });
