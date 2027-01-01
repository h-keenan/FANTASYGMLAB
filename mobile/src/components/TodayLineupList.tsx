import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import ListRow from './ListRow';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import { PlayerTap } from './PlayerOpenContext';
import SectionHeading from './SectionHeading';
import PlainList from './PlainList';
import type { DayLineupRow } from '../lib/todayDay';
import { listRowDivider } from '../lib/uiPrimitives';
import { injuryTone } from '../lib/injuryDisplay';
import { useThemeMode } from '../context/ThemeModeContext';
import { PLAYER_ROW_TIER } from '../lib/playerAnatomy';
import { positionLeadParts, type MetaPart } from '../lib/playerMetaFit';
import { positionBadgeLabel, spacing, type ThemeColors } from '../theme';

/**
 * Your lineup as one plain list with separators (twin of web-next components/TodayLineupList.tsx): photo, "J. Surname" in full,
 * slot and game line under it, points (his game has started) or the projection on the right. Renders nothing without a lineup.
 * Read-only: nothing here changes a lineup.
 */
export default function TodayLineupList({ rows }: { rows: ReadonlyArray<DayLineupRow> }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => StyleSheet.create({ wrap: { gap: spacing.sm } }), []);
  if (rows.length === 0) return null;
  return (
    <View style={styles.wrap} testID="today-lineup">
      <SectionHeading title="Your lineup" icon="clipboard-outline" topic="today" />
      <PlainList>
        {rows.map((r, i) => (
          <PlayerTap key={r.key} player={{ id: r.playerId, name: r.name, position: r.position, team: r.team, tier: null }}>
          <ListRow
            avatar={<PlayerAvatarSlot player={{ id: r.playerId, name: r.name, position: r.position, team: r.team, tier: null }} tier={PLAYER_ROW_TIER} />}
            title={r.name}
            metaParts={lineupMeta(r)}
            statusNote={r.injury ? { text: r.injury, color: injuryNoteColor(r.injury, colors) } : null}
            value={r.value ?? undefined}
            valueLabel={r.valueKind === 'points' ? 'points' : r.valueKind === 'projected' ? 'projected' : undefined}
            divider={listRowDivider(i, rows.length)}
            testID="today-lineup-row"
          />
          </PlayerTap>
        ))}
      </PlainList>
    </View>
  );
}

/** Position first in its colour, a lineup slot ("FLEX") before it when the slot is not the position, then the game line. */
function lineupMeta(r: DayLineupRow): MetaPart[] {
  const parts = positionLeadParts(r.position, r.position ? positionBadgeLabel(r.position) : null, r.slot);
  if (parts.length === 0 && r.slot) parts.push({ key: 'slot', text: r.slot });
  if (r.sub) parts.push({ key: 'game', text: r.sub });
  return parts;
}

function injuryNoteColor(injury: string, colors: ThemeColors): string {
  const tone = injuryTone(injury);
  return tone === 'danger' ? colors.danger : tone === 'warning' ? colors.warning : colors.textTertiary;
}
