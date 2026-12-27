import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import HeroCard from './HeroCard';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import { useThemeMode } from '../context/ThemeModeContext';
import { TODAY_COPY, type TodayPriorityView } from '../lib/todayHeroView';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * Today's one hero (twin of web-next components/TodayPriorityCard.tsx): the top priority as one sentence, the two player
 * photos (in, then out), one big green number and one primary button. Everything else on Today sits below it, quieter.
 */
export default function TodayPriorityCard({ view, onPress, kicker = TODAY_COPY.topPriority, note, blockColor, noPhotos = false }: { view: TodayPriorityView; onPress: () => void; /** The sample league's fictional header colour. */ blockColor?: string | null; /** Made-up players have no photo: draw none. */ noPhotos?: boolean; kicker?: string; /** One quiet line under the title ("2 lineup issues"). */ note?: string | null }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const lead = view.players[0];
  return (
    <HeroCard kicker={kicker} title={view.title} subtitle={note ?? undefined} primaryLabel={TODAY_COPY.setLineup} onPrimary={onPress} testID="today-priority" team={view.players[0]?.team} blockColor={blockColor} leading={lead && !noPhotos ? <View testID="today-priority-player"><PlayerAvatarSlot player={{ id: lead.id, name: lead.name, position: lead.position, team: lead.team, tier: lead.tier }} tier="sheet" /></View> : undefined}>
      <View style={styles.row}>
        <View style={styles.faces}>
          {(noPhotos ? [] : view.players.slice(1)).map((player, index) => (
            <View key={player.id ?? `p-${index}`} testID="today-priority-player">
              <PlayerAvatarSlot player={{ id: player.id, name: player.name, position: player.position, team: player.team, tier: player.tier }} tier="sheet" />
            </View>
          ))}
        </View>
        {view.gainText ? (
          <View style={styles.gain}>
            <AppText style={styles.gainValue} testID="today-priority-gain">
              {view.gainText}
            </AppText>
            <AppText style={styles.gainLabel}>{view.gainLabel}</AppText>
          </View>
        ) : null}
      </View>
    </HeroCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    faces: { flexDirection: 'row', alignItems: 'center' },
    overlap: { marginLeft: -spacing.md },
    gain: { flexShrink: 1 },
    gainValue: { fontSize: FS.display, lineHeight: 40, fontWeight: '700', color: colors.successBright, fontVariant: ['tabular-nums'] },
    gainLabel: { fontSize: FS.bodySm, color: colors.textSecondary },
  });
}
