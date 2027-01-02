import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AnimatedCard from './AnimatedCard';
import AppText from './AppText';
import Button from './Button';
import GlassCard from './GlassCard';
import { HeroEnter } from './Enter';
import ScoreCard, { ScoreHeadline, type ScoreCardSide } from './ScoreCard';
import PhotoRow, { type PhotoRowPlayer } from './PhotoRow';
import PressableScale from './PressableScale';
import Tag from './Tag';
import TeamNameLink from './TeamNameLink';
import { SectionTitle } from './TitleKit';
import { useThemeMode } from '../context/ThemeModeContext';
import { MATCHUP_COPY, type MatchupHeroView, type MatchupPlayerLike, type MatchupSwapView } from '../lib/matchupView';
import { scoreCardView } from '../lib/scoreCard';
import type { MatchupSide } from '../lib/api';
import { layout, radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * The Matchup hero and the best-swap card (twins of web-next components/MatchupSummary.tsx; logic in lib/matchupView.ts).
 * Hero: win chance, both teams with the projected points, a win-chance bar whose opponent side is neutral grey, and the one
 * line that says who leads. Best swap: Start and Sit photo rows, the gain in green, the full reason, Plan this swap and Range.
 */
/** "3-6" or "3-6-1"; null when the league has not reported a record (never a dash placeholder). */
function sideRecord(team: MatchupSide): string | null {
  return team.wins == null || team.losses == null ? null : `${team.wins}-${team.losses}${team.ties ? `-${team.ties}` : ''}`;
}

/** Both sides of the score card for a real matchup: the crest and the name (with the record) each open the team sheet. */
export function matchupScoreSides(mine: MatchupSide, opponent: MatchupSide, leagueId: string, leagueName: string): { mine: ScoreCardSide; theirs: ScoreCardSide } {
  const side = (team: MatchupSide, shown: string, end: boolean): ScoreCardSide => ({
    name: shown,
    record: sideRecord(team),
    crest: (size) => <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={team.roster_id} name={team.team_name} ownerName={team.owner_name} avatarId={team.avatar_url} avatarOnly avatarSize={size} />,
    wrapName: (content) => (
      <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={team.roster_id} name={team.team_name} ownerName={team.owner_name} alignEnd={end}>
        {content}
      </TeamNameLink>
    ),
  });
  return { mine: side(mine, 'You', false), theirs: side(opponent, opponent.team_name || 'Opponent', true) };
}

export function MatchupSummaryHero({
  hero,
  week,
  mine,
  opponent,
  leagueId,
  leagueName,
}: {
  hero: MatchupHeroView;
  /** "Week 10"; null when the league has no current week. */
  week: string | null;
  mine: MatchupSide;
  opponent: MatchupSide;
  leagueId: string;
  leagueName: string;
}) {
  const view = scoreCardView({
    week,
    status: hero.stateTag,
    mineScore: hero.myProjected != null ? Number(hero.myProjected) : null,
    theirsScore: hero.opponentProjected != null ? Number(hero.opponentProjected) : null,
    winPercent: hero.barPercent,
    decided: hero.stateTag === 'Final',
    basis: 'projected',
    mineName: 'You',
    theirsName: opponent.team_name || 'Opponent',
  });
  const sides = matchupScoreSides(mine, opponent, leagueId, leagueName);
  return (
    <HeroEnter scope="matchup-hero">
      <GlassCard variant="primary" testID="matchup-hero">
        <View style={{ gap: layout.innerGap }}>
          <ScoreHeadline title={hero.headline} detail={hero.detail} testID="matchup-headline" />
          <ScoreCard
            view={view}
            mine={sides.mine}
            theirs={sides.theirs}
            emptyText={MATCHUP_COPY.notProjected}
            testIDs={{ root: 'matchup-score-card', bar: 'matchup-win-bar', win: 'matchup-win-chance', score: 'matchup-my-score', oppScore: 'matchup-opp-score', week: 'matchup-kicker', status: 'matchup-state' }}
          />
        </View>
      </GlassCard>
    </HeroEnter>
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
