import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import ListRow from './ListRow';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import SectionHeading from './SectionHeading';
import { Surface } from './kit';
import type { DayLineupRow } from '../lib/todayDay';
import { listRowDivider } from '../lib/uiPrimitives';
import { spacing } from '../theme';

/**
 * Your lineup as one plain list with separators (twin of web-next components/TodayLineupList.tsx): photo, "J. Surname" in full,
 * slot and game line under it, points (his game has started) or the projection on the right. Renders nothing without a lineup.
 * Read-only: nothing here changes a lineup.
 */
export default function TodayLineupList({ rows }: { rows: ReadonlyArray<DayLineupRow> }) {
  const styles = useMemo(() => StyleSheet.create({ wrap: { gap: spacing.sm } }), []);
  if (rows.length === 0) return null;
  return (
    <View style={styles.wrap} testID="today-lineup">
      <SectionHeading title="Your lineup" sentenceCase />
      <Surface padding="none">
        {rows.map((r, i) => (
          <ListRow
            key={r.key}
            avatar={<PlayerAvatarSlot player={{ id: r.playerId, name: r.name, position: r.position, team: r.team, tier: null }} tier="row" nonInteractive="the row names the player" />}
            title={r.name}
            subtitle={[r.slot, r.injury, r.sub].filter(Boolean).join(' · ')}
            value={r.value ?? undefined}
            valueLabel={r.valueKind === 'points' ? 'points' : r.valueKind === 'projected' ? 'projected' : undefined}
            divider={listRowDivider(i, rows.length)}
            testID="today-lineup-row"
          />
        ))}
      </Surface>
    </View>
  );
}
