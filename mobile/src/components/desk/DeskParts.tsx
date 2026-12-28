import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';

import CardFrost from '../CardFrost';
import AppText from '../AppText';
import PressableScale from '../PressableScale';
import Skeleton from '../Skeleton';
import { useThemeMode } from '../../context/ThemeModeContext';
import { teamLogoUrl } from '../../lib/avatarFallback';
import { GAME_TINT_ALPHA, tint, type DeskGameView } from '../../lib/deskView';
import { FS, fontWeights, spacing } from '../../theme';

/** A Desk window's face: a solid, slightly see-through panel. Dark in dark mode, white in light mode, so text on it clears 4.5:1 over the picture. */
export function usePanel() {
  const { colors, isDark } = useThemeMode();
  return useMemo(
    () => ({
      colors,
      isDark,
      panel: { backgroundColor: isDark ? 'rgba(20,21,26,0.72)' : 'rgba(255,255,255,0.84)', borderColor: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(60,60,67,0.18)', borderWidth: StyleSheet.hairlineWidth, borderRadius: 20 } as ViewStyle,
      divider: isDark ? 'rgba(255,255,255,0.12)' : 'rgba(60,60,67,0.16)',
      live: isDark ? '#8ec5ff' : '#0a5db8',
    }),
    [colors, isDark],
  );
}

/** Team logo from the shared logo source; the code in a ring when it does not load. */
export function TeamLogo({ team, size = 22 }: { team: string; size?: number }) {
  const { colors } = useThemeMode();
  const uri = teamLogoUrl(team);
  const [failed, setFailed] = React.useState(false);
  if (!uri || failed) {
    return (
      <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.backgroundElevated }}>
        <AppText style={{ fontSize: FS.caption, fontWeight: fontWeights.bold, color: colors.textSecondary }} maxFontSizeMultiplier={1}>
          {team.slice(0, 2)}
        </AppText>
      </View>
    );
  }
  return <Image source={{ uri }} style={{ width: size, height: size }} contentFit="contain" cachePolicy="disk" accessibilityIgnoresInvertColors accessible={false} onError={() => setFailed(true)} />;
}

/** This week's NFL games as one horizontal strip. With `onOpen` each card is a button that opens the game's page. */
export function GameRail({ games, onOpen }: { games: DeskGameView[]; onOpen?: (g: DeskGameView) => void }) {
  const { live } = usePanel();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail} testID="desk-games" accessibilityLabel="This week's NFL games">
      {games.map((g) => (
        <PressableScale key={g.id} onPress={onOpen ? () => onOpen(g) : undefined} disabled={!onOpen} accessibilityRole={onOpen ? 'button' : undefined} accessibilityLabel={g.label} accessibilityHint={onOpen ? 'Opens the game' : undefined} style={styles.gameCard}>
          <View style={[styles.gameFill, { backgroundColor: '#15161a' }]}>
            <View style={[StyleSheet.absoluteFill, { backgroundColor: tint(g.awayColor, GAME_TINT_ALPHA), height: '50%' }]} />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: tint(g.homeColor, GAME_TINT_ALPHA), top: '50%' }]} />
            <AppText style={[styles.gameStatus, { color: g.live ? live : '#d1d1d6' }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
              {g.status}
            </AppText>
            <GameLine team={g.away} score={g.awayScore} />
            <GameLine team={g.home} score={g.homeScore} />
          </View>
        </PressableScale>
      ))}
    </ScrollView>
  );
}

function GameLine({ team, score }: { team: string; score: string | null }) {
  return (
    <View style={styles.gameLine}>
      <TeamLogo team={team} size={20} />
      <AppText style={styles.gameTeam} maxFontSizeMultiplier={1.2}>
        {team}
      </AppText>
      <AppText style={styles.gameScore} maxFontSizeMultiplier={1.2}>
        {score ?? ''}
      </AppText>
    </View>
  );
}

/** A quiet line: offline with the saved time, a league that did not load, an upsell the server sent. */
export function DeskNote({ text, action, onAction }: { text: string; action?: string; onAction?: () => void }) {
  const { panel, colors } = usePanel();
  return (
    <View style={[panel, styles.note]} accessibilityRole="text">
      <CardFrost radius={20} />
      <AppText style={[styles.rowSub, { color: colors.textPrimary, flex: 1 }]} maxFontSizeMultiplier={1.3}>
        {text}
      </AppText>
      {action && onAction ? (
        <PressableScale onPress={onAction} accessibilityRole="button" accessibilityLabel={action} style={styles.noteAction}>
          <AppText style={{ fontSize: FS.bodySm, fontWeight: fontWeights.semibold, color: colors.accent }} maxFontSizeMultiplier={1.3}>
            {action}
          </AppText>
        </PressableScale>
      ) : null}
    </View>
  );
}

/** Placeholder shapes at the real sizes, so nothing jumps when the data arrives. */
export function DeskSkeleton({ beginner }: { beginner: boolean }) {
  const { panel } = usePanel();
  return (
    <View style={{ gap: spacing.md }} testID="desk-skeleton" accessibilityLabel="Loading" accessible>
      <View style={[styles.rail, { gap: 9 }]}>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} width={132} height={68} radius={14} />
        ))}
      </View>
      <View style={[panel, styles.leagues, { padding: spacing.lg, gap: spacing.md }]}>
        {(beginner ? [0] : [0, 1, 2]).map((i) => (
          <Skeleton key={i} height={44} radius={8} />
        ))}
      </View>
      <View style={styles.pair}>
        <Skeleton height={150} radius={20} style={{ flex: 1 }} />
        <Skeleton height={150} radius={20} style={{ flex: 1.2 }} />
      </View>
    </View>
  );
}

export const styles = StyleSheet.create({
  rail: { paddingHorizontal: spacing.md, gap: 9, paddingVertical: 4 },
  gameCard: { minWidth: 132, minHeight: 68, borderRadius: 14, overflow: 'hidden' },
  gameFill: { flex: 1, paddingHorizontal: 11, paddingVertical: 7, gap: 2, justifyContent: 'center' },
  gameStatus: { fontSize: FS.caption, lineHeight: 16, fontWeight: fontWeights.semibold },
  gameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  gameTeam: { fontSize: FS.bodySm, fontWeight: fontWeights.semibold, color: '#ffffff', flex: 1 },
  gameScore: { fontSize: FS.bodyLg, fontWeight: fontWeights.bold, color: '#ffffff', minWidth: 22, textAlign: 'right' },
  leagues: { marginHorizontal: spacing.md, overflow: 'hidden' },
  pair: { flexDirection: 'row', gap: spacing.md, paddingHorizontal: spacing.md, flexWrap: 'wrap' },
  rowSub: { fontSize: FS.bodySm, lineHeight: 20 },
  note: { marginHorizontal: spacing.md, padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  noteAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm },
});

/** One tap to the existing Today page of the league used last. Solid panel so it reads over both pictures; zooms like every window. */
