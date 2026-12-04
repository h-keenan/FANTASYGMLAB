import React from 'react';
import { View } from 'react-native';

import CompactModule from './CompactModule';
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
  return (
    <View style={{ gap: spacing.sm }} testID="player-sections">
      {sections.map((section) => (
        <CompactModule
          key={section.id}
          id={`${idPrefix}.${section.id}`}
          title={section.title}
          parts={[{ key: 'summary', text: section.summary }]}
          value={section.chip ?? undefined}
          persist={false}
          testID={`player-section-${section.id}`}
        >
          {bodies[section.id]}
        </CompactModule>
      ))}
    </View>
  );
}
