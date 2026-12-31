"use client";

import Link from "next/link";

import { FriendGlyph } from "@/components/friends/FriendGlyph";
import { useFriendsCount } from "@/components/friends/useFriends";
import { Surface } from "@/components/ui/kit";
import { Tag } from "@/components/ui/Tag";
import { SOCIAL_TITLE, socialIconLabel } from "@/lib/simSocial";

/** The Social row on the profile. Nothing while friends are off. */
export function FriendsProfileRow() {
  const { status, total } = useFriendsCount();
  if (status !== "on") return null;
  return (
    <Surface padding="md" className="mt-2" testId="friends-row">
      <Link href="/friends" className="flex min-h-11 items-center gap-3 text-sm font-semibold" aria-label={socialIconLabel(total)}>
        <FriendGlyph name="people" size={22} />
        <span className="min-w-0 flex-1">{SOCIAL_TITLE}</span>
        {total > 0 ? <Tag label={String(total)} tone="accent" count /> : null}
      </Link>
    </Surface>
  );
}
