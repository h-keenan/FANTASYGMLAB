import React, { useEffect, useState } from 'react';
import { AppState, Share, View } from 'react-native';

import AppText from '../AppText';
import Button from '../Button';
import ErrorState from '../ErrorState';
import { SkeletonCard } from '../Skeleton';
import { Surface } from '../kit';
import { FriendGlyph } from './FriendGlyph';
import { useThemeMode } from '../../context/ThemeModeContext';
import { api } from '../../lib/api';
import {
  INVITE_BODY,
  INVITE_HOME_LABEL,
  INVITE_SHARE_LABEL,
  INVITE_TITLE,
  INVITE_WHO_LABEL,
  friendJoinLinkDisplay,
  friendReasonMessage,
  friendShareMessage,
  friendsUnavailable,
  seatsLine,
  type FriendLeague,
} from '../../lib/friendLeagues';
import { MemberRows, ReportPanel, type ReportTarget } from './FriendMembers';
import { FriendLeagueGone, FriendScroll, PracticeNote, failureText, goneReason, useFriendStyles, type FriendGoneReason } from './FriendParts';

const REFRESH_MS = 15_000;

/** Step 5: the link, who has joined, and the practice note. The app opens its share sheet (web copies the link). Web twin: FriendLeagueInvite.tsx. */
export function FriendLeagueInvite({ code, onHome, onBack, onJoin }: { code: string; onHome: () => void; onBack: () => void; onJoin: () => void }) {
  const styles = useFriendStyles();
  const { colors } = useThemeMode();
  const [league, setLeague] = useState<FriendLeague | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState<FriendGoneReason | null>(null);
  const [report, setReport] = useState<ReportTarget | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      api
        .getFriendLeague(code)
        .then((res) => {
          if (cancelled) return;
          if (res.league) {
            setLeague(res.league);
            setError(null);
          } else if (friendsUnavailable(res) || res.reason === 'league_not_found' || res.reason === 'not_member') setGone(goneReason(res.reason));
          else setError(friendReasonMessage(res.reason));
        })
        .catch((e) => !cancelled && setError(failureText(e)));
    void load();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void load();
    }, REFRESH_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [code, attempt]);

  if (gone) return <FriendLeagueGone reason={gone} onBack={onBack} onOpenInvite={onJoin} />;
  if (error && !league) return <FriendScroll><ErrorState compact message={error} onRetry={() => { setError(null); setAttempt((n) => n + 1); }} /></FriendScroll>;
  if (!league) return <FriendScroll><SkeletonCard /></FriendScroll>;

  const share = async () => {
    try {
      await Share.share({ message: friendShareMessage(league) });
    } catch {
      // Dismissed or unavailable: the code and link are on screen.
    }
  };

  return (
    <FriendScroll>
      <View style={styles.tight}>
        <AppText style={styles.pageTitle} accessibilityRole="header">{INVITE_TITLE}</AppText>
        <AppText style={styles.body}>{INVITE_BODY}</AppText>
      </View>
      <Surface open>
        <View style={[styles.rowBetween, { justifyContent: 'flex-start' }]}>
          <FriendGlyph name="link" size={24} color={colors.accent} />
          <View style={[styles.tight, styles.flex]}>
            <AppText style={styles.cardTitle} selectable testID="invite-link">{friendJoinLinkDisplay(league.code)}</AppText>
            <AppText style={styles.body} selectable>{`Or tell them the code ${league.code}`}</AppText>
          </View>
        </View>
      </Surface>
      <View style={styles.rowBetween}>
        <AppText style={styles.cardTitle} accessibilityRole="header">{INVITE_WHO_LABEL}</AppText>
        <AppText style={styles.label}>{seatsLine(league)}</AppText>
      </View>
      <MemberRows league={league} onLeague={setLeague} onReport={setReport} onError={setError} />
      {report ? <ReportPanel code={league.code} target={report} onClose={() => setReport(null)} /> : null}
      <PracticeNote />
      {error ? <AppText style={styles.body} accessibilityLiveRegion="polite">{error}</AppText> : null}
      <Button label={INVITE_SHARE_LABEL} onPress={() => void share()} />
      <Button label={INVITE_HOME_LABEL} variant="ghost" onPress={onHome} />
    </FriendScroll>
  );
}
