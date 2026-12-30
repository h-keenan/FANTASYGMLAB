import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { View } from 'react-native';

import AppText from '../AppText';
import Button from '../Button';
import ConfirmInPlace from '../ConfirmInPlace';
import ErrorState from '../ErrorState';
import PressableScale from '../PressableScale';
import { Collapse } from '../Presence';
import PhotoCard from '../desk/PhotoCard';
import { SkeletonCard } from '../Skeleton';
import { ListRow, Surface } from '../kit';
import { useThemeMode } from '../../context/ThemeModeContext';
import { api } from '../../lib/api';
import { readFavoriteTeam } from '../../lib/favoriteTeam';
import { LESSONS, exampleForTeam, lessonsDoneLine } from '../../lib/beginnerLessons';
import {
  CLOSE_COPY,
  COUNTDOWN_BODY,
  HOME_FRIENDS_LABEL,
  HOME_INVITE_MORE,
  HOME_LEARN_LABEL,
  HOME_PRACTICE,
  LEAVE_COPY,
  MANAGE_TITLE,
  REPORT_COPY,
  draftCountdown,
  friendReasonMessage,
  friendsUnavailable,
  whoJoinedLine,
  type FriendLeague,
} from '../../lib/friendLeagues';
import { MemberRows, ReportPanel, type ReportTarget } from './FriendMembers';
import { FriendLeagueGone, FriendScroll, MemberAvatar, PracticeNote, failureText, goneReason, useFriendStyles, type FriendGoneReason } from './FriendParts';
import Icon from '../Icon';
import RefreshFailedStrip from '../RefreshFailedStrip';

