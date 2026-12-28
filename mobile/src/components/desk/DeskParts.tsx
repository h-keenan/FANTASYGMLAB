import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';

import CardFrost from '../CardFrost';
import AppText from '../AppText';
import LeagueCrest from '../LeagueCrest';
import PlayerAvatarSlot from '../PlayerAvatarSlot';
import PressableScale from '../PressableScale';
import Skeleton from '../Skeleton';
import ZoomWindow from './ZoomWindow';
import { HERO_GREEN } from './DeskBackdrop';
import { useThemeMode } from '../../context/ThemeModeContext';
import { teamLogoUrl } from '../../lib/avatarFallback';
import { GAME_TINT_ALPHA, tint, type DeskGameView, type DeskHeadline, type DeskLeagueView, type DeskPlayerView, type FirstStep, type MovesPanelView } from '../../lib/deskView';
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

export function AccountAvatar({ uri, name, size = 36 }: { uri: string | null; name: string; size?: number }) {
  const { colors } = useThemeMode();
  const [failed, setFailed] = React.useState(false);
  if (uri && !failed) return <Image source={{ uri }} style={{ width: size, height: size, borderRadius: size / 2 }} contentFit="cover" cachePolicy="disk" onError={() => setFailed(true)} accessible={false} />;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent }}>
      <AppText style={{ fontSize: FS.bodyLg, fontWeight: fontWeights.bold, color: colors.onAccent }} maxFontSizeMultiplier={1.2}>
        {(name.trim()[0] ?? '?').toUpperCase()}
      </AppText>
    </View>
  );
}

export function DeskHeader({ paddingTop, avatarUri, name, onAccount }: { paddingTop: number; avatarUri: string | null; name: string; onAccount: () => void }) {
  const { colors } = useThemeMode();
  return (
    <View style={[styles.header, { paddingTop }]}>
      <AppText style={[styles.brand, { color: colors.textPrimary }]} accessibilityRole="header" maxFontSizeMultiplier={1.3}>
        FantasyDesk
      </AppText>
      <PressableScale onPress={onAccount} style={styles.avatarHit} accessibilityRole="button" accessibilityLabel="Account and settings" testID="desk-account">
        <AccountAvatar uri={avatarUri} name={name} />
      </PressableScale>
    </View>
  );
}

