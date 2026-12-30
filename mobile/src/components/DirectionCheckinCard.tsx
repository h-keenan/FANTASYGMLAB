import React, { useEffect, useMemo, useReducer, useState } from 'react';
import { useValuationLens } from '../context/ValuationLensContext';
import { StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';

import AccentCard from './AccentCard';
import AppText from './AppText';
import Button from './Button';
import { useThemeMode } from '../context/ThemeModeContext';
import { useGmStance } from '../context/GmStanceContext';
import { api, type TeamStance, type ValuationLens } from '../lib/api';
import {
  DIRECTION_CHECKIN_INITIAL,
  directionChangedMessage,
  directionCheckinReducer,
  directionSwitchLabel,
  type DirectionCheckinAction,
  type DirectionCheckinOption,
} from '../lib/directionCheckin';
import {
  deadlineCardDue,
  detectSeasonSplash,
  needsStandings,
  playoffField,
  seasonCalendar,
  type SeasonCalendar,
  type StandingsFacts,
} from '../lib/seasonMomentsView';
import { useFirstRunPrompt } from '../lib/useFirstRunPrompt';
import SeasonMomentSplash from './SeasonMomentSplash';

/** The real standings the playoff splashes read: every team's record / seed / points, which one is mine, who I play. */
async function readStandings(leagueId: string, lens: ValuationLens, playoffTeams: number | null): Promise<StandingsFacts | null> {
  const [rankings, matchup] = await Promise.all([api.getLeagueTeamRankings(leagueId, { lens }), api.getLeagueMatchup(leagueId, { lens })]);
  const myRosterId = matchup.my_team?.roster_id ?? null;
  if (!rankings.standings_available || !myRosterId) return null;
  return {
    teams: rankings.teams.map((t) => ({
      rosterId: t.roster_id,
      name: t.team_name || t.owner_name || 'Team',
      avatarId: t.avatar_url,
      wins: t.wins,
      losses: t.losses,
      ties: t.ties,
      recordLabel: t.record_label,
      pointsFor: t.points_for,
      standingRank: t.standing_rank ?? null,
    })),
    myRosterId,
    opponentRosterId: matchup.opponent?.roster_id ?? null,
    playoffTeams: playoffTeams ?? rankings.playoff_teams ?? null,
  };
}
import { spacing, type ThemeColors, FS } from '../theme';
import Icon from './Icon';

/**
 * Dashboard direction check-in (mirrors web-next's DirectionCheckinCard). A few
 * times a season (start of season, midseason, trade deadline, playoff push) the
 * server says whether to ask if the declared Team Situation still fits and
 * writes the words (lib/directionCheckin.ts, modules/direction_checkin.py).
 * Switching goes through GmStanceContext, the same optimistic Team Situation
 * write every other mobile screen uses, so the rest of the app updates at once.
 * Every answer, a dismissal included, ends that moment for the season: no nag
 * loop. Self-fetching and silent on any failure.
 */
export default function DirectionCheckinCard({
  leagueId,
  leagueName = '',
  onNavigate,
  onChanged,
}: {
  leagueId: string;
  leagueName?: string;
  onNavigate?: (name: string, params?: object) => void;
  onChanged?: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [state, dispatch] = useReducer(directionCheckinReducer, DIRECTION_CHECKIN_INITIAL);
  const { setStance } = useGmStance(leagueId);
  const { lens, lensReady } = useValuationLens(leagueId);
  const [calendar, setCalendar] = useState<SeasonCalendar | null>(null);
  const [standings, setStandings] = useState<StandingsFacts | null>(null);
  const [splashDone, setSplashDone] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .getDirectionCheckin(leagueId)
      .then((response) => {
        if (cancelled) return;
        setCalendar(seasonCalendar(response?.calendar));
        dispatch({ type: 'loaded', response });
      })
      .catch(() => {
        if (!cancelled) dispatch({ type: 'loaded', response: null });
      });
    return () => {
      cancelled = true;
    };
  }, [leagueId]);

  // The playoff splashes need the real standings, read only in the playoff-start week.
  const wantStandings = calendar !== null && needsStandings(calendar);
  const playoffTeams = calendar?.playoff_teams ?? null;
  useEffect(() => {
    if (!wantStandings || !lensReady) return;
    let cancelled = false;
    readStandings(leagueId, lens, playoffTeams)
      .then((facts) => {
        if (!cancelled) setStandings(facts);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [leagueId, lens, lensReady, wantStandings, playoffTeams]);

  // One splash at a time: the most recent moment due (lib/seasonMomentsView.ts detectSeasonSplash).
  const halfwayPrompt = state.phase === 'ready' && state.prompt.moment === 'midseason' ? state.prompt : null;
  const splashKind = useMemo(
    () => (calendar && !splashDone ? detectSeasonSplash({ calendar, halfwayDue: halfwayPrompt !== null, inPlayoffField: standings ? (playoffField(standings)?.inField ?? null) : null }) : null),
    [calendar, splashDone, halfwayPrompt, standings],
  );

  // One first-run prompt above the fold: yields to Start here (lib/firstRunFlow.ts).
  const wantsSlot = state.phase === 'ready' || state.phase === 'saving' || state.phase === 'changed' || splashKind !== null;
  const mayShow = useFirstRunPrompt('direction_checkin', wantsSlot);
  if (!mayShow) return null;

  if (splashKind && calendar) {
    return (
      <SeasonMomentSplash
        leagueId={leagueId}
        leagueName={leagueName}
        kind={splashKind}
        calendar={calendar}
        prompt={halfwayPrompt}
        standings={standings}
        onNavigate={onNavigate ?? (() => {})}
        onFinished={() => {
          setSplashDone(true);
          dispatch({ type: 'answered', action: 'dismissed' });
        }}
      />
    );
  }

  if (state.phase === 'changed') {
    return (
      <AccentCard accent={colors.accent} compact>
        <AppText style={styles.body} accessibilityRole="text">
          {directionChangedMessage(state.label)}
        </AppText>
      </AccentCard>
    );
  }
  if (state.phase !== 'ready' && state.phase !== 'saving') return null;
  const { prompt } = state;
  // The midseason moment is the splash above; the deadline check-in yields to the Today deadline card when that is showing.
  if (prompt.moment === 'midseason' && calendar) return null;
  if (prompt.moment === 'trade_deadline' && calendar && deadlineCardDue(calendar)) return null;
  const saving = state.phase === 'saving';
  const error = state.phase === 'ready' ? state.error : '';

  async function record(action: DirectionCheckinAction) {
    try {
      await api.answerDirectionCheckin(leagueId, prompt.momentKey, action);
    } catch {
      // Only used to avoid asking again; the answer itself already took effect.
    }
  }

  async function answer(action: 'kept' | 'dismissed') {
    dispatch({ type: 'save' });
    await record(action);
    dispatch({ type: 'answered', action });
  }

  async function change(option: DirectionCheckinOption) {
    dispatch({ type: 'save' });
    setStance(option.value as TeamStance);
    await record('changed');
    dispatch({ type: 'answered', action: 'changed', label: option.label });
    onChanged?.();
  }

  return (
    <AccentCard accent={colors.accent}>
      <View style={styles.header}>
        <View style={styles.grow}>
          <AppText style={styles.title}>{prompt.headline}</AppText>
          <AppText style={styles.body}>{prompt.body}</AppText>
        </View>
        <PressableScale
          onPress={() => void answer('dismissed')}
          disabled={saving}
          accessibilityRole="button"
          accessibilityLabel="Dismiss direction check-in"
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        >
          <Icon name="close" size="sm" color={colors.textTertiary} />
        </PressableScale>
      </View>
      <View style={styles.actions}>
        <Button size="sm" label={prompt.keepLabel} loading={saving} disabled={saving} onPress={() => void answer('kept')} />
        {prompt.options.map((option) => (
          <Button key={option.value} size="sm" variant="secondary" label={directionSwitchLabel(option)} disabled={saving} onPress={() => void change(option)} />
        ))}
        <Button size="sm" variant="ghost" label={prompt.dismissLabel} disabled={saving} onPress={() => void answer('dismissed')} />
      </View>
      {error ? <AppText style={styles.error}>{error}</AppText> : null}
    </AccentCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    header: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
    grow: { flex: 1, minWidth: 0, gap: spacing.xs },
    title: { fontSize: FS.bodyLg, fontWeight: '800', color: colors.textPrimary },
    body: { fontSize: FS.bodySm, lineHeight: 20, color: colors.textSecondary },
    close: { fontSize: FS.bodyLg, color: colors.textTertiary },
    actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    error: { fontSize: FS.label, color: colors.danger },
  });
}
