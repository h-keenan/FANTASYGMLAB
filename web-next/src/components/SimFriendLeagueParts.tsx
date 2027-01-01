"use client";

import { ButtonLink } from "@/components/Button";
import { FriendChanges, FriendSettingsSummary } from "@/components/SimFriendSettings";
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import { ListRow } from "@/components/ui/ListRow";
import { Surface } from "@/components/ui/Surface";
import { Tag } from "@/components/ui/Tag";
import { api } from "@/lib/api";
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
} from "@/lib/simFriendLeague";
import { COMMISSIONER_ENTRY_NOTE, COMMISSIONER_TITLE, commissionerEntryShown, commissionerPath, friendPauseBanner } from "@/lib/simFriendCommissioner";
import { TRADES_TITLE, tradesEntryBadge, tradesEntryLine, tradesEntryShown, tradesPath, type TradeCounters } from "@/lib/simFriendTrades";

/**
 * Friend league extras shared by the lobby and the league pages: the drafting card, the league's host, settings and change list, and
 * leaving after the start. Mobile twin: mobile/src/components/SimFriendLeagueParts.tsx. Words: lib/simFriendLeague.ts.
 */
const muted = { color: "var(--color-text-secondary)" } as const;

export function FriendDrafting({ detail, room }: { detail?: string; room?: { href: string; when?: string } }) {
  return (
    <Surface variant="primary">
      <div className="flex flex-col gap-2" data-testid="friend-drafting" role="status">
        <h2 className="text-base font-bold">{FRIEND_DRAFTING_TITLE}</h2>
        <p className="text-sm" style={muted}>{room ? FRIEND_DRAFTING_BODY_LIVE : FRIEND_DRAFTING_BODY}</p>
        {room ? null : <p className="text-sm" style={muted}>{FRIEND_DRAFT_RULE}</p>}
        {room?.when ? <p className="text-sm font-semibold" data-testid="friend-draft-when">{room.when}</p> : null}
        {room ? <ButtonLink href={room.href} fullWidth data-testid="friend-draft-room-link">{FRIEND_DRAFTING_ROOM}</ButtonLink> : null}
        {detail ? <p className="text-sm font-semibold">{detail}</p> : null}
      </div>
    </Surface>
  );
}

/** Every member of a paused league is told, with when games start again in their own time. Draws nothing when the league is running. */
export function FriendPausedBanner({ league, friend }: { league: { paused?: boolean } | null | undefined; friend: FriendLeagueExtras | null | undefined }) {
  const text = friendPauseBanner(league, friend);
  if (!text) return null;
  return (
    <Surface>
      <p className="text-sm" role="status" data-testid="friend-paused">{text}</p>
    </Surface>
  );
}

/** The way to the trade page, with the offers that wait for you first. Draws nothing when trades are off. */
export function FriendTradesRow({ friend, leagueId, trades, small = false, complete = false }: { friend: FriendLeagueExtras; leagueId: string; trades?: TradeCounters | null; /** Half a row (Home's Trades and recap row): the line already counts the offers, so no badge. */ small?: boolean; complete?: boolean }) {
  if (!trades || !tradesEntryShown(trades)) return null;
  const badge = small ? "" : tradesEntryBadge(trades);
  return (
    <Surface padding="none">
      <ListRow title={TRADES_TITLE} subtitle={tradesEntryLine(trades, friend.is_host, complete)} trailing={badge ? <Tag label={badge} tone="accent" /> : undefined} href={tradesPath(leagueId)} testId="trades-entry" />
    </Surface>
  );
}

/** Host, settings in words and the change list: what a member of a friend league sees on the league's home. */
export function FriendLeagueInfo({ friend, leagueId }: { friend: FriendLeagueExtras; leagueId?: string }) {
  const host = friendHostLine(friend);
  return (
    <>
      {leagueId && commissionerEntryShown(friend) ? (
        <Surface padding="none">
          <ListRow title={COMMISSIONER_TITLE} subtitle={COMMISSIONER_ENTRY_NOTE} href={commissionerPath(leagueId)} testId="commissioner-entry" />
        </Surface>
      ) : null}
      <FriendSettingsSummary view={friend.settings} rules={friend.rules} action={host ? <span className="text-caption" style={muted} data-testid="friend-host">{host}</span> : undefined} />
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
      variant="button"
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
