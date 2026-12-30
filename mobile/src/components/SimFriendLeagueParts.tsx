import React from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import ConfirmInPlace from './ConfirmInPlace';
import { FriendChanges, FriendSettingsSummary, useFriendStyles } from './SimFriendSettings';
import Surface from './GlassCard';
import { api } from '../lib/api';
import {
  FRIEND_DRAFTING_BODY,
  FRIEND_DRAFTING_TITLE,
  FRIEND_DRAFT_RULE,
  FRIEND_LEAVE_ERROR,
  FRIEND_LEAVE_LABEL,
  FRIEND_LEAVE_PROMPT,
  friendHostLine,
  lobbyCodeForLeague,
  type FriendLeagueExtras,
} from '../lib/simFriendLeague';

/**
 * Friend league extras shared by the lobby and the league pages, app side: the drafting card, the league's host, settings and change
 * list, and leaving after the start. Web twin: web-next/src/components/SimFriendLeagueParts.tsx. Words: lib/simFriendLeague.ts.
 */
export function FriendDrafting({ detail }: { detail?: string }) {
  const styles = useFriendStyles();
  return (
    <Surface primary>
      <View style={styles.stack} testID="friend-drafting" accessibilityRole="summary" accessibilityLiveRegion="polite">
        <AppText style={styles.cardTitle} accessibilityRole="header">{FRIEND_DRAFTING_TITLE}</AppText>
        <AppText style={styles.body}>{FRIEND_DRAFTING_BODY}</AppText>
        <AppText style={styles.body}>{FRIEND_DRAFT_RULE}</AppText>
        {detail ? <AppText style={styles.text}>{detail}</AppText> : null}
      </View>
    </Surface>
  );
}

export function FriendLeagueInfo({ friend }: { friend: FriendLeagueExtras }) {
  const styles = useFriendStyles();
  const host = friendHostLine(friend);
  return (
    <>
      <FriendSettingsSummary view={friend.settings} action={host ? <AppText style={styles.caption} testID="friend-host">{host}</AppText> : undefined} />
      <FriendChanges changes={friend.changes} />
    </>
  );
}

/** Leaving goes through the lobby (the league answers `leave_from_lobby`): find this league's code in your own lobbies, then leave it. */
export async function leaveFriendLeague(leagueId: string): Promise<boolean> {
  const mine = await api.listMySimLobbies();
  const code = mine.ok ? lobbyCodeForLeague(mine.lobbies, leagueId) : null;
  if (!code) return false;
  return Boolean((await api.leaveSimLobby(code)).ok);
}

export function FriendLeaveControl({ leagueId, onLeft }: { leagueId: string; onLeft: () => void }) {
  return (
    <ConfirmInPlace
      label={FRIEND_LEAVE_LABEL}
      mode="ask"
      prompt={FRIEND_LEAVE_PROMPT}
      confirmLabel="Leave"
      keepLabel="Stay"
      errorText={FRIEND_LEAVE_ERROR}
      onConfirm={async () => {
        if (!(await leaveFriendLeague(leagueId))) return false;
        onLeft();
        return true;
      }}
    />
  );
}
