import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import CompactModule from './CompactModule';
import PositionBadge from './PositionBadge';
import PressableScale from './PressableScale';
import { Collapse } from './Presence';
import { SurfaceChipRow } from './SurfaceChips';
import { useThemeMode } from '../context/ThemeModeContext';
import { needsHeadlineChip, needsRoom, type NeedsModelLike } from '../lib/dataSurface';
import { FS, spacing, type ThemeColors } from '../theme';
import { Icon } from './Icon';

const VISIBLE_CHIPS = 2;

function RoomRow({ room, colors }: { room: NonNullable<ReturnType<typeof needsRoom>>; colors: ThemeColors }) {
  const [open, setOpen] = useState(false);
  const hasMore = room.chips.length > VISIBLE_CHIPS || room.slotLine !== null;
  const face = (
    <View style={styles.row} testID={`needs-room-${room.position}`}>
      <PositionBadge position={room.position} />
      <SurfaceChipRow chips={room.chips} max={VISIBLE_CHIPS} inline />
      {hasMore ? <Icon name={open ? 'chevron-up' : 'chevron-down'} size="sm" color={colors.textTertiary} /> : null}
    </View>
  );
  return (
    <View style={{ gap: spacing.xs }}>
      {hasMore ? (
        <PressableScale onPress={() => setOpen((v) => !v)} accessibilityRole="button" accessibilityLabel={`${room.position} need details`} accessibilityState={{ expanded: open }} style={styles.press}>
          {face}
        </PressableScale>
      ) : (
        face
      )}
      <Collapse open={open}>
        <View style={{ gap: spacing.xs, paddingLeft: spacing.xs }}>
          <SurfaceChipRow chips={room.chips} max={VISIBLE_CHIPS} only="hidden" />
          {room.slotLine ? (
            <AppText style={{ color: colors.textTertiary, fontSize: FS.caption }} testID="needs-slot-line">
              {room.slotLine}
            </AppText>
          ) : null}
        </View>
      </Collapse>
    </View>
  );
}

/**
 * GM Plan's compact "Roster needs": the model's headline ("No glaring needs" / "Weakest: TE") collapsed, and per position the weakest
 * slot's league rank, short depth, aging starters and the future gap (two chips on the row, the rest and every slot's rank one tap
 * away). Nothing without a model or when no room has a number. Web twin: components/ui/NeedsRoomsModule.tsx.
 */
export default function NeedsRoomsModule({ model, id = 'gmplan.overview.needs' }: { model: NeedsModelLike | null | undefined; id?: string }) {
  const { colors } = useThemeMode();
  const headline = needsHeadlineChip(model);
  const rooms = useMemo(() => (model?.positions ?? []).map((p) => needsRoom(model, p.position)).filter((r): r is NonNullable<ReturnType<typeof needsRoom>> => r !== null), [model]);
  if (!headline && rooms.length === 0) return null;
  return (
    <CompactModule
      id={id}
      title="Roster needs"
      icon="roster"
      persist={false}
      testID="needs-rooms"
      parts={[
        headline ? { key: 'h', text: headline.label, strong: true, tone: headline.tone === 'success' ? 'success' : 'warning' } : null,
        rooms.length > 0 ? { key: 'n', text: `${rooms.length} ${rooms.length === 1 ? 'room' : 'rooms'} with numbers` } : null,
      ]}
    >
      <View style={{ gap: spacing.sm }}>
        {rooms.map((room) => (
          <RoomRow key={room.position} room={room} colors={colors} />
        ))}
      </View>
    </CompactModule>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  press: { minHeight: 44, justifyContent: 'center' },
});
