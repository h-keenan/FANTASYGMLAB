"use client";

import { useEffect, useState, type ReactNode } from "react";

import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { FriendCrest } from "@/components/friends/FriendCrest";
import { SkeletonList } from "@/components/Skeleton";
import { Icon } from "@/components/ui/Icon";
import { ListRow, Surface } from "@/components/ui/kit";
import { Sheet } from "@/components/ui/Sheet";
import { Tag } from "@/components/ui/Tag";
import { useRequireUsername } from "@/context/UsernameGateContext";
import { api } from "@/lib/api";
import { createSingleFlight } from "@/lib/latestRequest";
import { simErrorText } from "@/lib/simErrorText";
import { createCommandIds } from "@/lib/simLeagues";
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
} from "@/lib/simFriends";

const muted = { color: "var(--color-text-secondary)" } as const;

function Pick({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex items-center justify-center"
      style={{ width: 28, height: 28, borderRadius: "var(--radius-pill)", border: "var(--border-width-default) solid var(--color-border-strong)", background: on ? "var(--color-accent-strong)" : "transparent", color: "var(--btn-primary-ink)" }}
    >
      {on ? <Icon name="check" size="sm" /> : null}
    </span>
  );
}

/**
 * "Invite friends" in a friends league lobby: your friends with a state each (can invite, invited, in), several picked at once, one send. A
 * person who is already in or invited cannot be picked. "Share a link instead" is the old way, kept. Mobile twin: mobile/src/components/friends/InviteFriendsSheet.tsx.
 */
export function InviteFriendsSheet({ code, open, onClose, onShareLink }: { code: string; open: boolean; onClose: () => void; onShareLink: () => void }) {
  const requireUsername = useRequireUsername();
  const [data, setData] = useState<InviteSheetData | null>(null);
  const [failed, setFailed] = useState("");
  const [gone, setGone] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [flight] = useState(() => createSingleFlight());
  const [ids] = useState(() => createCommandIds());

  useEffect(() => {
    if (!open) return;
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- every opening reads the sheet again
    setFailed("");
    setNote("");
    api
      .getFriendInviteSheet(code)
      .then((res) => {
        if (!live) return;
        if (res.ok && res.lobby && res.friends) setData({ lobby: res.lobby, friends: res.friends, suggestions: res.suggestions });
        else if (friendsOff(res)) setGone("off");
        else if (res.reason === "lobby_not_found" || res.reason === "league_started") setGone(friendReasonText(res.reason, res.message));
        else setFailed(res.message || INVITE_LOAD_ERROR);
      })
      .catch((e: unknown) => {
        if (!live) return;
        if (friendsErrorOff(e)) setGone("off");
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
    const intent = `invite:${code}:${names.slice().sort().join(",")}`;
    void flight.run(async () => {
      setBusy(true);
      setNote("");
      try {
        await requireUsername(async () => {
          const res = await api.sendFriendInvites(code, names, ids.idFor(intent));
          if (res.ok && res.results) {
            ids.settle(intent);
            setData((d) => (d ? { ...d, friends: inviteApplyResults(d.friends, res.results!), lobby: res.lobby ?? d.lobby } : d));
            setPicked([]);
            const sent = res.invited ?? res.results.filter((r) => r.result === "invited").length;
            const problem = inviteProblemLine(res.results);
            setNote(problem || (sent === 1 ? "1 invite sent" : `${sent} invites sent`));
          } else setNote(friendReasonText(res.reason, res.message));
        }, FRIENDS_SAVE_AND_ADD);
      } catch (e) {
        setNote(simErrorText(e, FRIENDS_ACTION_FAILED));
      } finally {
        setBusy(false);
      }
    });
  };

  let body: ReactNode;
  if (gone) body = <EmptyState title={INVITE_TITLE} subtitle={gone === "off" ? "Inviting friends is not available yet." : gone} centered />;
  else if (failed) body = <ErrorState bare message={failed} onRetry={() => { setData(null); setAttempt((n) => n + 1); }} />;
  else if (!data) body = <SkeletonList label="Loading your friends" count={4} />;
  else if (friends.length === 0) {
    body = (
      <EmptyState title="No friends to invite" subtitle={INVITE_NONE_BODY} centered>
        <ButtonLink className="mt-2 self-center" href="/friends" variant="secondary">Find friends</ButtonLink>
      </EmptyState>
    );
  } else {
    body = (
      <Surface padding="none" testId="invite-list">
        {friends.map((f) => {
          const on = picked.includes(f.username);
          const can = f.state === "can_invite";
          return (
            <ListRow
              key={f.username}
              avatar={<FriendCrest person={f} />}
              title={friendHandle(f.username)}
              subtitle={f.state === "in" ? "Already in this league" : friendSubLine(f)}
              trailing={can ? <Pick on={on} /> : <Tag label={f.state === "in" ? INVITE_IN : INVITE_INVITED} tone="neutral" />}
              chevron={false}
              onPress={can ? () => toggle(f) : undefined}
              ariaLabel={can ? `${friendHandle(f.username)}, ${on ? "picked" : "not picked"}` : `${friendHandle(f.username)}, ${f.state === "in" ? "already in" : "already invited"}`}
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
      testId="invite-sheet"
      footer={
        canSend ? (
          <div className="flex flex-col gap-2">
            {note ? <p role="status" className="m-0 text-center text-sm" style={muted} data-testid="invite-note">{note}</p> : null}
            <Button fullWidth loading={busy} disabled={picked.length === 0} onClick={send}>{inviteSendLabel(picked.length)}</Button>
            <Button fullWidth variant="ghost" onClick={() => { onClose(); onShareLink(); }}>{INVITE_SHARE_LINK}</Button>
          </div>
        ) : (
          <Button fullWidth variant="ghost" onClick={() => { onClose(); onShareLink(); }}>{INVITE_SHARE_LINK}</Button>
        )
      }
    >
      {body}
    </Sheet>
  );
}
