import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import AppText from '../AppText';
import Button from '../Button';
import EmptyState from '../EmptyState';
import Input from '../Input';
import LeagueCrest from '../LeagueCrest';
import { Surface } from '../kit';
import { useAuth } from '../../context/AuthContext';
import { useThemeMode } from '../../context/ThemeModeContext';
import { api } from '../../lib/api';
import { readFavoriteTeam } from '../../lib/favoriteTeam';
import {
  JOIN_AGE_NOTE,
  JOIN_SIGN_IN,
  JOIN_TEAM_LABEL,
  NO_MONEY_NOTE,
  PREVIEW_BODY,
  AGE_RECHECK_MESSAGE, friendReasonMessage, friendReasonTitle,
  friendsUnavailable,
  previewLine,
  previewTitle,
  type FriendPreview,
} from '../../lib/friendLeagues';
import { takePendingJoin, setPendingJoin } from '../../lib/pendingJoin';
import { SimInviteSignedOut, InviteSkeleton } from '../SimInvite';
import { INVITE_COPY, inviteTeamName } from '../../lib/simInvite';
import { BirthdayCheck, FriendScroll, NoteRow, PracticeNote, failureText, useFriendStyles } from './FriendParts';
import Icon from '../Icon';
import { useRequireUsername } from '../../context/UsernameGateContext';

/** Reasons that mean "this is not a friends league code": the screen then shows `fallback` (the ordinary Fantasy Sim lobby), exactly as before. */
function notAFriendLeague(p: FriendPreview): boolean {
  return friendsUnavailable(p) || p.reason === 'league_not_found' || p.reason === 'network';
}

/**
 * The invite link a friend opens (fantasygmlab://join/CODE), signed in or not. It asks the logged-out preview route first: a friends
 * league shows the approved invite view; anything else calls `onNotFriend` (the ordinary lobby screen), so lobby codes keep working.
 * Web twin: web-next/src/components/friends/FriendInvite.tsx.
 */
