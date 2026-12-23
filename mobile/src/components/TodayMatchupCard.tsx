import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import { SwingPlayers } from './MatchupModule';
import { Collapse } from './Presence';
import PressableScale from './PressableScale';
import TeamNameLink from './TeamNameLink';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import type { MatchupResponse } from '../lib/api';
import { matchupSwingPlayers, swingInputsFromMatchup } from '../lib/matchupModules';
import type { TeamStatusMatchup } from '../lib/teamStatus';
import { BENTO_HERO_HEIGHT } from '../lib/todayBento';
import { todayMatchupRing } from '../lib/todayView';
import { LINK_HIT_SLOP, radii, spacing, type ThemeColors, FS } from '../theme';
import Icon from './Icon';

/**
 * Today's matchup hero (approved bento mockup): "WK 12 · LIVE", both teams (avatar, name, record) around the two big scores, a
 * "13% to win" chip, a thin win bar and the one best-move line. Fixed height (`BENTO_HERO_HEIGHT`, the loading skeleton's too).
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
  const tone = { success: colors.success, accent: colors.accent, warning: colors.warning, muted: colors.textTertiary }[ring.tone];
  const chipColor = ring.chip ? (ring.chip.tone === 'warning' ? colors.warning : colors.success) : colors.textTertiary;
  const kicker = [ring.week, line.stateLabel ? line.stateLabel.toUpperCase() : null].filter(Boolean).join(' · ');
  const team = (name: string, shown: string, avatar: string | null, record: string | null, side: MatchupResponse['my_team'] | MatchupResponse['opponent'] | undefined, you: boolean) => (
    <View style={styles.team} testID={you ? 'today-matchup-me' : 'today-matchup-opponent'}>
      {/* A team name wraps (never an ellipsis); "You" stands in for your own name. */}
      <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={side?.roster_id ?? null} name={name} avatarId={avatar} ownerName={side?.owner_name} showAvatar avatarSize={52} vertical textStyle={styles.teamName}>
        {you ? <AppText style={styles.teamName}>{shown}</AppText> : undefined}
      </TeamNameLink>
      <AppText style={styles.record}>{record ?? ' '}</AppText>
    </View>
  );
  return (
    <View style={styles.card} testID="today-matchup">
      <View style={styles.kickerRow}>
        <AppText style={styles.kicker} numberOfLines={1}>
          {kicker}
        </AppText>
        {ring.chip ? <ToneBadge label={ring.chip.label} color={chipColor} size="xs" /> : null}
      </View>
      <View style={styles.teams}>
        {team(line.myName, 'You', line.myAvatar, line.myRecord, matchup?.my_team, true)}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={[ring.kicker, ring.scoreLine, ring.winLabel, ring.chip?.label].filter(Boolean).join('. ')}
          onPress={() => setOpen((v) => !v)}
          style={styles.center}
          testID="today-matchup-toggle"
        >
          {ring.mine != null ? (
            <View style={styles.scoreRow} testID="today-matchup-score">
              <AppText style={styles.score}>{ring.mine}</AppText>
              <AppText style={styles.vs}>vs</AppText>
              <AppText style={styles.score}>{ring.theirs}</AppText>
            </View>
          ) : (
            <AppText style={styles.caption}>{ring.beforeKickoff ? 'Games have not started' : 'Score not available yet'}</AppText>
          )}
          {ring.winLabel ? <ToneBadge label={ring.winLabel} color={tone} /> : <AppText style={styles.caption}>Win chance not modeled</AppText>}
          <Icon name={open ? 'chevron-up' : 'chevron-down'} size="sm" color={colors.textTertiary} />
        </Pressable>
        {team(line.opponentName, line.opponentName, line.opponentAvatar, line.opponentRecord, matchup?.opponent, false)}
      </View>
      <View style={styles.bar} accessibilityRole="image" accessibilityLabel={ring.pct != null ? `Win chance ${ring.pct}%` : 'Win chance not modeled'} testID="today-matchup-bar">
        {ring.pct != null ? <View style={[styles.barFill, { width: `${Math.max(2, Math.min(100, ring.pct))}%`, backgroundColor: tone }]} /> : null}
      </View>
      {move ? (
        <PressableScale accessibilityRole="link" accessibilityLabel={`Best move: ${move.text}. Open the lineup`} onPress={move.onPress} style={styles.move} testID="today-matchup-move">
          <AppText style={styles.moveText} numberOfLines={1}>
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
          <PressableScale accessibilityRole="link" onPress={onOpenMatchup} hitSlop={LINK_HIT_SLOP} style={styles.link}>
            <AppText style={styles.linkText}>Open matchup <Icon name="chevron-right" size="sm" color={colors.accent} /></AppText>
          </PressableScale>
        </View>
      </Collapse>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: { minHeight: BENTO_HERO_HEIGHT, backgroundColor: colors.glass, borderRadius: radii.lg, borderWidth: StyleSheet.hairlineWidth * 1.5, borderColor: colors.glassGlowBorder, padding: 14, gap: spacing.sm, shadowColor: colors.glassGlowShadow, shadowOpacity: 0.24, shadowRadius: 17, shadowOffset: { width: 0, height: 0 }, elevation: 6 }, // the ONE accent-glow module (web .glass-surface--primary)
    kickerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
    kicker: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.9, color: colors.textTertiary, flexShrink: 1 },
    teams: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 4 },
    team: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, alignItems: 'center' },
    teamName: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary, textAlign: 'center', flexShrink: 1 },
    record: { fontSize: FS.caption, color: colors.textTertiary, minHeight: 16, textAlign: 'center' },
    center: { alignItems: 'center', gap: 6, paddingTop: 6, minHeight: 44, flexShrink: 0 },
    scoreRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
    score: { fontSize: FS.headline, fontWeight: '800', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    vs: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textTertiary },
    caption: { fontSize: FS.caption, color: colors.textTertiary },
    bar: { height: 6, borderRadius: 3, overflow: 'hidden', backgroundColor: colors.surfaceSolid },
    barFill: { height: '100%', borderRadius: 3 },
    body: { gap: spacing.sm, paddingTop: spacing.xs },
    move: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
    moveText: { flex: 1, color: colors.textSecondary, fontSize: FS.bodySm },
    moveStrong: { color: colors.textPrimary, fontWeight: '700', fontSize: FS.bodySm },
    link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
    linkText: { color: colors.accent, fontWeight: '700', fontSize: FS.bodySm },
  });
}
