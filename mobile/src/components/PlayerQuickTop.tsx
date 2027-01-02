import React, { useMemo, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';

import AppText from './AppText';
import CircularProgressRing from './CircularProgressRing';
import OvrGauge from './OvrGauge';
import PlayerAvatar from './PlayerAvatar';
import SkeletonBlock from './Skeleton';
import TapForWhy, { type TapForWhyProps } from './TapForWhy';
import TeamHelmet from './TeamHelmet';
import { withAlpha } from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { AVATAR_BASE_SIZE } from '../lib/playerAnatomy';
import { adviceDisplay, quickLabelParts, type QuickSnap } from '../lib/playerQuickTop';
import { heroInitials } from '../lib/playerQuickViewPresentation';
import { FS, fontWeights, layout, positionColor, radii, spacing, type ThemeColors } from '../theme';

/** One of the three numbers under the name. `value` is "—" when the answer has none, so the row keeps its place while data loads. */
export interface QuickTopNumber {
  key: string;
  value: string;
  /** The small line under the figure ("Value · #6", "Wk 10 · soft"). */
  label: string;
  /** Each part of the label on its own line, without the dot (a caption too long for one). */
  stack?: boolean;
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
  tier?: string | null;
  /** On the meta line after the team (the injury chip). It takes the age's place; the age then opens the Overview line. */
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
  const narrow = useWindowDimensions().width < 360;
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
            {position ? <AppText style={styles.metaDot} accessibilityElementsHidden importantForAccessibility="no">·</AppText> : null}
            {teamLogo ? <Image source={{ uri: teamLogo }} style={styles.teamLogo} contentFit="contain" accessibilityLabel="" /> : <TeamHelmet team={team} size={18} />}
            <AppText style={styles.meta}>{team || (loadingIdentity ? '—' : 'FA')}</AppText>
            {ageText && !nameAccessory ? <AppText style={styles.metaDot} accessibilityElementsHidden importantForAccessibility="no">·</AppText> : null}
            {ageText && !nameAccessory ? <AppText style={styles.meta}>{ageText}</AppText> : null}
            {nameAccessory ? <View style={styles.chip}>{nameAccessory}</View> : null}
          </View>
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

      {/* One joined panel with thin dividers; every figure the same size and weight, one caption line each (stacked without the dot under 360pt). */}
      <View style={styles.numbers} testID="pqv-numbers">
        {numbers.map((n, i) => {
          const parts = quickLabelParts(n.label);
          const stack = (narrow || n.stack) && parts.length > 1;
          const cell = (
            <View style={[styles.number, i > 0 ? styles.numberDivider : null]}>
              <AppText style={styles.numberValue} numberOfLines={1}>
                {n.value}
              </AppText>
              {stack ? (
                parts.map((part) => (
                  <AppText key={part} style={styles.numberLabel}>
                    {part}
                  </AppText>
                ))
              ) : (
                <AppText style={styles.numberLabel} numberOfLines={1}>
                  {parts.join(' · ')}
                </AppText>
              )}
            </View>
          );
          return n.why ? (
            <TapForWhy key={n.key} metric={n.why.metric} variant="tile" spoken={n.spoken} chart={n.why.chart} extra={n.why.extra} title={n.why.title} testID={n.why.testID} style={styles.fill}>
              {cell}
            </TapForWhy>
          ) : (
            <View key={n.key} style={styles.fill} accessible accessibilityLabel={n.spoken} testID={n.testID ?? `pqv-number-${n.key}`}>
              {cell}
            </View>
          );
        })}
      </View>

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
    metaLine: { flexDirection: 'row', alignItems: 'center', columnGap: spacing.xs },
    metaDot: { fontSize: FS.label, color: colors.textTertiary },
    numbers: { flexDirection: 'row', alignItems: 'stretch', backgroundColor: colors.glassInset, borderRadius: radii.md, overflow: 'hidden' },
    number: { flex: 1, minWidth: 0, gap: 2, paddingVertical: spacing.sm, paddingLeft: spacing.md, paddingRight: spacing.xs, alignItems: 'flex-start' },
    numberDivider: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border },
    numberValue: { fontSize: FS.title, lineHeight: 26, fontWeight: fontWeights.bold, letterSpacing: -0.3, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    numberLabel: { fontSize: FS.label, lineHeight: 16, color: colors.textTertiary },
    meta: { fontSize: FS.label, color: colors.textSecondary },
    metaPos: { fontWeight: fontWeights.bold },
    teamLogo: { width: 16, height: 16 },
    chip: { marginLeft: spacing.xs },
    fill: { flex: 1 },
    advice: { fontSize: FS.body, lineHeight: 21, color: colors.textPrimary },
    fade: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 40 },
    adviceSkeleton: { minHeight: 21, justifyContent: 'center' },
  });
}
