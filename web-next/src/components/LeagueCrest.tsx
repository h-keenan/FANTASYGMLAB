"use client";

import { useState } from "react";

import { Crest } from "@/components/Crest";

/**
 * A league's picture: its avatar when a caller has one, else the league crest (a rounded square in a stable colour per league id with the
 * league's initials, lib/simCrest.ts). Same on web and app (mobile/src/components/LeagueCrest.tsx). Only for a league: a team is a
 * TeamAvatar or SimTeamLogo, a person a FriendCrest or Crest kind="person".
 */
export function LeagueCrest({ leagueId, name, avatarUrl, size = 32 }: { leagueId?: string | null; name?: string | null; avatarUrl?: string | null; size?: number }) {
  const [failed, setFailed] = useState(false);
  if (avatarUrl && !failed) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={avatarUrl} alt="" width={size} height={size} loading="lazy" decoding="async" style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", border: "2px solid var(--color-border)" }} className="shrink-0" onError={() => setFailed(true)} />
    );
  }
  return <Crest kind="league" name={name} seed={leagueId || name} size={size} />;
}
