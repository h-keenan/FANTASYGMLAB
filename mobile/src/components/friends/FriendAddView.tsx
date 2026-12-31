import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from '../AppText';
import Button from '../Button';
import EmptyState from '../EmptyState';
import ErrorState from '../ErrorState';
import { SimBirthFields } from '../SimBirthFields';
import { SkeletonCard } from '../Skeleton';
import { Surface } from '../kit';
import { FriendCrest } from './FriendCrest';
import { FriendsFrame } from './FriendsFrame';
import { useAuth } from '../../context/AuthContext';
import { useThemeMode } from '../../context/ThemeModeContext';
import { useRequireUsername } from '../../context/UsernameGateContext';
import { api } from '../../lib/api';
import { createSingleFlight } from '../../lib/latestRequest';
import { setPendingFriendAdd } from '../../lib/pendingFriendAdd';
import { EMPTY_BIRTH, birthBody, type BirthPick } from '../../lib/simBirth';
import { simErrorText } from '../../lib/simErrorText';
import { createCommandIds } from '../../lib/simLeagues';
import {
  FRIEND_ADD_BAD_LINK,
  FRIEND_ADD_BUTTON,
  FRIEND_ADD_DONE,
  FRIEND_ADD_OPEN,
  FRIEND_ADD_SIGNED_OUT,
  FRIEND_ADD_SIGN_IN,
  FRIEND_ADD_TITLE,
  FRIENDS_ACTION_FAILED,
  FRIENDS_LOAD_ERROR,
  FRIENDS_SAVE_AND_ADD,
  FRIENDS_UNDER_13,
  friendHandle,
  friendLinkView,
  friendReasonText,
  friendsErrorOff,
  type FriendFound,
  type FriendLinkView,
} from '../../lib/simFriends';
import { FS, spacing, type ThemeColors } from '../../theme';

type Loaded = { view: FriendLinkView; person: FriendFound | null; message: string };

/**
 * fantasygmlab://friends/add/TOKEN: who the link belongs to and one button to add them. Signed out, it asks to sign in or make an account
 * and the add resumes after sign-in (the token waits in memory, like a league invite). Web twin: web-next/src/components/friends/FriendAddPage.tsx.
 */