/** Step 6: the league home. Countdown, friends, the practice draft, the five lessons, the practice note. Web twin: FriendLeagueHome.tsx. */
export function FriendLeagueHome({ code, onInvite, onLesson, onPractice, onLeft, onJoin }: { code: string; onInvite: () => void; onLesson: (key: string) => void; onPractice: (gameId: string) => void; onLeft: () => void; onJoin: () => void }) {
  const styles = useFriendStyles();
  const { colors } = useThemeMode();
  const [league, setLeague] = useState<FriendLeague | null>(null);
  const [done, setDone] = useState<string[]>([]);
  const [learnFailed, setLearnFailed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [gone, setGone] = useState<FriendGoneReason | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [options, setOptions] = useState(false);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [practicePlayer, setPracticePlayer] = useState(() => exampleForTeam('DET'));
  useEffect(() => {
    void readFavoriteTeam().then((t) => setPracticePlayer(exampleForTeam(t) ?? exampleForTeam('DET'))).catch(() => undefined);
  }, []);
  const countdown = useMemo(() => draftCountdown(new Date()), []);

  // One read of the league and the lesson progress. It runs on mount, on every return to this page (friends join, a lesson gets
  // finished, practice state moves while it is behind another screen), on a pull, and on Retry. A refresh keeps what is on screen:
  // a failed one adds a quiet strip with Try again instead of replacing the page.
  const focused = useIsFocused();
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const load = useCallback(async () => {
    const leagueRead = api
      .getFriendLeague(code)
      .then((res) => {
        if (!alive.current) return;
        if (res.league) {
          setLeague(res.league);
          setLoadError(null);
        } else if (friendsUnavailable(res) || res.reason === 'league_not_found' || res.reason === 'not_member') setGone(goneReason(res.reason));
        else setLoadError(friendReasonMessage(res.reason));
      })
      .catch((e) => alive.current && setLoadError(failureText(e)));
    const learnRead = api
      .getLearnProgress()
      .then((res) => {
        if (!alive.current) return;
        // A failed read is not "no lessons done": keep what we had and say so, with Retry.
        if (res.ok) setDone(res.done ?? []);
        setLearnFailed(!res.ok);
      })
      .catch(() => alive.current && setLearnFailed(true));
    await Promise.all([leagueRead, learnRead]);
  }, [code]);
  useEffect(() => {
    if (focused) void load();
  }, [focused, load, attempt]);

  if (gone) return <FriendLeagueGone reason={gone} onBack={onLeft} onOpenInvite={onJoin} />;
  if ((loadError || error) && !league) return <FriendScroll><ErrorState compact message={loadError ?? error ?? ''} onRetry={() => { setError(null); setLoadError(null); setAttempt((n) => n + 1); }} /></FriendScroll>;
  if (!league) return <FriendScroll><SkeletonCard /></FriendScroll>;

  const practice = async () => {
    const existing = league.practice.game_id;
    if (existing) return onPractice(existing);
    setBusy(true);
    setError(null);
    try {
      const res = await api.practiceFriendLeague(league.code);
      const id = res.league?.practice.game_id;
      if (res.ok && res.league && id) {
        setLeague(res.league);
        setBusy(false);
        return onPractice(id);
      }
      setError(friendReasonMessage(res.reason));
    } catch (e) {
      setError(failureText(e));
    }
    setBusy(false);
  };

  const leave = async (call: () => Promise<{ ok: boolean; reason: string }>, fallback: string): Promise<boolean> => {
    try {
      const res = await call();
      if (res.ok) {
        onLeft();
        return true;
      }
      setError(friendReasonMessage(res.reason) || fallback);
    } catch (e) {
      setError(failureText(e));
    }
    return false;
  };

  const first = league.members.slice(0, 4);
  return (
    <FriendScroll onRefresh={load}>
      {loadError ? <RefreshFailedStrip onRetry={() => { setLoadError(null); setAttempt((n) => n + 1); }} testID="friend-home-refresh-failed" /> : null}
      <View style={styles.rowBetween}>
        <AppText style={[styles.pageTitle, styles.flex]} accessibilityRole="header">{league.name}</AppText>
        <PressableScale onPress={() => setOptions((v) => !v)} accessibilityRole="button" accessibilityLabel={MANAGE_TITLE} accessibilityState={{ expanded: options }} style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }} testID="league-menu">
          <Icon name="more" size="md" color={colors.textPrimary} />
        </PressableScale>
      </View>
      {options ? (
        <Surface open>
          <View style={styles.stack} accessibilityLabel={MANAGE_TITLE}>
            <Button label={`${REPORT_COPY.label} league name`} variant="secondary" onPress={() => { setReport({ kind: 'league_name', label: league.name }); setOptions(false); }} />
            {league.is_commissioner ? (
              <ConfirmInPlace label={CLOSE_COPY.label} mode="ask" prompt={CLOSE_COPY.prompt} confirmLabel={CLOSE_COPY.confirm} errorText={CLOSE_COPY.error} onConfirm={() => leave(() => api.closeFriendLeague(league.code), CLOSE_COPY.error)} />
            ) : (
              <ConfirmInPlace label={LEAVE_COPY.label} mode="ask" prompt={LEAVE_COPY.prompt} confirmLabel={LEAVE_COPY.confirm} errorText={LEAVE_COPY.error} onConfirm={() => leave(() => api.leaveFriendLeague(league.code), LEAVE_COPY.error)} />
            )}
          </View>
        </Surface>
      ) : null}
      {report ? <ReportPanel code={league.code} target={report} onClose={() => setReport(null)} /> : null}

      <Surface open>
        <View style={styles.rowBetween}>
          <View style={[styles.tight, styles.flex]}>
            <AppText style={styles.cardTitle}>{countdown.title}</AppText>
            <AppText style={styles.body}>{COUNTDOWN_BODY}</AppText>
          </View>
          <View style={[styles.ring, { borderColor: colors.accent, opacity: 0.4 + 0.6 * countdown.progress }]} accessible accessibilityRole="image" accessibilityLabel={countdown.a11y}>
            <AppText style={styles.ringValue}>{countdown.value}</AppText>
            <AppText style={styles.ringUnit}>{countdown.unit}</AppText>
          </View>
        </View>
      </Surface>

      <View style={styles.rowBetween}>
        <AppText style={styles.cardTitle} accessibilityRole="header">{HOME_FRIENDS_LABEL}</AppText>
        <PressableScale onPress={onInvite} accessibilityRole="link" accessibilityLabel={HOME_INVITE_MORE} style={{ minHeight: 44, justifyContent: 'center' }}>
          <AppText style={styles.link}>{HOME_INVITE_MORE}</AppText>
        </PressableScale>
      </View>
      <Surface open onPress={() => setExpanded((v) => !v)} accessibilityLabel={`${whoJoinedLine(league)} ${expanded ? 'Hide' : 'Show'} everyone`}>
        <View style={styles.stack}>
          <View style={[styles.wrap, { alignItems: 'center' }]}>
            {first.map((m) => <MemberAvatar key={m.seat} member={m} size={36} />)}
            {league.seats_open > 0 ? <View style={styles.plus}><Icon name="plus" size="md" color={colors.textSecondary} /></View> : null}
          </View>
          <AppText style={styles.body}>{whoJoinedLine(league)}</AppText>
        </View>
      </Surface>
      <Collapse open={expanded}>
        <MemberRows league={league} onLeague={setLeague} onReport={setReport} onError={setError} />
      </Collapse>

      <AppText style={styles.cardTitle} accessibilityRole="header">{HOME_PRACTICE.section}</AppText>
      <PhotoCard
        tall
        player={practicePlayer}
        title={HOME_PRACTICE.title}
        sub={HOME_PRACTICE.kicker}
        detail={HOME_PRACTICE.body}
        gauges={
          <View style={[styles.pill, { backgroundColor: colors.accent }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <AppText style={[styles.pillText, { color: colors.onAccent }]}>{league.practice.game_id ? HOME_PRACTICE.again : HOME_PRACTICE.cta}</AppText>
          </View>
        }
        onOpen={() => void practice()}
        accessibilityLabel={league.practice.game_id ? HOME_PRACTICE.again : HOME_PRACTICE.cta}
        testID="friends-practice-card"
      />
      {error ? <AppText style={styles.body} accessibilityLiveRegion="polite">{error}</AppText> : null}

      <View style={styles.rowBetween}>
        <AppText style={styles.cardTitle} accessibilityRole="header">{HOME_LEARN_LABEL}</AppText>
        {learnFailed ? null : <AppText style={styles.label}>{lessonsDoneLine(done)}</AppText>}
      </View>
      {learnFailed ? <RefreshFailedStrip text="Couldn't load your lesson progress." onRetry={() => { setLearnFailed(false); setAttempt((n) => n + 1); }} testID="learn-progress-failed" /> : null}
      <Surface open padding="none">
        {LESSONS.map((l) => (
          <ListRow
            key={l.key}
            title={l.title}
            subtitle={`${l.minutes} min`}
            avatar={
              <View style={[styles.check, { borderColor: done.includes(l.key) ? colors.accent : colors.textSecondary, backgroundColor: done.includes(l.key) ? colors.accent : 'transparent' }]}>
                {done.includes(l.key) ? <Icon name="check" size="sm" color={colors.onAccent} /> : null}
              </View>
            }
            chevron
            onPress={() => onLesson(l.key)}
            accessibilityLabel={`${l.title}, ${l.minutes} minutes${done.includes(l.key) ? ', done' : ''}`}
          />
        ))}
      </Surface>
      <PracticeNote />
    </FriendScroll>
  );
}
