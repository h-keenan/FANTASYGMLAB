import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useValuationLens } from '../context/ValuationLensContext';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import ErrorState from './ErrorState';
import FreshnessLabel from './FreshnessLabel';
import GlassCard from './GlassCard';
import PremiumLock from './PremiumLock';
import { SkeletonText } from './Skeleton';
import TeamNameLink from './TeamNameLink';
import { SectionTitle } from './TitleKit';
import InfoMark from './InfoMark';
import PlayoffSosModule from './PlayoffSosModule';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { api, type PlayoffOddsTeam } from '../lib/api';
import { toUserErrorMessage } from '../lib/errorMessages';
import { isProOrNull } from '../lib/plan';
import { usePlanVersion } from '../lib/planChange';
import { percentColor } from '../lib/verdictToneTheme';
import { layout, spacing, type ThemeColors, FS } from '../theme';

const REASONS: Record<string, string> = {
  offseason: 'Playoff odds will be available once the regular season begins.',
  no_playoff_format: "This league's playoff format isn't set yet.",
  guillotine: 'Guillotine leagues have no playoff race. The lowest score each week is chopped, so there are no odds to show.',
  no_rankings_data: "We don't have enough roster data for this league yet.",
  unavailable: "Playoff odds aren't available for this league right now.",
};

/**
 * Rankings page section (web twin: LeagueRankingsContent PlayoffOddsSection): title, one line, then the Calculate button
 * (the simulation never starts by itself) or, once run, every team's odds inline plus the playoff schedule strength module.
 * A confirmed Free account sees the Pro lock as soon as the plan is read, without waiting on the odds run (the server still gates it).
 */
