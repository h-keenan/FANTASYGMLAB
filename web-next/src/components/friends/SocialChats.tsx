"use client";

import { useEffect, useState } from "react";

import { ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { LeagueCrest } from "@/components/LeagueCrest";
import { SkeletonList } from "@/components/Skeleton";
import { Tag } from "@/components/ui/Tag";
import { ListRow, Surface } from "@/components/ui/kit";
import { api } from "@/lib/api";
import { publishChatUnread } from "@/lib/friendsCountStore";
import {
  SOCIAL_CHATS_EMPTY_BODY,
  SOCIAL_CHATS_EMPTY_BUTTON,
  SOCIAL_CHATS_EMPTY_TITLE,
  SOCIAL_CHATS_ERROR,
  SOCIAL_CHATS_OFF,
  SOCIAL_CHAT_ROUTE_NEW,
  chatPath,
  chatRowLabel,
  chatRowLine,
  chatTimeLabel,
  chatUnreadLabel,
  socialChatsView,
  type SocialChatsData,
} from "@/lib/simSocial";

/**
 * The Chats tab: every friends league you are in that has chat, newest activity first (one request). A row opens that league's chat; a person
 * who has not accepted the chat terms sees the rows with no message text and lands on the chat's own first-time step. Mobile twin:
 * mobile/src/components/friends/SocialChats.tsx.
 */
export function SocialChats() {
  const [data, setData] = useState<SocialChatsData | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    Promise.resolve()
      .then(() => {
        setFailed(false);
        return api.getSocialChats();
      })
      .then((res) => {
        if (!live) return;
        if (res.ok && res.chats) publishChatUnread(res.unread ?? 0);
        if (res.ok && res.chats) setData({ chats: res.chats, unread: res.unread ?? 0, chat_on: res.chat_on !== false, terms_needed: Boolean(res.terms_needed) });
        else setFailed(true);
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [attempt]);

  if (failed) return <ErrorState bare message={SOCIAL_CHATS_ERROR} onRetry={() => setAttempt((n) => n + 1)} />;
  if (!data) return <SkeletonList label="Loading chats" count={3} />;
  const view = socialChatsView(data);
  if (view === "off") return <EmptyState title={SOCIAL_CHATS_OFF} centered />;
  if (view === "empty") {
    return (
      <Surface testId="social-chats-empty">
        <div className="flex flex-col gap-3">
          <b className="text-base">{SOCIAL_CHATS_EMPTY_TITLE}</b>
          <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{SOCIAL_CHATS_EMPTY_BODY}</p>
          <ButtonLink href={SOCIAL_CHAT_ROUTE_NEW} fullWidth>{SOCIAL_CHATS_EMPTY_BUTTON}</ButtonLink>
        </div>
      </Surface>
    );
  }
  const now = new Date();
  return (
    <Surface padding="none" className="desk-rows" testId="social-chats">
      {data.chats.map((c) => {
        const unread = chatUnreadLabel(c.unread);
        const time = data.terms_needed || !c.last ? "" : chatTimeLabel(c.at, now);
        return (
          <ListRow
            key={c.league_id}
            avatar={<LeagueCrest leagueId={c.league_id} name={c.name} size={40} />}
            title={c.name}
            subtitle={chatRowLine(c, data.terms_needed)}
            trailing={
              unread || time ? (
                <span className="flex flex-col items-end gap-1" data-testid="chat-trailing">
                  {time ? <span className="whitespace-nowrap text-xs" style={{ color: "var(--color-text-secondary)" }}>{time}</span> : null}
                  {unread ? <Tag label={unread} tone="accent" count /> : null}
                </span>
              ) : undefined
            }
            chevron={false}
            href={chatPath(c.league_id)}
            ariaLabel={chatRowLabel(c, data.terms_needed)}
          />
        );
      })}
    </Surface>
  );
}
