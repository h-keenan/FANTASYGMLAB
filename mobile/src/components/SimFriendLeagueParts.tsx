import React from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import ConfirmInPlace from './ConfirmInPlace';
import ListRow from './ListRow';
import { FriendChanges, FriendSettingsSummary, useFriendStyles } from './SimFriendSettings';
import Surface from './GlassCard';
import Tag from './Tag';
import { api } from '../lib/api';
import {
  FRIEND_DRAFTING_BODY,
  FRIEND_DRAFTING_BODY_LIVE,
  FRIEND_DRAFTING_ROOM,
  FRIEND_DRAFTING_TITLE,
  FRIEND_DRAFT_RULE,
  FRIEND_LEAVE_ERROR,
  FRIEND_LEAVE_LABEL,
  FRIEND_LEAVE_PROMPT,
  friendHostLine,
  lobbyCodeForLeague,
  type FriendLeagueExtras,
} from '../lib/simFriendLeague';
import { COMMISSIONER_ENTRY_NOTE, COMMISSIONER_TITLE, commissionerEntryShown, friendPauseBanner } from '../lib/simFriendCommissioner';
import { TRADES_TITLE, tradesEntryBadge, tradesEntryLine, tradesEntryShown, type TradeCounters } from '../lib/simFriendTrades';

/**
 * Friend league extras shared by the lobby and the league pages, app side: the drafting card, the league's host, settings and change
 * list, and leaving after the start. Web twin: web-next/src/components/SimFriendLeagueParts.tsx. Words: lib/simFriendLeague.ts.
 */
export function FriendDrafting({ detail, room }: { detail?: string; room?: { onOpen: () => void; when?: string } }) {
  const styles = useFriendStyles();
  return (
    <Surface primary>
      <View style={styles.stack} testID="friend-drafting" accessibilityRole="summary" accessibilityLiveRegion="polite">
        <AppText style={styles.cardTitle} accessibilityRole="header">{FRIEND_DRAFTING_TITLE}</AppText>
        <AppText style={styles.body}>{room ? FRIEND_DRAFTING_BODY_LIVE : FRIEND_DRAFTING_BODY}</AppText>
        {room ? null : <AppText style={styles.body}>{FRIEND_DRAFT_RULE}</AppText>}
        {room?.when ? <AppText style={styles.text} testID="friend-draft-when">{room.when}</AppText> : null}
        {room ? <Button label={FRIEND_DRAFTING_ROOM} onPress={room.onOpen} testID="friend-draft-room-link" /> : null}
        {detail ? <AppText style={styles.text}>{detail}</AppText> : null}
      </View>
    </Surface>
  );
}

/** Every member of a paused league is told, with when games start again in their own time. Draws nothing when the league is running. */
export function FriendPausedBanner({ league, friend }: { league: { paused?: boolean } | null | undefined; friend: FriendLeagueExtras | null | undefined }) {
  const styles = useFriendStyles();
  const text = friendPauseBanner(league, friend);
  if (!text) return null;
  return (
    <Surface>
      <AppText style={styles.body} testID="friend-paused" accessibilityLiveRegion="polite">{text}</AppText>
    </Surface>
  );
}

/** The way to the trade screen, with the offers that wait for you first. Draws nothing when trades are off. */
export function FriendTradesRow({ friend, trades, onTrades, small = false, complete = false }: { friend: FriendLeagueExtras; trades?: TradeCounters | null; onTrades: () => void; /** Half a row (Home's Trades and recap row): the line already counts the offers, so no badge. */ small?: boolean; complete?: boolean }) {
  if (!trades || !tradesEntryShown(trades)) return null;
  const badge = small ? '' : tradesEntryBadge(trades);
  return (
    <Surface padding="none">
      <ListRow title={TRADES_TITLE} subtitle={tradesEntryLine(trades, friend.is_host, complete)} trailing={badge ? <Tag label={badge} tone="accent" /> : undefined} onPress={onTrades} divider={false} testID="trades-entry" />
    </Surface>
  );
}

export function FriendLeagueInfo({ friend, onCommissioner }: { friend: FriendLeagueExtras; onCommissioner?: () => void }) {
  const styles = useFriendStyles();
  const host = friendHostLine(friend);
  return (
    <>
      {onCommissioner && commissionerEntryShown(friend) ? (
        <Surface padding="none">
          <ListRow title={COMMISSIONER_TITLE} subtitle={COMMISSIONER_ENTRY_NOTE} onPress={onCommissioner} divider={false} testID="commissioner-entry" />
        </Surface>
      ) : null}
      <FriendSettingsSummary view={friend.settings} rules={friend.rules} action={host ? <AppText style={styles.caption} testID="friend-host">{host}</AppText> : undefined} />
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
      mode="sheet"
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
