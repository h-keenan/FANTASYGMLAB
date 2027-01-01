"use client";

import { useState } from "react";

import { teamInitials } from "@/lib/teamInitials";

/**
 * Team/user profile picture — sibling to PlayerAvatar.tsx, same fallback
 * pattern (blank ringed circle on load failure or missing URL rather than a
 * broken-image icon). coridian_: "need team pfp" / "need team and user
 * pfps" (2026-10-17). Unlike PlayerAvatar, there's no fixed CDN base path —
 * every league-scoped API type that names a team (MatchupSide, HistorySide,
 * StorylineTeam, Trade Hub/Finder's partner_team_avatar_url, League
 * Rankings) already carries its own `avatar_url` field; this component just
 * renders whatever URL it's given.
 */
export function TeamAvatar({
  avatarUrl,
  name,
  size = 32,
  ringColor = "var(--color-border)",
}: {
  avatarUrl?: string | null;
  /** Name for the initials fallback when there is no (or a broken) avatar. */
  name?: string | null;
  size?: number;
  ringColor?: string;
}) {
  const [failed, setFailed] = useState(false);
  // Never an empty circle: a nameless team still shows "?".
  const initials = teamInitials(name) || "?";
  // Same as PlayerAvatar: never squashed into an oval by preflight `img { max-width: 100% }` in a narrow column.
  const dimension = { width: size, height: size, borderRadius: "50%", maxWidth: "none", flexShrink: 0 };

  if (!avatarUrl || failed) {
    return (
      <span
        className="shrink-0"
        style={{ ...dimension, display: "inline-block", overflow: "hidden", border: `2px solid ${ringColor}`, background: "var(--color-surface-muted)" }}
        aria-hidden
      >
        {initials ? (
          <span className="flex h-full w-full items-center justify-center font-extrabold" style={{ fontSize: size * 0.38, color: "var(--color-text-secondary)" }}>
            {initials}
          </span>
        ) : null}
      </span>
    );
  }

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
