import React, { useState } from 'react';
import { View, type ImageStyle, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';

import Crest from './Crest';
import { IMAGE_FADE_MS, REDUCED_FADE_MS } from '../lib/motion';
import { useMotion } from '../lib/useMotion';

const SLEEPER_AVATAR_BASE = 'https://sleepercdn.com/avatars/thumbs';

/** The picture address of a Sleeper avatar id (a full address is kept as it is). */
export function teamAvatarUri(avatarId: string): string {
  return avatarId.startsWith('http') ? avatarId : `${SLEEPER_AVATAR_BASE}/${avatarId}`;
}

interface TeamAvatarProps {
  avatarId: string | null | undefined;
  /** Name for the team shield shown when there is no (or a broken) avatar. */
  name?: string | null;
  /** The team's fixed seat in its league (Sleeper roster_id): picks the shield's colour so no two teams in a league match. */
  seat?: string | number | null;
  size?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * Sleeper league/team (user) avatars — matches modules/sleeper.py's
 * get_sleeper_avatar_url(thumb=True). A distinct public CDN path from
 * player headshots (avatars/ vs content/nfl/players/).
 *
 * Team avatars almost never change mid-season and render on every roster
 * row, so `expo-image`'s disk cache (persists across app restarts, unlike
 * RN's own `Image`) avoids re-fetching the same avatar every time.
 */
export default function TeamAvatar({ avatarId, name, seat, size = 36, style }: TeamAvatarProps) {
  const { reduced } = useMotion();
  const [failed, setFailed] = useState(false);
  const dimension = { width: size, height: size, borderRadius: size / 2 };

  // Never an empty circle: a team with no picture (or a broken one) gets the team shield; a nameless team a shield with "?".
  if (!avatarId || failed) {
    const crest = <Crest kind="team" name={name} seat={seat} size={size} />;
    return style ? <View style={style}>{crest}</View> : crest;
  }

  const uri = teamAvatarUri(avatarId);

  return (
    <Image
      source={{ uri }}
      style={[dimension, style] as StyleProp<ImageStyle>}
      cachePolicy="disk"
      transition={reduced ? REDUCED_FADE_MS : IMAGE_FADE_MS}
      onError={() => setFailed(true)}
    />
  );
}
