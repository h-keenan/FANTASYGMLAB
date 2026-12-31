import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AnimatedCard from './AnimatedCard';
import AppText from './AppText';
import Button from './Button';
import HeroCard from './HeroCard';
import PhotoRow, { type PhotoRowPlayer } from './PhotoRow';
import PressableScale from './PressableScale';
import Tag from './Tag';
import TeamNameLink from './TeamNameLink';
import { SectionTitle } from './TitleKit';
import { useThemeMode } from '../context/ThemeModeContext';
import { MATCHUP_COPY, type MatchupHeroView, type MatchupPlayerLike, type MatchupSwapView } from '../lib/matchupView';
import { recordLabel } from '../lib/matchupPresentation';
import type { MatchupSide } from '../lib/api';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * The Matchup hero and the best-swap card (twins of web-next components/MatchupSummary.tsx; logic in lib/matchupView.ts).
 * Hero: win chance, both teams with the projected points, a win-chance bar whose opponent side is neutral grey, and the one
 * line that says who leads. Best swap: Start and Sit photo rows, the gain in green, the full reason, Plan this swap and Range.
 */
export function MatchupSummaryHero({
  hero,
  mine,
  opponent,
  leagueId,
  leagueName,
}: {
  hero: MatchupHeroView;
  mine: MatchupSide;
  opponent: MatchupSide;
  leagueId: string;
  leagueName: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const side = (team: MatchupSide, projected: string | null, accent: string) => (
    <View style={styles.team}>
      <TeamNameLink
        leagueId={leagueId}
        leagueName={leagueName}
        rosterId={team.roster_id}
        name={team.team_name}
        ownerName={team.owner_name}
        avatarId={team.avatar_url}
        showAvatar
        avatarSize={56}
        avatarStyle={StyleSheet.flatten([styles.avatar, { borderColor: accent }])}
        vertical
        textStyle={styles.teamName}
      />
      <AppText style={styles.record}>{recordLabel(team)}</AppText>
      {projected ? (
        <>
          <AppText style={styles.points}>{projected}</AppText>
          <AppText style={styles.pointsLabel}>{MATCHUP_COPY.projected}</AppText>
        </>
      ) : (
        <AppText style={styles.pointsLabel}>{MATCHUP_COPY.notProjected}</AppText>
      )}
    </View>
  );
  return (
    <HeroCard testID="matchup-hero" kicker={hero.winChance ?? undefined} title={hero.summary} tag={{ label: hero.stateTag, tone: 'neutral' }}>
      <View style={styles.teams}>
        {side(mine, hero.myProjected, colors.accent)}
        <AppText style={styles.vs}>vs</AppText>
        {side(opponent, hero.opponentProjected, colors.textTertiary)}
      </View>
      {hero.barPercent != null ? (
        <View style={styles.track} testID="matchup-win-bar" accessibilityLabel={hero.winChance ?? undefined}>
          <View style={[styles.fill, { width: `${hero.barPercent}%` }]} />
        </View>
      ) : null}
    </HeroCard>
  );
}

function photoOf(player: MatchupPlayerLike): PhotoRowPlayer {
  return { playerId: player.player_id, name: player.name ?? 'Player', position: player.position, team: player.team, tier: player.tier };
}

export function BestSwapCard({
  swap,
  moveCount,
  onPlan,
  onAllMoves,
  onOpenPlayer,
  range,
}: {
  swap: MatchupSwapView;
  moveCount: number;
  onPlan: () => void;
  onAllMoves: () => void;
  onOpenPlayer: (player: MatchupPlayerLike) => void;
  /** The weekly-range comparison, drawn under the actions when Range is open. */
  range?: React.ReactNode;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [showRange, setShowRange] = useState(false);
  return (
    <View style={styles.section} testID="matchup-best-swap">
      <SectionTitle
        icon="moves"
        topic="matchup"
        right={
          moveCount > 1 ? (
            <PressableScale onPress={onAllMoves} accessibilityRole="button" testID="matchup-all-moves">
              <AppText style={styles.link}>{`${MATCHUP_COPY.allMoves} (${moveCount})`}</AppText>
            </PressableScale>
          ) : undefined
        }
      >
        {MATCHUP_COPY.bestSwap}
      </SectionTitle>
      <AnimatedCard style={styles.card}>
        <View style={styles.top}>
          <Tag label={swap.slot} tone="caution" />
          <AppText style={styles.headline}>{swap.headline}</AppText>
          {swap.gainText ? (
            <View style={styles.gain}>
              <AppText style={styles.gainValue} testID="matchup-swap-gain">{swap.gainText}</AppText>
              <AppText style={styles.gainLabel}>{swap.gainLabel}</AppText>
            </View>
          ) : null}
        </View>
        <PhotoRow
          testID="matchup-swap-start"
          title={swap.start.title}
          sub={swap.start.sub}
          photo={photoOf(swap.start.player)}
          trailingTag={{ label: MATCHUP_COPY.start, tone: 'neutral' }}
          onPress={swap.start.player.player_id ? () => onOpenPlayer(swap.start.player) : undefined}
          last={!swap.sit}
        />
        {swap.sit ? (
          <PhotoRow
            testID="matchup-swap-sit"
            title={swap.sit.title}
            sub={swap.sit.sub}
            photo={photoOf(swap.sit.player)}
            trailingTag={{ label: MATCHUP_COPY.sit, tone: 'caution' }}
            onPress={swap.sit.player.player_id ? () => onOpenPlayer(swap.sit!.player) : undefined}
            last
          />
        ) : null}
        <AppText style={styles.reason} testID="matchup-swap-reason">{swap.reason}</AppText>
        <View style={styles.actions}>
          <View style={styles.primary}>
            <Button label={MATCHUP_COPY.planSwap} onPress={onPlan} />
          </View>
          <Button label={showRange ? MATCHUP_COPY.hideRange : MATCHUP_COPY.range} variant="secondary" onPress={() => setShowRange((open) => !open)} />
        </View>
        {showRange ? range : null}
      </AnimatedCard>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    teams: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
    team: { flex: 1, minWidth: 0, alignItems: 'center', gap: 2 },
    avatar: { borderWidth: 2 },
    teamName: { fontSize: FS.bodyLg, fontWeight: '600', color: colors.textPrimary, textAlign: 'center' },
    record: { fontSize: FS.bodySm, color: colors.textSecondary },
    points: { fontSize: FS.display, lineHeight: 40, fontWeight: '700', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    pointsLabel: { fontSize: FS.bodySm, color: colors.textSecondary },
    vs: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary, marginTop: spacing.xl },
    track: { height: 8, borderRadius: radii.pill, backgroundColor: colors.glassDivider, overflow: 'hidden' },
    fill: { height: 8, borderRadius: radii.pill, backgroundColor: colors.accent },
    section: { gap: spacing.sm },
    link: { fontSize: FS.bodySm, fontWeight: '600', color: colors.accent },
    card: { padding: spacing.md, gap: spacing.sm },
    top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    headline: { flex: 1, fontSize: FS.bodySm, color: colors.textSecondary },
    gain: { alignItems: 'flex-end' },
    gainValue: { fontSize: FS.headline, lineHeight: 30, fontWeight: '700', color: colors.successText, fontVariant: ['tabular-nums'] },
    gainLabel: { fontSize: FS.label, color: colors.textSecondary },
    reason: { fontSize: FS.body, lineHeight: 22, color: colors.textPrimary },
    actions: { flexDirection: 'row', gap: spacing.sm },
    primary: { flex: 1 },
  });
}
