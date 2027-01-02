import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Surface } from './kit';

import AppText from './AppText';
import { SwingPlayers } from './MatchupModule';
import { Collapse } from './Presence';
import Button from './Button';
import PressableScale from './PressableScale';
import TeamNameLink from './TeamNameLink';
import ScoreCard, { type ScoreCardSide } from './ScoreCard';
import { useThemeMode } from '../context/ThemeModeContext';
import type { MatchupResponse } from '../lib/api';
import { matchupSwingPlayers, swingInputsFromMatchup } from '../lib/matchupModules';
import type { TeamStatusMatchup } from '../lib/teamStatus';
import { scoreCardView } from '../lib/scoreCard';
import { todayMatchupRing, todayScoreCardInput } from '../lib/todayView';
import { fontWeights, radii, spacing, type ThemeColors, FS } from '../theme';
import Icon from './Icon';

/**
 * Today's matchup hero (approved bento mockup): "WK 12 · LIVE", both teams (avatar, name, record) around the two big scores, a
 * "13% to win" chip, a thin win bar and the one best-move line. Sizes to its content (no minimum height, so no dead block under the win bar); the loading skeleton holds `BENTO_HERO_PHONE_HEIGHT`.
 * Tapping the score opens the detail (the swing players, with avatars) and a link to the Matchup screen; it is the ONE place
 * Today states the score and the win chance. No red: trailing / long shots are amber. Web twin: components/TodayMatchupCard.tsx.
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
  // Green while leading, amber while behind (never red); before kickoff the win chance's band decides (mid band reads green); no model: muted.
  const view = scoreCardView(todayScoreCardInput(line));
  // One side's tap targets: the crest and the name (with the record) both open the team sheet (the shared TeamNameLink).
  const sideOf = (name: string, shown: string, record: string | null, side: MatchupResponse['my_team'] | MatchupResponse['opponent'] | undefined, avatar: string | null, end = false): ScoreCardSide => ({
    name: shown,
    record,
    crest: (size) => <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={side?.roster_id ?? null} name={name} avatarId={avatar} ownerName={side?.owner_name} avatarOnly avatarSize={size} />,
    wrapName: (content) => (
      <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={side?.roster_id ?? null} name={name} ownerName={side?.owner_name} alignEnd={end}>
        {content}
      </TeamNameLink>
    ),
  });
  return (
    <Surface padding="lg" style={styles.card} testID="today-matchup">
      <ScoreCard
        view={view}
        mine={sideOf(line.myName, 'You', line.myRecord, matchup?.my_team, line.myAvatar)}
        theirs={sideOf(line.opponentName, line.opponentName, line.opponentRecord, matchup?.opponent, line.opponentAvatar, true)}
        emptyText={ring.beforeKickoff ? 'Games have not started' : 'Score not available yet'}
        noWinText="Win chance not modeled"
        expanded={open}
        onToggle={() => setOpen((v) => !v)}
        testIDs={{ root: 'today-matchup-card', mine: 'today-matchup-me', theirs: 'today-matchup-opponent', score: 'today-matchup-score', oppScore: 'today-matchup-opp-score', bar: 'today-matchup-bar', win: 'today-matchup-win', toggle: 'today-matchup-toggle', week: 'today-matchup-kicker', status: 'today-matchup-status' }}
      />
      {move ? (
        <PressableScale accessibilityRole="link" accessibilityLabel={`Best move: ${move.text}. Open the lineup`} onPress={move.onPress} style={styles.move} testID="today-matchup-move">
          <AppText style={styles.moveText}>
            Best move: <AppText style={styles.moveStrong}>{move.text}</AppText>
          </AppText>
          <Icon name="chevron-right" size="sm" color={colors.accent} />
        </PressableScale>
      ) : move === null ? (
        <View style={styles.move} testID="today-matchup-nomove">
          <AppText style={styles.caption}>No better lineup move right now</AppText>
        </View>
      ) : null}
      <Collapse open={open}>
        <View style={styles.body}>
          <SwingPlayers swing={swing} />
          <Button label="Open matchup" trailingIcon="arrow-right" variant="ghost" style={styles.open} onPress={onOpenMatchup} testID="today-matchup-open" />
        </View>
      </Collapse>
    </Surface>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: { gap: spacing.sm },
    caption: { fontSize: FS.caption, color: colors.textTertiary },
    body: { gap: spacing.sm, paddingTop: spacing.xs },
    open: { alignSelf: 'flex-start' },
    move: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
    moveText: { flex: 1, color: colors.textSecondary, fontSize: FS.bodySm },
    moveStrong: { color: colors.textPrimary, fontWeight: '700', fontSize: FS.bodySm },
  });
}