export function FriendInvite({ code, onJoined, onNotFriend, onSignIn }: { code: string; onJoined: (code: string) => void; onNotFriend: () => void; onSignIn?: () => void }) {
  const styles = useFriendStyles();
  const requireUsername = useRequireUsername();
  const { colors } = useThemeMode();
  const { session, signInAsGuest } = useAuth();
  const [preview, setPreview] = useState<FriendPreview | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [teamName, setTeamName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needAge, setNeedAge] = useState(false);
  const [lobbyNeedsSignIn, setLobbyNeedsSignIn] = useState(false);
  const resumed = useRef(false);

  useEffect(() => {
    let cancelled = false;
    void api.previewFriendLeague(code).then((p) => {
      if (cancelled) return;
      if (!notAFriendLeague(p)) setPreview(p);
      else if (session) {
        // Back from making an account for this link: join once if they asked to (a plain open joins nobody), then the lobby page takes over.
        const pending = takePendingJoin();
        if (pending && pending.code === code && pending.lobby) void joinLobbyOnce();
        else onNotFriend();
      } else setLobbyNeedsSignIn(true); // an ordinary Sim league: signed out, the invite screen shows it and asks for an account
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one preview per code (and per "Try again")
  }, [code, attempt]);

  // The ask made on the Fantasy Sim invite screen, finished after the account: the username step first when usernames are on, one join
  // request, then the lobby. A refused or cancelled join ends on a plain screen with the lobby one tap away (the invite is not lost).
  const [lobbyJoinFailed, setLobbyJoinFailed] = useState(false);
  const joinLobbyOnce = async () => {
    try {
      const gated = await requireUsername(async () => {
        const me = await api.getMyUsername().catch(() => null);
        return api.joinSimLobby(code, inviteTeamName(me?.username));
      }, 'Save and join');
      if (gated.ran && gated.value && (gated.value.ok || gated.value.reason === 'already_joined')) {
        onNotFriend();
        return;
      }
    } catch {
      // falls through to the plain screen below
    }
    setLobbyJoinFailed(true);
  };

  // The join request itself (the person has an account by now, and a username when one was asked for).
  const sendJoin = async (name: string, passed: boolean): Promise<boolean> => {
    const fav = await readFavoriteTeam();
    const res = await api.joinFriendLeague(code, { ...(name.trim() ? { team_name: name.trim() } : {}), ...(fav ? { fav_team: fav } : {}) });
    if (res.ok || res.reason === 'already_joined') {
      onJoined(code);
      return true;
    }
    if (res.reason === 'age_check_required') {
      if (passed) setError(AGE_RECHECK_MESSAGE);
      else setNeedAge(true);
    }
    else setError(friendReasonMessage(res.reason, res.field));
    return false;
  };

  // Order: the account (a guest one for a signed-out friend), then the username step (once, when usernames are on and none is saved),
  // then the join. The join resumed after the guest sign-in goes through the same steps, so it asks for the username too.
  const join = async (name = teamName, passed = false) => {
    setBusy(true);
    setError(null);
    try {
      if (!session) {
        // Signing in swaps the whole navigator; the pending join resumes on the other side (memory only, no birthday).
        setPendingJoin({ code, teamName: name.trim() });
        const guest = await signInAsGuest();
        if (guest.error) {
          takePendingJoin();
          setError(guest.error);
          setBusy(false);
        }
        return;
      }
      const gated = await requireUsername(() => sendJoin(name, passed), 'Save and join');
      if (gated.ran && gated.value) return;
    } catch (e) {
      setError(failureText(e));
    }
    setBusy(false);
  };

  // After a guest sign-in the preview screen is mounted again with the pending join: finish it once.
  useEffect(() => {
    if (!session || !preview || resumed.current) return;
    const pending = takePendingJoin();
    if (pending && pending.code === code && !pending.reopen) {
      resumed.current = true;
      setTeamName(pending.teamName);
      void join(pending.teamName);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once when session and preview are both ready
  }, [session, preview]);

  if (lobbyJoinFailed) {
    return (
      <FriendScroll>
        <EmptyState icon="people-outline" title={INVITE_COPY.joinFailed} subtitle="Open the league to see why and take your seat from there." actionLabel="Open the league" onPressAction={onNotFriend} />
      </FriendScroll>
    );
  }
  if (lobbyNeedsSignIn) {
    return (
      <FriendScroll>
        <SimInviteSignedOut
          code={code}
          onAccount={(asked) => {
            setPendingJoin({ code, teamName: '', ...(asked ? { lobby: true } : {}) });
            onSignIn?.();
          }}
        />
      </FriendScroll>
    );
  }
  if (!preview) return <FriendScroll><InviteSkeleton /></FriendScroll>;
  if (!preview.ok) {
    // A dropped connection can be retried right here; the other reasons (no such league, full, closed) cannot change by asking again.
    const retryable = preview.reason === 'network';
    return (
      <FriendScroll>
        <EmptyState
          icon="people-outline"
          title={friendReasonTitle(preview.reason)}
          subtitle={friendReasonMessage(preview.reason)}
          actionLabel={retryable ? 'Try again' : undefined}
          onPressAction={
            retryable
              ? () => {
                  setPreview(null);
                  setAttempt((n) => n + 1);
                }
              : undefined
          }
        />
      </FriendScroll>
    );
  }

  const host = (preview.host_first_name || 'A').slice(0, 1).toUpperCase();
  const leagueName = preview.league_name ?? 'the league';
  return (
    <FriendScroll>
      <View style={styles.center}>
        <LeagueCrest leagueId={code} name={preview.host_first_name || 'A'} size={56} />
        <AppText style={[styles.pageTitle, { textAlign: 'center' }]} accessibilityRole="header" testID="invite-title">{previewTitle(preview)}</AppText>
        <AppText style={[styles.body, { textAlign: 'center' }]}>{PREVIEW_BODY}</AppText>
      </View>
      <Surface open>
        <View style={styles.stack}>
          <View style={[styles.wrap, { alignItems: 'center' }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <LeagueCrest leagueId={`${code}-host`} name={host} size={36} />
            {Array.from({ length: Math.min(3, Math.max(0, (preview.seats_filled ?? 1) - 1)) }, (_, i) => (
              <View key={i} style={[styles.plus, { backgroundColor: 'rgba(255,255,255,0.14)' }]} />
            ))}
            <View style={styles.plus}><Icon name="plus" size="md" color={colors.textSecondary} /></View>
          </View>
          <AppText style={styles.body}>{previewLine(preview)}</AppText>
        </View>
      </Surface>
      {needAge ? (
        <BirthdayCheck
          onPassed={() => {
            setNeedAge(false);
            void join(teamName, true);
          }}
          onBlocked={() => {
            setError(friendReasonMessage('age_blocked'));
            setNeedAge(false);
          }}
        />
      ) : (
        <Surface open>
          <View style={styles.tight}>
            <AppText style={styles.label}>{JOIN_TEAM_LABEL}</AppText>
            <Input value={teamName} maxLength={30} placeholder="Waffle Kings" accessibilityLabel={JOIN_TEAM_LABEL} autoCorrect={false} onChangeText={setTeamName} />
            <AppText style={styles.body}>{JOIN_AGE_NOTE}</AppText>
          </View>
        </Surface>
      )}
      <PracticeNote />
      <NoteRow glyph="shield">{NO_MONEY_NOTE}</NoteRow>
      {error ? <AppText style={styles.body} accessibilityLiveRegion="polite">{error}</AppText> : null}
      <Button label={`Join ${leagueName}`} loading={busy} disabled={needAge} onPress={() => void join()} />
      {session || !onSignIn ? null : <Button
          label={JOIN_SIGN_IN}
          variant="ghost"
          onPress={() => {
            // Signing in swaps the whole navigator: remember the invite so it opens again on the other side.
            setPendingJoin({ code, teamName: '', reopen: true });
            onSignIn();
          }}
        />}
    </FriendScroll>
  );
}
