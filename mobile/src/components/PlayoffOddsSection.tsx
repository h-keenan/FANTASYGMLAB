import React, { useMemo, useState } from 'react';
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
import { useThemeMode } from '../context/ThemeModeContext';
import { api, type PlayoffOddsTeam } from '../lib/api';
import { toUserErrorMessage } from '../lib/errorMessages';
import { oddsPreviewTeams } from '../lib/playoffOddsPreview';
import { percentColor } from '../lib/verdictToneTheme';
import { layout, spacing, type ThemeColors, FS } from '../theme';

const REASONS: Record<string, string> = {
  offseason: 'Playoff odds will be available once the regular season begins.',
  no_playoff_format: "This league's playoff format isn't set yet.",
  no_rankings_data: "We don't have enough roster data for this league yet.",
  unavailable: "Playoff odds aren't available for this league right now.",
};

/**
 * Rankings page section (web twin: LeagueRankingsContent PlayoffOddsSection): title, one line, then the Calculate button
 * (the simulation never starts by itself) or, once run, the top few teams with "See all" opening the full odds view.
 */
export default function PlayoffOddsSection({ leagueId, leagueName, myRosterId, onSeeAll }: { leagueId: string; leagueName: string; myRosterId: string; onSeeAll: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [state, setState] = useState<'idle' | 'loading' | 'error' | 'ready'>('idle');
  const [teams, setTeams] = useState<PlayoffOddsTeam[]>([]);
  const [asOf, setAsOf] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [locked, setLocked] = useState<{ title: string; body: string } | null>(null);

  const calculate = () => {
    setState('loading');
    setNote(null);
    api
      .getLeaguePlayoffOdds(leagueId)
      .then((res) => {
        if (res.is_premium === false) setLocked(res.upsell ?? { title: '', body: '' });
        setTeams(res.teams ?? []);
        setAsOf(res.sleeper_data_as_of ?? null);
        if (res.reason || (res.teams ?? []).length === 0) setNote(REASONS[res.reason ?? ''] ?? REASONS.unavailable);
        setState('ready');
      })
      .catch((err) => {
        setNote(toUserErrorMessage(err, 'Could not calculate playoff odds.'));
        setState('error');
      });
  };

  return (
    <View style={styles.section} testID="rankings-playoff-odds">
      <SectionTitle>Playoff Odds</SectionTitle>
      <AppText style={styles.line}>A simulation of the rest of the season: your real schedule and Roster Power, thousands of outcomes.</AppText>
      {state === 'idle' ? <Button label="Calculate playoff odds" variant="secondary" onPress={calculate} testID="rankings-playoff-calc" /> : null}
      {state === 'loading' ? <SkeletonText label="playoff odds" lines={2} /> : null}
      {state === 'error' && note ? <ErrorState title="Couldn't calculate playoff odds" message={note} onRetry={calculate} compact /> : null}
      {state === 'ready' && locked ? (
        <PremiumLock feature="playoff_odds" leagueName={leagueName} title={locked.title || 'Your real shot at the playoffs'} description={locked.body || 'Playoff Odds is a Pro feature: a rest-of-season simulation of every team’s playoff chance and projected seed.'} />
      ) : null}
      {state === 'ready' && !locked && note ? <AppText style={styles.line}>{note}</AppText> : null}
      {state === 'ready' && !locked && !note ? (
        <>
          {asOf ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={asOf} /> : null}
          <GlassCard padding="none">
            {oddsPreviewTeams(teams, myRosterId).map((team, index, list) => {
              const color = percentColor(colors, team.playoff_probability);
              return (
                <View key={String(team.roster_id)} style={[styles.row, index < list.length - 1 && styles.divider]}>
                  <TeamNameLink leagueId={leagueId} leagueName={leagueName} rosterId={team.roster_id} name={team.team_name} avatarId={team.avatar_url}>
                    <View style={styles.name}>
                      <AppText style={styles.team} numberOfLines={1}>{team.team_name}</AppText>
                      <AppText style={styles.meta} numberOfLines={1}>{`${team.record_label ? `${team.record_label} · ` : ''}Seed #${team.median_seed}`}</AppText>
                    </View>
                  </TeamNameLink>
                  <AppText style={[styles.odds, { color }]}>{`${Math.round(team.playoff_probability)}%`}</AppText>
                </View>
              );
            })}
          </GlassCard>
          <Button label="See all" variant="ghost" onPress={onSeeAll} testID="rankings-playoff-see-all" />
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
    divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    name: { flex: 1, minWidth: 0 },
    team: { fontSize: FS.bodyLg, fontWeight: '600', color: colors.textPrimary },
    meta: { fontSize: FS.caption, color: colors.textSecondary },
    odds: { fontSize: FS.title, fontWeight: '700', fontVariant: ['tabular-nums'], minWidth: 56, textAlign: 'right' },
  });
}
