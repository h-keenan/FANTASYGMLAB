import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Delta from './Delta';
import PressableScale from './PressableScale';
import { Collapse } from './Presence';
import { SurfaceChipPill } from './SurfaceChips';
import { useThemeMode } from '../context/ThemeModeContext';
import { injuryHealthyNote, injuryTimingLabel, injuryValueCost, type InjuryLineLike } from '../lib/dataSurface';
import { FS, spacing } from '../theme';
import { Icon } from './Icon';

/**
 * Under a trade asset face: an amber "OUT ~4-8 wk" chip plus a Delta for the value the injury takes off the price. With a
 * healthy-value figure the pair opens "Priced at 1,100 after injury, 1,450 if healthy". Two items at most; nothing when the
 * server gave neither timing nor a cost. Web twin: components/ui/InjuryTimingNote.tsx.
 */
export default function InjuryTimingNote({ line }: { line: InjuryLineLike }) {
  const { colors } = useThemeMode();
  const [open, setOpen] = useState(false);
  const label = injuryTimingLabel(line);
  const cost = injuryValueCost(line);
  const note = injuryHealthyNote(line);
  if (!label && cost === null) return null;
  const face = (
    <View style={styles.row} testID="injury-timing">
      {label ? <SurfaceChipPill chip={{ key: 'injury-weeks', label, tone: 'warning' }} testID="injury-weeks" /> : null}
      <Delta value={cost} suffix=" value" size={FS.caption} testID="injury-cost" />
      {note ? <Icon name={open ? 'chevron-up' : 'chevron-down'} size="sm" color={colors.textTertiary} /> : null}
    </View>
  );
  if (!note) return <View style={styles.wrap}>{face}</View>;
  return (
    <View style={styles.wrap}>
      <PressableScale onPress={() => setOpen((v) => !v)} accessibilityRole="button" accessibilityLabel={`${label ?? 'Injury'}: ${open ? 'hide' : 'show'} value detail`} accessibilityState={{ expanded: open }} style={styles.press}>
        {face}
      </PressableScale>
      <Collapse open={open}>
        <AppText style={{ color: colors.textSecondary, fontSize: FS.caption }} testID="injury-healthy-note">
          {note}
        </AppText>
      </Collapse>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingBottom: spacing.xs, alignItems: 'flex-start' },
  press: { minHeight: 44, justifyContent: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
});
