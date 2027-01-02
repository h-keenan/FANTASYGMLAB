import React, { useMemo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';

import AppText from './AppText';
import CircularProgressRing from './CircularProgressRing';
import OvrGauge from './OvrGauge';
import PlayerAvatar from './PlayerAvatar';
import SkeletonBlock from './Skeleton';
import StatTiles, { StatTile } from './StatTiles';
import TapForWhy, { type TapForWhyProps } from './TapForWhy';
import TeamHelmet from './TeamHelmet';
import { withAlpha } from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { AVATAR_BASE_SIZE } from '../lib/playerAnatomy';
import { adviceDisplay, type QuickSnap } from '../lib/playerQuickTop';
import { heroInitials } from '../lib/playerQuickViewPresentation';
import { FS, fontWeights, layout, positionColor, spacing, type ThemeColors } from '../theme';

/** One of the three numbers under the name. `value` is "—" when the answer has none, so the row keeps its place while data loads. */
export interface QuickTopNumber {
  key: string;
  value: string;
  /** The small line under the figure ("Value · #6", "Wk 10 · soft"). */
  label: string;
  /** A third line (the Fantasy Sim's range), when there is one. */
  note?: string;
  /** What a screen reader hears for the tile. */
  spoken: string;
  testID?: string;
  /** Tapping the figure explains it (the registry copy, plus the chart). */
  why?: Pick<TapForWhyProps, 'metric' | 'chart' | 'extra' | 'title' | 'testID'>;
}

/**
 * The top of the Player Quick View (design A, 2026-12-31; twin of web PlayerQuickTop): photo, full name (two lines at most), "WR · helmet DET · 24",
 * the injury chip and the rating ring; then the three numbers, ONE advice sentence and the action row (`children`). The tabs follow at once, so
 * at half height on the smallest phone the name, ring, numbers and tab bar are all on screen (the sentence is one faded line there).
 *
 * Every part keeps its place when data is missing (a dash in the same tile). The ring is the one rating ring; in the Fantasy Sim `ring` is the
 * letter-grade ring.
 */
export default function PlayerQuickTop({
  playerId,
  avatarId,
  name,
  contextLabel,
  position,
  team,
  ageText,
  byeText = null,
  tier,
  nameAccessory,
  belowIdentity,
  ring,
  overallRating,
  ringColor,
  ovrChart,
  loadingIdentity = false,
  numbers,
  advice,
  adviceLoading = false,
  snap,
  teamLogo = null,
  reserveRight,
  children,
}: {
  playerId: string;
  /** Photo id when it differs from playerId; null = no photo exists (initials). */
  avatarId?: string | null;
  name: string;
  contextLabel?: string | null;
  position?: string | null;
  team?: string | null;
  ageText: string | null;
  byeText?: string | null;
  tier?: string | null;
  nameAccessory?: ReactNode;
  belowIdentity?: ReactNode;
  /** Replaces the rating ring (the Fantasy Sim's grade ring, a prospect's projected ring); null = no ring. Undefined = the player score ring. */
  ring?: ReactNode;
  overallRating: number | null;
  ringColor?: string;
  ovrChart?: ReactNode;
  loadingIdentity?: boolean;
  numbers: QuickTopNumber[];
  advice: string | null;
  adviceLoading?: boolean;
  snap: QuickSnap;
  teamLogo?: string | null;
  /** Room kept free at the top right for the sheet's help mark and close button (they sit on the row above the identity row). */
  reserveRight?: number;
  children?: ReactNode;
}) {
  const { colors, isDark } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const display = adviceDisplay(snap, advice);
  return (
    <View style={styles.shell} testID="pqv-top">
      <View style={[styles.topBar, reserveRight ? { paddingRight: reserveRight } : null]}>
        {contextLabel ? <AppText style={styles.kicker}>{contextLabel}</AppText> : null}
      </View>
      <View style={styles.ident}>
        <PlayerAvatar playerId={avatarId === undefined ? playerId : avatarId} size={AVATAR_BASE_SIZE.sheet} tier={tier} name={name} position={position} team={team} fallbackLabel={heroInitials(name)} />
        <View style={styles.identCopy}>
          <AppText style={styles.name} accessibilityRole="header">
            {name}
          </AppText>
          <View style={styles.metaLine} testID="pqv-meta-line">
            {position ? <AppText style={[styles.meta, styles.metaPos, { color: positionColor(position, isDark, colors.textSecondary) }]}>{position}</AppText> : null}
            {teamLogo ? <Image source={{ uri: teamLogo }} style={styles.teamLogo} contentFit="contain" accessibilityLabel="" /> : <TeamHelmet team={team} size={18} />}
            <AppText style={styles.meta}>{team || (loadingIdentity ? '—' : 'FA')}</AppText>
            {ageText ? <AppText style={styles.meta}>{`· ${ageText}`}</AppText> : null}
            {byeText ? <AppText style={styles.meta}>{`· ${byeText}`}</AppText> : null}
          </View>
          {nameAccessory ? <View style={styles.chip}>{nameAccessory}</View> : null}
        </View>
        {ring !== undefined ? (
          ring
        ) : overallRating != null ? (
          <TapForWhy metric="ovr" variant="chip" spoken={`Player score ${overallRating}`} chart={ovrChart} testID="pqv-ovr-why">
            <OvrGauge rating={overallRating} size="md" color={ringColor} />
          </TapForWhy>
        ) : (
          <View accessible accessibilityRole="image" accessibilityLabel="Player score, none yet">
            <CircularProgressRing percent={0} size={52} strokeWidth={4} valueLabel="—" valueFontScale={20 / 52} />
          </View>
        )}
      </View>
      {belowIdentity}

      <StatTiles testID="pqv-numbers">
        {numbers.map((n) => {
          const tile = <StatTile key={n.key} value={n.value} label={n.label} note={n.note} accessibilityLabel={n.spoken} testID={n.testID ?? `pqv-number-${n.key}`} />;
          return n.why ? (
            <TapForWhy key={n.key} metric={n.why.metric} variant="tile" spoken={n.spoken} chart={n.why.chart} extra={n.why.extra} title={n.why.title} testID={n.why.testID} style={styles.fill}>
              <StatTile value={n.value} label={n.label} note={n.note} />
            </TapForWhy>
          ) : (
            tile
          );
        })}
      </StatTiles>

      {display ? (
        <View testID="pqv-advice" accessible accessibilityLabel={advice ?? undefined}>
          <AppText style={styles.advice} numberOfLines={display.lines === 1 ? 1 : undefined}>
            {advice}
          </AppText>
          {display.fade ? <LinearGradient pointerEvents="none" colors={[withAlpha(colors.surface, 0), colors.surface]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={styles.fade} /> : null}
        </View>
      ) : adviceLoading ? (
        <View style={styles.adviceSkeleton}>
          <SkeletonBlock width="80%" height={12} />
        </View>
      ) : null}

      {children}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    shell: { gap: spacing.sm },
    topBar: { flexDirection: 'row', alignItems: 'center', minHeight: layout.touchMin },
    kicker: { flex: 1, fontSize: FS.caption, fontWeight: fontWeights.bold, letterSpacing: 0.1, color: colors.textTertiary },
    ident: { flexDirection: 'row', alignItems: 'center', gap: layout.innerGap },
    identCopy: { flex: 1, minWidth: 0, gap: spacing.xs, alignItems: 'flex-start' },
    name: { fontSize: FS.titleSm, lineHeight: 22, fontWeight: fontWeights.bold, color: colors.textPrimary, letterSpacing: -0.2 },
    metaLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.xs },
    meta: { fontSize: FS.label, color: colors.textSecondary },
    metaPos: { fontWeight: fontWeights.bold },
    teamLogo: { width: 16, height: 16 },
    chip: { alignSelf: 'flex-start', maxWidth: '100%' },
    fill: { flex: 1 },
    advice: { fontSize: FS.body, lineHeight: 21, color: colors.textPrimary },
    fade: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 40 },
    adviceSkeleton: { minHeight: 21, justifyContent: 'center' },
  });
}