export default function PlayoffOddsSection({ leagueId, leagueName, myRosterId }: { leagueId: string; leagueName: string; myRosterId: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { lens } = useValuationLens(leagueId);
  const [state, setState] = useState<'idle' | 'loading' | 'error' | 'ready'>('idle');
  const [teams, setTeams] = useState<PlayoffOddsTeam[]>([]);
  const [asOf, setAsOf] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [locked, setLocked] = useState<{ title: string; body: string; cta?: string } | null>(null);
  const [weeksRemaining, setWeeksRemaining] = useState<number | null>(null);
  const [slopeFitted, setSlopeFitted] = useState(false);

  // A purchase made anywhere re-reads the plan: the lock clears and the section asks again (it re-locks only if still Free).
  const planVersion = usePlanVersion();
  const seenPlanVersion = useRef(planVersion);
  // A confirmed Free account sees the Pro lock at once: no Calculate tap just to learn the section is locked.
  useEffect(() => {
    let cancelled = false;
    if (seenPlanVersion.current !== planVersion) {
      seenPlanVersion.current = planVersion;
      setLocked(null);
    }
    api.getMe().then((me) => {
      if (!cancelled && isProOrNull(me?.user) === false) setLocked((cur) => cur ?? { title: '', body: '' });
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [planVersion]);

  const calculate = () => {
    setState('loading');
    setNote(null);
    api
      .getLeaguePlayoffOdds(leagueId, { lens })
      .then((res) => {
        if (res.is_premium === false) setLocked(res.upsell ?? { title: '', body: '' });
        setTeams(res.teams ?? []);
        setAsOf(res.sleeper_data_as_of ?? null);
        setWeeksRemaining(res.weeks_remaining ?? null);
        setSlopeFitted(Boolean(res.slope_fitted));
        if (res.reason || (res.teams ?? []).length === 0) setNote(REASONS[res.reason ?? ''] ?? REASONS.unavailable);
        setState('ready');
      })
      .catch((err) => {
        setNote(toUserErrorMessage(err, 'Could not calculate playoff odds.'));
        setState('error');
      });
  };

  const methodology =
    weeksRemaining === 0
      ? 'The regular season is over (or your league has no games left to simulate), so these are today’s final results, not a projection.'
      : `Ranked by simulated playoff odds across thousands of simulated completions of the ${weeksRemaining ?? ''} remaining week${weeksRemaining === 1 ? '' : 's'}, using your league’s real schedule and Roster Power. ${
          slopeFitted
            ? 'Win probabilities are calibrated against this league’s own real results so far.'
            : 'Early in the season, so win probabilities use a standard default model until more real results come in.'
        } This is a probabilistic estimate, not a guarantee.`;
  const showOdds = state === 'ready' && !locked && !note;

  return (
    <View style={styles.section} testID="rankings-playoff-odds">
      <SectionTitle icon="odds" topic="rankings" right={showOdds ? <InfoMark label="Playoff Odds" lines={[methodology]} /> : undefined}>Playoff Odds</SectionTitle>
      <AppText style={styles.line}>A simulation of the rest of the season: your real schedule and Roster Power, thousands of outcomes.</AppText>
      {state === 'idle' && !locked ? <Button label="Calculate playoff odds" variant="secondary" onPress={calculate} testID="rankings-playoff-calc" /> : null}
      {state === 'loading' && !locked ? <SkeletonText label="playoff odds" lines={2} /> : null}
      {state === 'error' && note && !locked ? <ErrorState title="Couldn't calculate playoff odds" message={note} onRetry={calculate} compact /> : null}
      {locked ? (
        <PremiumLock feature="playoff_odds" leagueName={leagueName} title={locked.title || 'Your real shot at the playoffs'} cta={locked.cta} description={locked.body || 'Playoff Odds is a Pro feature: a rest-of-season simulation of every team’s playoff chance and projected seed.'} />
      ) : null}
      {state === 'ready' && !locked && note ? <AppText style={styles.line}>{note}</AppText> : null}
      {showOdds ? (
        <>
          {asOf ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={asOf} /> : null}
          <GlassCard padding="none">
            {teams.map((team, index) => {
              const color = percentColor(colors, team.playoff_probability);
              const mine = Boolean(myRosterId) && String(team.roster_id) === myRosterId;
              const status = team.clinched ? 'Clinched' : team.eliminated ? 'Eliminated' : null;
              return (
                <View key={String(team.roster_id)} style={[styles.row, index < teams.length - 1 && styles.divider, mine && styles.rowMine]} testID={`rankings-playoff-row-${team.roster_id}`}>
                  <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={team.roster_id} name={team.team_name} avatarId={team.avatar_url} showAvatar avatarSize={36} fill>
                    <View style={styles.name}>
                      <View style={styles.nameRow}>
                        <AppText style={styles.team}>{team.team_name}</AppText>
                        {mine ? <ToneBadge label="You" color={colors.accent} textColor={colors.onAccent} solid /> : null}
                      </View>
                      <AppText style={styles.meta}>{`${team.record_label ? `${team.record_label} · ` : ''}Proj. ${team.median_final_wins}-${team.median_final_losses} · Seed #${team.median_seed}`}</AppText>
                      {status ? <AppText style={[styles.meta, { color }]}>{status}</AppText> : null}
                    </View>
                  </TeamNameLink>
                  <AppText style={[styles.odds, { color }]}>{`${Math.round(team.playoff_probability)}%`}</AppText>
                </View>
              );
            })}
          </GlassCard>
          <PlayoffSosModule />
        </>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    section: { gap: spacing.sm },
    line: { fontSize: FS.bodySm, color: colors.textSecondary },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: layout.rowMinHeight, paddingHorizontal: layout.cardPadding },
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    rowMine: { borderLeftWidth: 3, borderLeftColor: colors.accent, backgroundColor: colors.badgeBackground },
    divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    name: { flex: 1, minWidth: 0 },
    team: { flexShrink: 1, fontSize: FS.bodyLg, fontWeight: '600', color: colors.textPrimary },
    meta: { fontSize: FS.caption, color: colors.textSecondary },
    odds: { fontSize: FS.title, fontWeight: '700', fontVariant: ['tabular-nums'], minWidth: 56, textAlign: 'right' },
  });
}
