import React, { forwardRef, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import AppText from './AppText';

import ShareCardChrome, { CARD_WIDTH } from './ShareCardChrome';
import type { UsageTrend } from '../lib/api';
import PlayerAvatar from './PlayerAvatar';
import SubRatingRow from './SubRatingRow';
import TierBadge from './TierBadge';
import type { SubRating } from '../lib/subRatings';
import { colors, spacing, FS } from '../theme';
import { resolvePlayerTier } from '../lib/playerTier';
import { overallRatingColor } from '../lib/percentile';
import TeamHelmet from './TeamHelmet';
import { teamHelmetColors } from '../lib/teamHelmet';
import PlayerName from './PlayerName';

// Same safety net as TradeShareCard's AVATAR_READY_TIMEOUT_MS — not the
// fix, just a floor so a single hung headshot request can't leave the
// share button stuck forever. See that component's comment for the real
// fix (waiting for PlayerAvatar's onLoadSettle below).
const AVATAR_READY_TIMEOUT_MS = 4000;
/** Taller than the shared default: the hero, the row of big numbers and the attribute chips all fit. */
const CARD_HEIGHT = 600;

/**
 * The literal graphic that gets captured + shared — a single-player "trading
 * card": portrait, OVR ring, tier pill, and the Model tab's sub-rating chip
 * row as the card's headline attributes (a Madden Ultimate Team card's
 * portrait + OVR + position + color-coded sub-attributes, per coridian_'s
 * brief). Built from the exact same tier/rating/sub-rating data
 * PlayerHero/ModelSection already render on-screen — never a second
 * computation. Header/QR/footer chrome comes from the shared
 * ShareCardChrome (see that file) so this and every other share card read
 * as one family and so react-native-view-shot's capture produces a
 * consistent image regardless of device or the viewer's light/dark setting.
 *
 * `onReadyChange` reports whether the portrait headshot has settled
 * (loaded, failed, or had no id to load) — see PlayerAvatar's onLoadSettle
 * doc comment for why a capturer needs this. Fires synchronously
 * false->true->false as props change, so a caller (the share modal) should
 * treat the latest value as the source of truth, not a one-shot event.
 */
const PlayerShareCard = forwardRef<View, {
  playerId: string;
  tier?: string | null;
  name: string;
  position?: string | null;
  team?: string | null;
  overallRating: number | null;
  subRatings: SubRating[];
  age?: number | null;
  overallRank?: number | null;
  positionRank?: number | null;
  /** League value score (same number the profile hero shows); hidden when null. */
  value?: number | null;
  /** Weekly-recency usage read from the quick-view model; hidden when null. */
  usageTrend?: UsageTrend | null;
  onReadyChange?: (ready: boolean) => void;
}>(({ playerId, tier, name, position, team, overallRating, subRatings, value, usageTrend, age, overallRank, positionRank, onReadyChange }, ref) => {
  const tierIdentity = resolvePlayerTier(tier, true);
  const ringColor = overallRating !== null ? overallRatingColor(overallRating, colors) : colors.accent;

  const [avatarSettled, setAvatarSettled] = useState(false);
  useEffect(() => {
    setAvatarSettled(false);
  }, [playerId]);

  const [forceReady, setForceReady] = useState(false);
  useEffect(() => {
    setForceReady(false);
    const timer = setTimeout(() => setForceReady(true), AVATAR_READY_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [playerId]);

  const ready = avatarSettled || forceReady;
  useEffect(() => {
    onReadyChange?.(ready);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  const hasHelmet = teamHelmetColors(team) !== null;
  const numbers: { value: string; label: string; color?: string }[] = [];
  if (overallRank) numbers.push({ value: `#${overallRank}`, label: 'Overall' });
  if (positionRank) numbers.push({ value: `${position ?? ''}${positionRank}`, label: 'Position' });
  if (overallRating !== null) numbers.push({ value: String(overallRating), label: 'Rating', color: ringColor });
  if (value != null) numbers.push({ value: Math.round(value).toLocaleString('en-US'), label: 'Value' });
  const metaLine = [[position, age != null ? `age ${Math.round(age)}` : null].filter(Boolean).join(', '), team && hasHelmet ? team : 'Free agent']
    .filter(Boolean)
    .join(' \u00b7 ');

  return (
    <ShareCardChrome
      ref={ref}
      kind="Player card"
      height={CARD_HEIGHT}
      headerRight={<TierBadge storedTier={tier} size="md" />}
    >
      <View style={styles.portraitRow}>
        <View style={styles.avatarWrap}>
          <View style={[styles.glow, { backgroundColor: tierIdentity.color }]} />
          <PlayerAvatar
            playerId={playerId}
            name={name}
            position={position}
            team={team}
            size={hasHelmet ? 104 : 128}
            tier={tier}
            monogramOnly
            style={styles.avatar}
            onLoadSettle={() => setAvatarSettled(true)}
          />
        </View>
        {hasHelmet ? (
          // Upper right, partly off the edge, never under the text below.
          <View style={styles.helmet}>
            <TeamHelmet team={team} size={190} onDark />
          </View>
        ) : null}
      </View>

      <PlayerName name={name} style={styles.name} />
      <AppText style={styles.metaLine}>{metaLine}</AppText>

      {numbers.length ? (
        <View style={styles.numbersRow}>
          {numbers.map((n) => (
            <View key={n.label} style={styles.numberCell}>
              <AppText style={[styles.numberValue, n.color ? { color: n.color } : null]}>{n.value}</AppText>
              <AppText style={styles.numberLabel}>{n.label}</AppText>
            </View>
          ))}
        </View>
      ) : null}

      {usageTrend ? (
        <View style={styles.usageRow}>
          <AppText style={styles.usageLabel}>Usage trend</AppText>
          <AppText style={[styles.usageValue, { color: usageTrend.direction === 'up' ? colors.successText : colors.textSecondary }]}>
            {`${usageTrend.direction === 'up' ? 'Up' : 'Down'} ${Math.abs(Math.round(usageTrend.trend_pct))}%`}
          </AppText>
        </View>
      ) : null}

      <AppText style={styles.attributesLabel}>Headline attributes</AppText>
      <SubRatingRow ratings={subRatings} size="md" />
    </ShareCardChrome>
  );
});
PlayerShareCard.displayName = 'PlayerShareCard';

export default PlayerShareCard;
export { CARD_WIDTH, CARD_HEIGHT };

const styles = StyleSheet.create({
  portraitRow: {
    height: 150,
    justifyContent: 'flex-end',
    marginTop: spacing.xs,
  },
  avatarWrap: { alignItems: 'flex-start', justifyContent: 'flex-end', width: 140 },
  glow: {
    position: 'absolute',
    left: -18,
    width: 160,
    height: 160,
    borderRadius: 80,
    opacity: 0.18,
  },
  avatar: {
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  helmet: { position: 'absolute', top: -4, right: -50 },
  name: { fontSize: FS.display, fontWeight: '900', color: colors.textPrimary, lineHeight: 40, marginTop: spacing.md },
  metaLine: { fontSize: FS.body, fontWeight: '600', color: colors.textSecondary, marginTop: spacing.xs },
  numbersRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.sm, marginTop: spacing.md },
  numberCell: { alignItems: 'flex-start' },
  numberValue: { fontSize: FS.headline, fontWeight: '900', color: colors.textPrimary },
  numberLabel: { fontSize: FS.caption, fontWeight: '600', color: colors.textSecondary },
  usageRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.12)',
  },
  usageLabel: { fontSize: FS.body, fontWeight: '600', color: colors.textSecondary },
  usageValue: { fontSize: FS.bodyLg, fontWeight: '800' },
  attributesLabel: {
    fontSize: FS.label,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
});
