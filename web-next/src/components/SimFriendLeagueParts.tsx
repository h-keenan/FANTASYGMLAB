"use client";

import { FriendChanges, FriendSettingsSummary } from "@/components/SimFriendSettings";
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import { Surface } from "@/components/ui/Surface";
import { api } from "@/lib/api";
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
} from "@/lib/simFriendLeague";

/**
 * Friend league extras shared by the lobby and the league pages: the drafting card, the league's host, settings and change list, and
 * leaving after the start. Mobile twin: mobile/src/components/SimFriendLeagueParts.tsx. Words: lib/simFriendLeague.ts.
 */
const muted = { color: "var(--color-text-secondary)" } as const;

export function FriendDrafting({ detail }: { detail?: string }) {
  return (
    <Surface variant="primary">
      <div className="flex flex-col gap-2" data-testid="friend-drafting" role="status">
        <h2 className="text-base font-bold">{FRIEND_DRAFTING_TITLE}</h2>
        <p className="text-sm" style={muted}>{FRIEND_DRAFTING_BODY}</p>
        <p className="text-sm" style={muted}>{FRIEND_DRAFT_RULE}</p>
        {detail ? <p className="text-sm font-semibold">{detail}</p> : null}
      </div>
    </Surface>
  );
}

/** Host, settings in words and the change list: what a member of a friend league sees on the league's home. */
export function FriendLeagueInfo({ friend }: { friend: FriendLeagueExtras }) {
  const host = friendHostLine(friend);
  return (
    <>
      <FriendSettingsSummary view={friend.settings} action={host ? <span className="text-caption" style={muted} data-testid="friend-host">{host}</span> : undefined} />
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