export function FriendAddView({ token, onSignIn, onOpenFriends }: { token: string; onSignIn: () => void; onOpenFriends: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { session, loading } = useAuth();
  const requireUsername = useRequireUsername();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [added, setAdded] = useState(false);
  const [ageAsked, setAgeAsked] = useState(false);
  const [birth, setBirth] = useState<BirthPick>(EMPTY_BIRTH);
  const [flight] = useState(() => createSingleFlight());
  const [ids] = useState(() => createCommandIds());
  const signedIn = Boolean(session);

  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    Promise.resolve()
      .then(() => api.getFriendLink(token))
      .then((res) => {
        if (!live) return;
        setFailed('');
        setLoaded({ view: friendLinkView(res), person: res.person ?? null, message: res.message ?? '' });
      })
      .catch((e: unknown) => {
        if (!live) return;
        if (friendsErrorOff(e)) setLoaded({ view: 'off', person: null, message: '' });
        else setFailed(simErrorText(e, FRIENDS_LOAD_ERROR));
      });
    return () => {
      live = false;
    };
  }, [signedIn, token, attempt]);

  if (loading) return <FriendsFrame><SkeletonCard rows={4} /></FriendsFrame>;
  if (!signedIn) {
    return (
      <FriendsFrame>
        <EmptyState
          icon="people-outline"
          title={FRIEND_ADD_TITLE}
          subtitle={FRIEND_ADD_SIGNED_OUT}
          actionLabel={FRIEND_ADD_SIGN_IN}
          onPressAction={() => {
            setPendingFriendAdd(token);
            onSignIn();
          }}
        />
      </FriendsFrame>
    );
  }
  if (failed) return <FriendsFrame><ErrorState message={failed} onRetry={() => { setFailed(''); setLoaded(null); setAttempt((n) => n + 1); }} /></FriendsFrame>;
  if (!loaded) return <FriendsFrame><SkeletonCard rows={4} /></FriendsFrame>;

  const { view, person } = loaded;
  if (view === 'off') return <FriendsFrame><EmptyState icon="people-outline" title="Friends are not available yet" subtitle="Check back soon." /></FriendsFrame>;
  if (view === 'gone') return <FriendsFrame><EmptyState icon="people-outline" title={FRIEND_ADD_TITLE} subtitle={FRIEND_ADD_BAD_LINK} /></FriendsFrame>;
  if (view === 'under_13') return <FriendsFrame><EmptyState icon="people-outline" title={FRIEND_ADD_TITLE} subtitle={FRIENDS_UNDER_13} /></FriendsFrame>;
  if (view === 'failed' || (!person && view !== 'age')) return <FriendsFrame><ErrorState message={loaded.message || FRIENDS_LOAD_ERROR} onRetry={() => { setLoaded(null); setAttempt((n) => n + 1); }} /></FriendsFrame>;

  const needAge = view === 'age' || ageAsked;
  const sendAge = () => {
    const body = birthBody(birth);
    if (!body) return;
    void flight.run(async () => {
      setBusy(true);
      setError('');
      try {
        const res = await api.postFriendsAge(body).catch((e: unknown) => ({ ok: false, reason: 'x', message: simErrorText(e, FRIENDS_ACTION_FAILED) }));
        if (res.ok) {
          setBirth(EMPTY_BIRTH);
          setAgeAsked(false);
          setLoaded(null);
          setAttempt((n) => n + 1);
        } else if (res.reason === 'under_13') {
          setBirth(EMPTY_BIRTH);
          setLoaded({ view: 'under_13', person: null, message: '' });
        } else setError(friendReasonText(res.reason, res.message)); // what was typed stays, so it can be fixed or sent again
      } finally {
        setBusy(false);
      }
    });
  };

  const add = () => {
    void flight.run(async () => {
      setBusy(true);
      setError('');
      try {
        await requireUsername(async () => {
          const res = await api.addFriendByLink(token, ids.idFor('add'));
          if (res.ok || res.reason === 'already_friends') {
            ids.settle('add');
            setAdded(true);
          } else if (res.reason === 'age_needed') setAgeAsked(true);
          else setError(friendReasonText(res.reason, res.message));
        }, FRIENDS_SAVE_AND_ADD);
      } catch (e) {
        setError(simErrorText(e, FRIENDS_ACTION_FAILED));
      } finally {
        setBusy(false);
      }
    });
  };

  if (needAge) {
    return (
      <FriendsFrame>
        <Surface testID="friend-add-age">
          <View style={styles.stack}>
            <SimBirthFields value={birth} onChange={setBirth} />
            {error ? <AppText style={styles.muted} accessibilityRole="alert" testID="friend-add-age-error">{error}</AppText> : null}
            <Button label="Continue" loading={busy} disabled={!birthBody(birth)} onPress={sendAge} />
          </View>
        </Surface>
      </FriendsFrame>
    );
  }

  const done = added || view === 'already';
  return (
    <FriendsFrame>
      <Surface variant="primary" testID="friend-add-card">
        <View style={styles.card}>
          {person ? <FriendCrest person={person} size={72} /> : null}
          <AppText style={styles.who} accessibilityRole="header" testID="friend-add-who">{person ? friendHandle(person.username) : ''}</AppText>
          <AppText style={styles.muted}>{done ? FRIEND_ADD_DONE : view === 'self' ? 'This is your own link.' : view === 'requested' ? 'You already asked this person.' : 'Shared a friend link with you.'}</AppText>
          {error ? <AppText style={styles.muted} accessibilityRole="alert" testID="friend-add-error">{error}</AppText> : null}
          {done ? (
            <Button label={FRIEND_ADD_OPEN} onPress={onOpenFriends} style={styles.full} />
          ) : view === 'ready' ? (
            <Button label={FRIEND_ADD_BUTTON} loading={busy} onPress={add} style={styles.full} />
          ) : (
            <Button label={FRIEND_ADD_OPEN} variant="secondary" onPress={onOpenFriends} style={styles.full} />
          )}
        </View>
      </Surface>
    </FriendsFrame>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    stack: { gap: spacing.md },
    card: { alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
    full: { alignSelf: 'stretch' },
    who: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary, textAlign: 'center' },
    muted: { fontSize: FS.bodySm, color: colors.textSecondary, textAlign: 'center' },
  });
}
