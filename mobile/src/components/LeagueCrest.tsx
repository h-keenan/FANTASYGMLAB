import React from 'react';
import { Image } from 'expo-image';

import Crest from './Crest';

/**
 * A league's picture: its avatar when a caller has one, else the league crest (a rounded square in a stable colour per league id with the
 * league's initials, lib/simCrest.ts). Twin of web-next's components/LeagueCrest.tsx. Only for a league: a team is a TeamAvatar or
 * SimTeamLogo, a person a FriendCrest or Crest kind="person".
 */
export default function LeagueCrest({ leagueId, name, avatarUrl, size = 32 }: { leagueId?: string | null; name?: string | null; avatarUrl?: string | null; size?: number }) {
  if (avatarUrl) return <Image source={{ uri: avatarUrl }} style={{ width: size, height: size, borderRadius: size / 2 }} cachePolicy="memory-disk" transition={0} recyclingKey={avatarUrl} accessibilityIgnoresInvertColors />;
  return <Crest kind="league" name={name} seed={leagueId || name} size={size} />;
}
