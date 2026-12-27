import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import { SwingPlayers } from './MatchupModule';
import { Collapse } from './Presence';
import Button from './Button';
import PressableScale from './PressableScale';
import TeamNameLink from './TeamNameLink';
import { useThemeMode } from '../context/ThemeModeContext';
import type { MatchupResponse } from '../lib/api';
import { matchupSwingPlayers, swingInputsFromMatchup } from '../lib/matchupModules';
import type { TeamStatusMatchup } from '../lib/teamStatus';
import { todayMatchupRing } from '../lib/todayView';
import { todayBigNumbers, type DayBigSide } from '../lib/todayDay';
import { fontWeights, spacing, type ThemeColors, FS } from '../theme';
import Icon from './Icon';

/**
 * Today's matchup (Apple dark, an open section with no card): both teams with the two big scores, then plain lines of text under
 * them ("Leading by 8.7", "62% to win"), then the one best-move line. It is the ONE place Today states the score and the win chance.
 * Tapping the lines opens the swing players and a link to the Matchup screen. Green only when leading; trailing or a long shot is
 * plain text, never red. Web twin: components/TodayMatchupCard.tsx.
 */
export default function TodayMatchupCard({
  line,
  matchup,
  leagueId,
  leagueName,
  onOpenMatchup,
  move,
}: {
  line: TeamStatusMatchup;
  matchup: MatchupResponse | null;
  leagueId: string;
  leagueName: string;
  onOpenMatchup: () => void;
  /** The single best move for this matchup (lib/todayView.ts todayMatchupMove) and what its tap opens: the lineup planner on that swap. `null`: the muted "no better move" line. */
  move?: { text: string; onPress: () => void } | null;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const ring = todayMatchupRing(line);
  const swing = matchup?.my_team && matchup.opponent ? matchupSwingPlayers(swingInputsFromMatchup(matchup.my_team, matchup.opponent).inputs, matchup.opponent.team_name) : [];
  const bigNumbers = todayBigNumbers({ myProjected: line.myProjected, opponentProjected: line.opponentProjected, live: line.live, beforeKickoff: line.beforeKickoff });
  const leading = ring.chip?.tone === 'success';
  const noScore = bigNumbers.me.big == null && bigNumbers.them.big == null;
  const kickerText = [ring.week, `vs ${line.opponentName}`, line.stateLabel ?? null].filter(Boolean).join(' \u00B7 ');
  const team = (name: string, shown: string, record: string | null, side: MatchupResponse['my_team'] | MatchupResponse['opponent'] | undefined, you: boolean, big: DayBigSide) => (
    <View style={[styles.team, you ? styles.teamLeft : styles.teamRight]} testID={you ? 'today-matchup-me' : 'today-matchup-opponent'}>
      {/* A team name wraps (never an ellipsis); "You" stands in for your own name. Plain text: no avatar, no ring. */}
      <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={side?.roster_id ?? null} name={name} ownerName={side?.owner_name} textStyle={styles.teamName}>
        {you ? <AppText style={styles.teamName}>{shown}</AppText> : undefined}
      </TeamNameLink>
      {record ? <AppText style={styles.record}>{record}</AppText> : null}
      {big.big != null ? (
        <View style={you ? styles.bigLeft : styles.bigRight} testID={you ? 'today-big-me' : 'today-big-opponent'}>
          <AppText style={styles.bigNumber}>{big.big}</AppText>
          {big.sub ? <AppText style={styles.caption}>{big.sub}</AppText> : null}
        </View>
      ) : null}
    </View>
  );
  return (
    <View style={styles.card} testID="today-matchup">
      <AppText style={styles.kicker} testID="today-matchup-kicker">
        {kickerText}
      </AppText>
      <View style={styles.teams} testID="today-matchup-teams">
        {team(line.myName, 'You', line.myRecord, matchup?.my_team, true, bigNumbers.me)}
        {team(line.opponentName, line.opponentName, line.opponentRecord, matchup?.opponent, false, bigNumbers.them)}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={[ring.kicker, ring.scoreLine, ring.winLabel, ring.chip?.label].filter(Boolean).join('. ')}
        onPress={() => setOpen((v) => !v)}
        style={styles.toggle}
        testID="today-matchup-toggle"
      >
        <View style={styles.lines}>
          {noScore ? (
            <AppText style={styles.winText} testID="today-matchup-score">
              {ring.beforeKickoff ? 'Games have not started' : 'Score not available yet'}
            </AppText>
          ) : null}
          {ring.chip ? (
            <AppText style={[styles.chipText, { color: leading ? colors.success : colors.textPrimary }]} testID="today-matchup-chip">
              {ring.chip.label}
            </AppText>
          ) : null}
          <AppText style={styles.winText} testID="today-matchup-win">
            {ring.winLabel ? (ring.pct != null ? `${ring.pct}% to win` : ring.winLabel) : 'Win chance not modeled'}
          </AppText>
        </View>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size="sm" color={colors.textTertiary} />
      </Pressable>
      {move ? (
        <PressableScale accessibilityRole="link" accessibilityLabel={`Best move: ${move.text}. Open the lineup`} onPress={move.onPress} style={styles.move} testID="today-matchup-move">
          <AppText style={styles.moveText}>
            Best move: <AppText style={styles.moveStrong}>{move.text}</AppText>
          </AppText>
          <Icon name="chevron-right" size="sm" color={colors.textTertiary} />
        </PressableScale>
      ) : move === null ? (
        <View style={styles.move} testID="today-matchup-nomove">
          <AppText style={styles.caption}>No better lineup move right now</AppText>
        </View>
      ) : null}
      <Collapse open={open}>
        <View style={styles.body}>
          <SwingPlayers swing={swing} />
          <Button label="Open matchup" variant="ghost" style={styles.open} onPress={onOpenMatchup} testID="today-matchup-open" />
        </View>
      </Collapse>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: { gap: spacing.sm },
    kicker: { fontSize: FS.bodySm, color: colors.textSecondary },
    teams: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
    team: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
    teamLeft: { alignItems: 'flex-start' },
    teamRight: { alignItems: 'flex-end' },
    teamName: { fontSize: FS.body, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    record: { fontSize: FS.bodySm, color: colors.textSecondary },
    bigLeft: { alignItems: 'flex-start', marginTop: spacing.xs },
    bigRight: { alignItems: 'flex-end', marginTop: spacing.xs },
    bigNumber: { fontSize: FS.display, lineHeight: 40, fontWeight: fontWeights.bold, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    caption: { fontSize: FS.bodySm, color: colors.textSecondary },
    toggle: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
    lines: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: spacing.md },
    chipText: { fontSize: FS.body, fontWeight: fontWeights.semibold },
    winText: { fontSize: FS.body, color: colors.textSecondary },
    body: { gap: spacing.sm, paddingTop: spacing.xs },
    open: { alignSelf: 'flex-start' },
    move: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
    moveText: { flex: 1, color: colors.textSecondary, fontSize: FS.bodySm },
    moveStrong: { color: colors.textPrimary, fontWeight: '700', fontSize: FS.bodySm },
  });
}
