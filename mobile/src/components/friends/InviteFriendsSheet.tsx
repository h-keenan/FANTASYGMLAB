import React, { useEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from '../AppText';
import Button from '../Button';
import EmptyState from '../EmptyState';
import ErrorState from '../ErrorState';
import { Icon } from '../Icon';
import { Sheet } from '../Sheet';
import { SkeletonList } from '../Skeleton';
import Tag from '../Tag';
import { ListRow, Surface } from '../kit';
import { FriendCrest } from './FriendCrest';
import { useThemeMode } from '../../context/ThemeModeContext';
import { useRequireUsername } from '../../context/UsernameGateContext';
import { api } from '../../lib/api';
import { createSingleFlight } from '../../lib/latestRequest';
import { simErrorText } from '../../lib/simErrorText';
import { createCommandIds } from '../../lib/simLeagues';
import {
  FRIENDS_ACTION_FAILED,
  FRIENDS_SAVE_AND_ADD,
  INVITE_INVITED,
  INVITE_IN,
  INVITE_LOAD_ERROR,
  INVITE_NONE_BODY,
  INVITE_SHARE_LINK,
  INVITE_TITLE,
  friendHandle,
  friendReasonText,
  friendsErrorOff,
  friendsOff,
  friendSubLine,
  inviteApplyResults,
  inviteProblemLine,
  inviteSeatsLine,
  inviteSendLabel,
  inviteSorted,
  inviteToggle,
  type InviteSheetData,
  type InviteSheetFriend,
} from '../../lib/simFriends';
import { FS, radii, spacing, type ThemeColors } from '../../theme';

function Pick({ on }: { on: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={[styles.pick, on && styles.pickOn]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {on ? <Icon name="check" size="sm" color={colors.onAccent} /> : null}
    </View>
  );
}

/**
 * "Invite friends" in a friends league lobby: your friends with a state each (can invite, invited, in), several picked at once, one send.
 * "Share a link instead" is the old way, kept. Web twin: web-next/src/components/friends/InviteFriendsSheet.tsx.
 */
export function InviteFriendsSheet({ code, open, onClose, onShareLink, onFindFriends }: { code: string; open: boolean; onClose: () => void; onShareLink: () => void; onFindFriends: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const requireUsername = useRequireUsername();
  const [data, setData] = useState<InviteSheetData | null>(null);
  const [failed, setFailed] = useState('');
  const [gone, setGone] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [flight] = useState(() => createSingleFlight());
  const [ids] = useState(() => createCommandIds());

  useEffect(() => {
    if (!open) return;
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- every opening reads the sheet again
    setFailed('');
    setNote('');
    Promise.resolve()
      .then(() => api.getFriendInviteSheet(code))
      .then((res) => {
        if (!live) return;
        if (res.ok && res.lobby && res.friends) setData({ lobby: res.lobby, friends: res.friends, suggestions: res.suggestions });
        else if (friendsOff(res)) setGone('off');
        else if (res.reason === 'lobby_not_found' || res.reason === 'league_started') setGone(friendReasonText(res.reason, res.message));
        else setFailed(res.message || INVITE_LOAD_ERROR);
      })
      .catch((e: unknown) => {
        if (!live) return;
        if (friendsErrorOff(e)) setGone('off');
        else setFailed(simErrorText(e, INVITE_LOAD_ERROR));
      });
    return () => {
      live = false;
    };
  }, [open, code, attempt]);

  const friends = data ? inviteSorted(data.friends) : [];
  const toggle = (f: InviteSheetFriend) => setPicked((p) => inviteToggle(p, f));

  const send = () => {
    if (!data || picked.length === 0) return;
    const names = picked.slice();
    const intent = `invite:${code}:${names.slice().sort().join(',')}`;
    void flight.run(async () => {
      setBusy(true);
      setNote('');
      try {
        await requireUsername(async () => {
          const res = await api.sendFriendInvites(code, names, ids.idFor(intent));
          if (res.ok && res.results) {
            ids.settle(intent);
            setData((d) => (d ? { ...d, friends: inviteApplyResults(d.friends, res.results!), lobby: res.lobby ?? d.lobby } : d));
            setPicked([]);
            const sent = res.invited ?? res.results.filter((r) => r.result === 'invited').length;
            const problem = inviteProblemLine(res.results);
            setNote(problem || (sent === 1 ? '1 invite sent' : `${sent} invites sent`));
          } else setNote(friendReasonText(res.reason, res.message));
        }, FRIENDS_SAVE_AND_ADD);
      } catch (e) {
        setNote(simErrorText(e, FRIENDS_ACTION_FAILED));
      } finally {
        setBusy(false);
      }
    });
  };

  const shareInstead = () => {
    onClose();
    onShareLink();
  };

  let body: ReactNode;
  if (gone) body = <EmptyState icon="people-outline" title={INVITE_TITLE} subtitle={gone === 'off' ? 'Inviting friends is not available yet.' : gone} />;
  else if (failed) body = <ErrorState message={failed} onRetry={() => { setData(null); setAttempt((n) => n + 1); }} />;
  else if (!data) body = <SkeletonList label="Loading your friends" count={4} />;
  else if (friends.length === 0) {
    body = <EmptyState icon="people-outline" title="No friends to invite" subtitle={INVITE_NONE_BODY} actionLabel="Find friends" onPressAction={() => { onClose(); onFindFriends(); }} />;
  } else {
    body = (
      <Surface padding="none" testID="invite-list">
        {friends.map((f) => {
          const on = picked.includes(f.username);
          const can = f.state === 'can_invite';
          return (
            <ListRow
              key={f.username}
              avatar={<FriendCrest person={f} />}
              title={friendHandle(f.username)}
              subtitle={f.state === 'in' ? 'Already in this league' : friendSubLine(f)}
              trailing={can ? <Pick on={on} /> : <Tag label={f.state === 'in' ? INVITE_IN : INVITE_INVITED} tone="neutral" />}
              chevron={false}
              onPress={can ? () => toggle(f) : undefined}
              accessibilityLabel={can ? `${friendHandle(f.username)}, ${on ? 'picked' : 'not picked'}` : `${friendHandle(f.username)}, ${f.state === 'in' ? 'already in' : 'already invited'}`}
            />
          );
        })}
      </Surface>
    );
  }

  const canSend = Boolean(data) && friends.length > 0;
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={INVITE_TITLE}
      description={data ? inviteSeatsLine(data.lobby.seats_open) : undefined}
      size="sm"
      testID="invite-sheet"
      footer={
        <View style={styles.footer}>
          {canSend && note ? <AppText style={styles.note} testID="invite-note" accessibilityLiveRegion="polite">{note}</AppText> : null}
          {canSend ? <Button label={inviteSendLabel(picked.length)} loading={busy} disabled={picked.length === 0} onPress={send} /> : null}
          <Button label={INVITE_SHARE_LINK} variant="ghost" onPress={shareInstead} />
        </View>
      }
    >
      {body}
    </Sheet>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    footer: { gap: spacing.sm },
    note: { fontSize: FS.bodySm, color: colors.textSecondary, textAlign: 'center' },
    pick: { width: 28, height: 28, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.border },
    pickOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  });
}
