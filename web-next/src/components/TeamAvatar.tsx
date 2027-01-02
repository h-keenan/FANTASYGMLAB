"use client";

import { useState } from "react";

import { Crest } from "@/components/Crest";

/**
 * Team profile picture, sibling to PlayerAvatar.tsx. A real picture stays a
 * ringed circle; a team with no picture (or one that fails to load) gets the
 * team shield crest (Crest.tsx, lib/simCrest.ts), never a broken-image icon.
 * A person is a Crest kind="person" or FriendCrest, not a TeamAvatar. coridian_: "need team pfp" / "need team and user
 * pfps" (2026-10-17). Unlike PlayerAvatar, there's no fixed CDN base path —
 * every league-scoped API type that names a team (MatchupSide, HistorySide,
 * StorylineTeam, Trade Hub/Finder's partner_team_avatar_url, League
 * Rankings) already carries its own `avatar_url` field; this component just
 * renders whatever URL it's given.
 */
export function TeamAvatar({
  avatarUrl,
  name,
  seat,
  size = 32,
  ringColor = "var(--color-border)",
}: {
  avatarUrl?: string | null;
  /** Name for the team shield shown when there is no (or a broken) avatar. */
  name?: string | null;
  /** The team's fixed seat in its league (Sleeper roster_id): picks the shield's colour so no two teams in a league match. */
  seat?: string | number | null;
  size?: number;
  ringColor?: string;
}) {
  const [failed, setFailed] = useState(false);
  // Same as PlayerAvatar: never squashed into an oval by preflight `img { max-width: 100% }` in a narrow column.
  const dimension = { width: size, height: size, borderRadius: "50%", maxWidth: "none", flexShrink: 0 };

  // Never an empty circle: a nameless team still gets a shield with "?".
  if (!avatarUrl || failed) return <Crest kind="team" name={name} seat={seat} size={size} />;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={avatarUrl}
      width={size}
      height={size}
      alt=""
      // Same as PlayerAvatar: off-screen rows (a 12-team league list, trade partner cards) load when scrolled near, and
      // decoding stays off the main thread. The box is fixed by `dimension`, so deferring shifts nothing.
      loading="lazy"
      decoding="async"
      style={{ ...dimension, border: `2px solid ${ringColor}`, objectFit: "cover" }}
      className="shrink-0"
      onError={() => setFailed(true)}
    />
  );
}
