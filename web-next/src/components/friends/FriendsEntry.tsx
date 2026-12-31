"use client";

import Link from "next/link";

import { FriendGlyph } from "@/components/friends/FriendGlyph";
import { useFriendsCount } from "@/components/friends/useFriends";
import { Surface } from "@/components/ui/kit";
import { Tag } from "@/components/ui/Tag";
import { friendsCountLabel, friendsIconLabel, FRIENDS_TITLE } from "@/lib/simFriends";

/** The people icon at the top of Fantasy Sim, with the count of what waits (requests plus league invites). Nothing at all while friends are off. */
export function FriendsIcon() {
  const { status, count } = useFriendsCount();
  if (status !== "on") return null;
  const label = friendsCountLabel(count);
  return (
    <Link href="/friends" aria-label={friendsIconLabel(count)} className="relative inline-flex min-h-11 min-w-11 items-center justify-center rounded-full" style={{ color: "var(--color-text-primary)" }} data-testid="friends-icon">
      <FriendGlyph name="people" size={24} />
      {label ? (
        <span
          className="absolute right-0 top-0 inline-flex items-center justify-center text-label font-bold tabular-nums"
          style={{ minWidth: "var(--space-xl)", height: "var(--space-xl)", padding: "0 var(--space-xs)", borderRadius: "var(--radius-pill)", background: "var(--color-accent)", color: "var(--color-on-accent)" }}
          data-testid="friends-count"
          aria-hidden="true"
        >
          {label}
        </span>
      ) : null}
    </Link>
  );
}

/** The Friends row on the profile. Nothing while friends are off. */
export function FriendsProfileRow() {
  const { status, count } = useFriendsCount();
  if (status !== "on") return null;
  return (
    <Surface padding="md" className="mt-2" testId="friends-row">
      <Link href="/friends" className="flex min-h-11 items-center gap-3 text-sm font-semibold" aria-label={friendsIconLabel(count)}>
        <FriendGlyph name="people" size={22} />
        <span className="min-w-0 flex-1">{FRIENDS_TITLE}</span>
        {count > 0 ? <Tag label={String(count)} tone="accent" count /> : null}
      </Link>
    </Surface>
  );
}
