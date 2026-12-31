"use client";

import Link from "next/link";

import { FriendGlyph } from "@/components/friends/FriendGlyph";
import { useFriendsCount } from "@/components/friends/useFriends";
import { socialHref } from "@/lib/placeRoutes";
import { socialBadgeLabel, socialIconLabel } from "@/lib/simSocial";
import { usePlace } from "@/lib/usePlace";

/**
 * The people icon in the header, left of search, on every signed-in page that shows header actions: ONE count badge (friend requests, league
 * invites and unread chat messages). Opens the Social page; with only chat waiting it opens on Chats. Nothing at all while friends is off or
 * the read has not answered, never an error. Mobile twin: mobile/src/components/friends/SocialIcon.tsx.
 */
export function SocialIcon({ style }: { style: React.CSSProperties }) {
  const { status, count, total } = useFriendsCount();
  const { place } = usePlace(false);
  if (status !== "on") return null;
  const label = socialBadgeLabel(total);
  return (
    <Link href={socialHref(count > 0 || total === 0 ? "friends" : "chats", place)} aria-label={socialIconLabel(total)} className="relative inline-flex items-center justify-center" style={style} data-testid="social-icon">
      <FriendGlyph name="people" size={20} />
      {label ? (
        <span
          className="absolute inline-flex items-center justify-center text-label font-bold tabular-nums"
          style={{ top: "calc(var(--space-xs) * -1)", right: "calc(var(--space-xs) * -1)", minWidth: "var(--space-xl)", height: "var(--space-xl)", padding: "0 var(--space-xs)", borderRadius: "var(--radius-pill)", background: "var(--color-accent)", color: "var(--color-on-accent)" }}
          data-testid="social-count"
          aria-hidden="true"
        >
          {label}
        </span>
      ) : null}
    </Link>
  );
}