export function Hero({ headline, minHeight, loading }: { headline: DeskHeadline | null; minHeight: number; loading: boolean }) {
  const { colors, isDark } = useThemeMode();
  return (
    <View style={[styles.hero, { minHeight }]} accessibilityLiveRegion="polite" testID="desk-hero">
      {loading || !headline ? (
        <View style={{ gap: spacing.sm }}>
          <Skeleton width="70%" height={40} radius={8} />
          <Skeleton width="90%" height={20} radius={6} />
        </View>
      ) : (
        <>
          <AppText style={[styles.heroTitle, { color: colors.textPrimary }]} accessibilityRole="header" maxFontSizeMultiplier={1.3}>
            {headline.title}
          </AppText>
          {headline.detail || headline.lead ? (
            <AppText style={[styles.heroDetail, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.3}>
              {headline.lead ? <AppText style={{ color: HERO_GREEN[isDark ? 'dark' : 'light'], fontWeight: fontWeights.bold }}>{headline.lead} </AppText> : null}
              {headline.detail}
            </AppText>
          ) : null}
        </>
      )}
    </View>
  );
}

export function GameRail({ games, onOpen }: { games: DeskGameView[]; onOpen: (g: DeskGameView) => void }) {
  const { live } = usePanel();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.rail} testID="desk-games" accessibilityLabel="This week's NFL games">
      {games.map((g) => (
        <ZoomWindow key={g.id} onOpen={() => onOpen(g)} accessibilityLabel={g.label} accessibilityHint="Opens the game" style={styles.gameCard}>
          <View style={[styles.gameFill, { backgroundColor: '#15161a' }]}>
            <View style={[StyleSheet.absoluteFill, { backgroundColor: tint(g.awayColor, GAME_TINT_ALPHA), height: '50%' }]} />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: tint(g.homeColor, GAME_TINT_ALPHA), top: '50%' }]} />
            <AppText style={[styles.gameStatus, { color: g.live ? live : '#d1d1d6' }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>
              {g.status}
            </AppText>
            <GameLine team={g.away} score={g.awayScore} />
            <GameLine team={g.home} score={g.homeScore} />
          </View>
        </ZoomWindow>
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

export function LeaguesWindow({ rows, onOpen, note }: { rows: DeskLeagueView[]; onOpen: (id: string) => void; note?: string | null }) {
  const { panel, colors, divider, isDark } = usePanel();
  return (
    <View style={[panel, styles.leagues]} testID="desk-leagues">
      <CardFrost radius={20} />
      {rows.map((r, i) => (
        <ZoomWindow key={r.id} onOpen={() => onOpen(r.id)} accessibilityLabel={r.label} accessibilityHint="Opens this week's matchup" style={[styles.leagueRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: divider }]} testID={`desk-league-${r.id}`}>
          <LeagueCrest leagueId={r.id} name={r.name} size={40} />
          <View style={styles.leagueText}>
            <AppText style={[styles.rowTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.3}>
              {r.name}
            </AppText>
            {r.standing ? (
              <AppText style={[styles.rowSub, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.3}>
                {r.standing}
              </AppText>
            ) : null}
          </View>
          {r.mine != null ? (
            <View style={styles.scores}>
              <AppText style={[styles.scoreMine, { color: r.leading ? (isDark ? colors.successBright : colors.success) : colors.textPrimary }]} maxFontSizeMultiplier={1.2}>
                {r.mine}
              </AppText>
              <AppText style={[styles.scoreTheirs, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.2}>
                {r.theirs}
              </AppText>
            </View>
          ) : r.trailing ? (
            <AppText style={[styles.trailing, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.2}>
              {r.trailing}
            </AppText>
          ) : null}
        </ZoomWindow>
      ))}
      {note ? (
        <AppText style={[styles.windowNote, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.3}>
          {note}
        </AppText>
      ) : null}
    </View>
  );
}

export function MovesPanel({ view, onOpen, style }: { view: MovesPanelView; onOpen: () => void; style?: StyleProp<ViewStyle> }) {
  const { panel, colors } = usePanel();
  const label = view.count > 0 ? `Moves to make, ${view.count}. First: ${view.first}` : `Moves to make. ${view.note}`;
  return (
    <ZoomWindow onOpen={onOpen} accessibilityLabel={label} accessibilityHint="Opens your moves" style={[panel, styles.panel, style]} testID="desk-moves">
      <CardFrost radius={20} />
      <AppText style={[styles.panelTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.3}>
        Moves to make
      </AppText>
      {view.count > 0 ? (
        <>
          <AppText style={[styles.panelBig, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.2}>
            {view.count}
          </AppText>
          <AppText style={[styles.panelNote, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.3}>
            First: {view.first}
          </AppText>
        </>
      ) : (
        <AppText style={[styles.panelNote, { color: colors.textSecondary, marginTop: spacing.md }]} maxFontSizeMultiplier={1.3}>
          {view.note}
        </AppText>
      )}
    </ZoomWindow>
  );
}

export function PlayerRow({ p, onOpen, showLeague, divider }: { p: DeskPlayerView; onOpen?: () => void; showLeague?: boolean; divider?: boolean }) {
  const { divider: line, colors, isDark } = usePanel();
  const sub = [p.team, showLeague ? p.leagueName : '', !p.points && p.when ? p.when : ''].filter(Boolean).join(', ');
  return (
    <View style={[styles.playerRow, divider && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: line }]}>
      <PlayerAvatarSlot player={{ id: p.id, name: p.name, position: p.position, team: p.team }} tier="dense" nonInteractive="the whole row opens the player page" />
      <View style={styles.playerText}>
        <AppText style={[styles.playerName, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.3}>
          {p.name}
        </AppText>
        {sub ? (
          <AppText style={[styles.rowSub, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.3}>
            {sub}
          </AppText>
        ) : null}
      </View>
      {p.points ? (
        <AppText style={[styles.playerPoints, { color: isDark ? colors.successBright : colors.success }]} maxFontSizeMultiplier={1.2}>
          {p.points}
        </AppText>
      ) : null}
    </View>
  );
}

export function PlayersPanel({ players, onOpen, style }: { players: DeskPlayerView[]; onOpen: () => void; style?: StyleProp<ViewStyle> }) {
  const { panel, colors } = usePanel();
  const shown = players.slice(0, 3);
  return (
    <ZoomWindow
      onOpen={onOpen}
      accessibilityLabel={`Your players. ${shown.map((p) => `${p.name}${p.points ? ` ${p.points}` : ''}`).join(', ')}`}
      accessibilityHint="Opens your players"
      style={[panel, styles.panel, style]}
      testID="desk-players"
    >
      <CardFrost radius={20} />
      <AppText style={[styles.panelTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.3}>
        Your players
      </AppText>
      <View style={{ marginTop: spacing.xs }}>
        {shown.map((p, i) => (
          <PlayerRow key={p.id} p={p} divider={i > 0} />
        ))}
      </View>
    </ZoomWindow>
  );
}

const STEP_ICON: Record<FirstStep['key'], React.ComponentProps<typeof Ionicons>['name']> = { connect: 'link', sample: 'eye', practice: 'american-football', guide: 'book' };
const STEP_COLOR = (c: ReturnType<typeof usePanel>['colors']): Record<FirstStep['key'], string> => ({ connect: c.accent, sample: c.violet, practice: c.success, guide: c.premium });

export function StepsWindow({ steps, onOpen }: { steps: FirstStep[]; onOpen: (key: FirstStep['key']) => void }) {
  const { panel, colors, divider } = usePanel();
  return (
    <View style={[panel, styles.leagues]} testID="desk-steps">
      <CardFrost radius={20} />
      <AppText style={[styles.panelTitle, { color: colors.textPrimary, paddingHorizontal: spacing.lg, paddingTop: spacing.md }]} accessibilityRole="header" maxFontSizeMultiplier={1.3}>
        First steps
      </AppText>
      {steps.map((s, i) => (
        <PressableScale key={s.key} onPress={() => onOpen(s.key)} accessibilityRole="button" accessibilityLabel={`${s.title}. ${s.detail}`} style={[styles.leagueRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: divider }]}>
          <Ionicons name={STEP_ICON[s.key]} size={26} color={STEP_COLOR(colors)[s.key]} />
          <View style={styles.leagueText}>
            <AppText style={[styles.rowTitle, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.3}>
              {s.title}
            </AppText>
            <AppText style={[styles.rowSub, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.3}>
              {s.detail}
            </AppText>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
        </PressableScale>
      ))}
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
    <View style={{ gap: spacing.md }} testID="desk-skeleton" accessibilityLabel="Loading your Desk" accessible>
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
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, minHeight: 56 },
  brand: { fontSize: FS.titleSm, fontWeight: fontWeights.bold },
  avatarHit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  hero: { justifyContent: 'flex-end', paddingHorizontal: spacing.lg, paddingBottom: spacing.sm, gap: spacing.xs },
  todayButton: { marginHorizontal: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  todayText: { flex: 1, minWidth: 0 },
  todayLabel: { fontSize: FS.bodyLg, lineHeight: 22, fontWeight: fontWeights.bold },
  todayLeague: { fontSize: FS.bodySm, lineHeight: 20 },
  heroTitle: { fontSize: FS.display, lineHeight: 40, fontWeight: fontWeights.bold },
  heroDetail: { fontSize: FS.bodyLg, lineHeight: 24 },
  rail: { paddingHorizontal: spacing.md, gap: 9, paddingVertical: 4 },
  gameCard: { minWidth: 132, minHeight: 68, borderRadius: 14, overflow: 'hidden' },
  gameFill: { flex: 1, paddingHorizontal: 11, paddingVertical: 7, gap: 2, justifyContent: 'center' },
  gameStatus: { fontSize: FS.caption, lineHeight: 16, fontWeight: fontWeights.semibold },
  gameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  gameTeam: { fontSize: FS.bodySm, fontWeight: fontWeights.semibold, color: '#ffffff', flex: 1 },
  gameScore: { fontSize: FS.bodyLg, fontWeight: fontWeights.bold, color: '#ffffff', minWidth: 22, textAlign: 'right' },
  leagues: { marginHorizontal: spacing.md, overflow: 'hidden' },
  leagueRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 60, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  leagueText: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: FS.bodyLg, lineHeight: 22, fontWeight: fontWeights.semibold },
  rowSub: { fontSize: FS.bodySm, lineHeight: 20 },
  scores: { alignItems: 'flex-end', flexDirection: 'row', gap: spacing.sm },
  scoreMine: { fontSize: FS.headline, lineHeight: 30, fontWeight: fontWeights.bold },
  scoreTheirs: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold },
  trailing: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold },
  windowNote: { fontSize: FS.bodySm, paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
  pair: { flexDirection: 'row', gap: spacing.md, paddingHorizontal: spacing.md, flexWrap: 'wrap' },
  panel: { padding: spacing.lg, minHeight: 150, minWidth: 140 },
  panelTitle: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold },
  panelBig: { fontSize: FS.hero, lineHeight: 52, fontWeight: fontWeights.bold, marginTop: spacing.md },
  panelNote: { fontSize: FS.bodySm, lineHeight: 20 },
  playerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, paddingVertical: spacing.xs },
  playerText: { flex: 1, minWidth: 0 },
  playerName: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold },
  playerPoints: { fontSize: FS.bodyLg, fontWeight: fontWeights.bold },
  note: { marginHorizontal: spacing.md, padding: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  noteAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm },
});

/** One tap to the existing Today page of the league used last. Solid panel so it reads over both pictures; zooms like every window. */
export function TodayButton({ leagueName, onOpen }: { leagueName: string; onOpen: () => void }) {
  const { panel, colors } = usePanel();
  return (
    <ZoomWindow onOpen={onOpen} accessibilityLabel={`Today, ${leagueName}`} accessibilityHint="Opens Today for this league" style={[panel, styles.todayButton]} testID="desk-today">
      <CardFrost radius={20} />
      <View style={styles.todayText}>
        <AppText style={[styles.todayLabel, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.3}>
          Today
        </AppText>
        <AppText style={[styles.todayLeague, { color: colors.textSecondary }]} numberOfLines={1} maxFontSizeMultiplier={1.3}>
          {leagueName}
        </AppText>
      </View>
      <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
    </ZoomWindow>
  );
}
