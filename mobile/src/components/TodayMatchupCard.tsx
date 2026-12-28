import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Surface } from './kit';

import AppText from './AppText';
import { SwingPlayers } from './MatchupModule';
import { Collapse } from './Presence';
import Button from './Button';
import CircularProgressRing from './CircularProgressRing';
import PressableScale from './PressableScale';
import TeamNameLink from './TeamNameLink';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import type { MatchupResponse } from '../lib/api';
import { matchupSwingPlayers, swingInputsFromMatchup } from '../lib/matchupModules';
import type { TeamStatusMatchup } from '../lib/teamStatus';
import { todayMatchupRing } from '../lib/todayView';
import { fontWeights, spacing, type ThemeColors, FS } from '../theme';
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
  const toneKey: 'success' | 'warning' | 'muted' = ring.chip ? ring.chip.tone : ring.tone === 'muted' ? 'muted' : ring.tone === 'warning' ? 'warning' : 'success';
  const tone = { success: colors.success, warning: colors.warning, muted: colors.textTertiary }[toneKey];
  const chipColor = ring.chip ? (ring.chip.tone === 'warning' ? colors.warning : colors.success) : colors.textTertiary;
  const projected = (n: number | null) => (n != null ? `${n.toFixed(1)} projected` : null);
  const kicker = [ring.week, line.stateLabel ? line.stateLabel : null].filter(Boolean).join(' · ');
  // One column per side on the same axes: name, record, score, projected. Yours hugs the left edge, theirs the right edge.
  const team = (name: string, shown: string, record: string | null, side: MatchupResponse['my_team'] | MatchupResponse['opponent'] | undefined, you: boolean, score: string | null, proj: number | null) => (
    <View style={[styles.team, !you && styles.teamEnd]} testID={you ? 'today-matchup-me' : 'today-matchup-opponent'}>
      {/* A team name wraps (never an ellipsis); "You" stands in for your own name. */}
      <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={side?.roster_id ?? null} name={name} ownerName={side?.owner_name} alignEnd={!you} textStyle={[styles.teamName, !you && styles.textEnd]}>
        {you ? <AppText style={styles.teamName}>{shown}</AppText> : undefined}
      </TeamNameLink>
      <AppText style={[styles.record, !you && styles.textEnd]}>{record ?? ' '}</AppText>
      {score != null ? (
        <AppText style={[styles.score, !you && styles.textEnd]} testID={you ? 'today-matchup-score' : undefined} maxFontSizeMultiplier={1.15} adjustsFontSizeToFit numberOfLines={1}>
          {score}
        </AppText>
      ) : null}
      <AppText style={[styles.proj, !you && styles.textEnd]}>{projected(proj)}</AppText>
    </View>
  );
  return (
    <Surface padding="lg" style={styles.card} testID="today-matchup">
      <View style={styles.kickerRow}>
        <AppText style={styles.kicker}>{kicker}</AppText>
        {ring.chip ? <ToneBadge label={ring.chip.label} color={chipColor} size="xs" /> : null}
      </View>
      <View style={styles.teams}>
        {team(line.myName, 'You', line.myRecord, matchup?.my_team, true, ring.mine, line.myProjected)}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={[ring.kicker, ring.scoreLine, ring.winLabel, ring.chip?.label].filter(Boolean).join('. ')}
          onPress={() => setOpen((v) => !v)}
          style={styles.center}
          testID="today-matchup-toggle"
        >
          {ring.pct != null ? (
            <CircularProgressRing percent={ring.pct} size={92} strokeWidth={7} color={tone} valueLabel={`${Math.round(ring.pct)}%`} valueFontScale={0.24} innerLabel="to win" />
          ) : (
            <AppText style={styles.ringCaption}>{ring.mine == null ? (ring.beforeKickoff ? 'Games have not started' : 'Score not available yet') : 'Win chance not modeled'}</AppText>
          )}
          <Icon name={open ? 'chevron-up' : 'chevron-down'} size="sm" color={colors.textTertiary} />
        </Pressable>
        {team(line.opponentName, line.opponentName, line.opponentRecord, matchup?.opponent, false, ring.theirs, line.opponentProjected)}
      </View>
      <View style={styles.bar} accessibilityRole="image" accessibilityLabel={ring.pct != null ? `Win chance ${ring.pct}%` : 'Win chance not modeled'} testID="today-matchup-bar">
        {ring.pct != null ? <View style={[styles.barFill, { width: `${Math.max(2, Math.min(100, ring.pct))}%`, backgroundColor: tone }]} /> : null}
      </View>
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
    kickerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
    kicker: { fontSize: FS.bodySm, fontWeight: fontWeights.semibold, color: colors.textSecondary, flexShrink: 1 },
    teams: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    team: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, alignItems: 'flex-start' },
    teamEnd: { alignItems: 'flex-end' },
    textEnd: { textAlign: 'right' },
    teamName: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary, flexShrink: 1 },
    record: { fontSize: FS.caption, color: colors.textTertiary, minHeight: 16 },
    center: { alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 44, flexShrink: 0 },
    score: { fontSize: FS.display, lineHeight: 40, marginTop: spacing.xs, fontWeight: fontWeights.bold, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    caption: { fontSize: FS.caption, color: colors.textTertiary },
    ringCaption: { fontSize: FS.caption, color: colors.textTertiary, textAlign: 'center', maxWidth: 92 },
    proj: { fontSize: FS.caption, color: colors.textSecondary },
    bar: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: colors.surfaceSolid },
    barFill: { height: '100%', borderRadius: 3 },
    body: { gap: spacing.sm, paddingTop: spacing.xs },
    open: { alignSelf: 'flex-start' },
    move: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
    moveText: { flex: 1, color: colors.textSecondary, fontSize: FS.bodySm },
    moveStrong: { color: colors.textPrimary, fontWeight: '700', fontSize: FS.bodySm },
  });
}
