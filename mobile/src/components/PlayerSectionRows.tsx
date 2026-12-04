import React from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import CompactModule from './CompactModule';
import Delta from './Delta';
import TierGems from './TierGems';
import { useThemeMode } from '../context/ThemeModeContext';
import { resolvePlayerTier } from '../lib/playerTier';
import type { PlayerSectionModel } from '../lib/playerPage';
import { spacing } from '../theme';

/** The compact rows under the chart (scouting read, news, contract / age curve, trade value context): one line and one value chip each, detail on tap. Web twin: components/player/PlayerSectionRows.tsx. */
export default function PlayerSectionRows({
  sections,
  bodies,
  idPrefix = 'player',
}: {
  sections: readonly PlayerSectionModel[];
  bodies: Partial<Record<PlayerSectionModel['id'], React.ReactNode>>;
  idPrefix?: string;
}) {
  const { isDark } = useThemeMode();
  // The row's one chip: a trade-price gap is the shared Delta (real data only), a tier is its ramp colour with gem pips.
  const chip = (section: PlayerSectionModel): React.ReactNode => {
    if (section.id === 'trade' && section.delta != null && section.delta !== 0) return <Delta value={section.delta} pill testID="player-trade-delta" />;
    if (section.id === 'scouting' && section.tier) {
      return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} testID="player-tier-chip">
          <TierGems tier={section.tier} />
          <AppText style={{ color: resolvePlayerTier(section.tier, isDark).color, fontWeight: '800' }}>{section.chip}</AppText>
        </View>
      );
    }
    return section.chip ?? undefined;
  };
  return (
    <View style={{ gap: spacing.sm }} testID="player-sections">
      {sections.map((section) => (
        <CompactModule
          key={section.id}
          id={`${idPrefix}.${section.id}`}
          title={section.title}
          parts={[{ key: 'summary', text: section.summary }]}
          value={chip(section)}
          persist={false}
          testID={`player-section-${section.id}`}
        >
          {bodies[section.id]}
        </CompactModule>
      ))}
    </View>
  );
}
