import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import PressableScale from './PressableScale';
import { Ionicons } from '@expo/vector-icons';

import AppText from './AppText';
import OvrGauge from './OvrGauge';
import PlayerAvatar from './PlayerAvatar';
import PositionBadge from './PositionBadge';
import TapForWhy from './TapForWhy';
import { PlayerBadge, SymbolKeyTap } from './PlayerBadge';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import type { UsageTrend } from '../lib/api';
import { byePills } from '../lib/playerByePresentation';
import { heroInitials } from '../lib/playerQuickViewPresentation';
import { HERO_PHOTO_SIZE, HERO_TILE_CAPTIONS, heroRankLine } from '../lib/playerHeroView';
import { hasTeamColor, teamColor } from '../lib/teamColors';
import TierGems from './TierGems';
import { byePillText } from '../lib/playerAvailability';
import { sentenceCase, usageConfidenceBars, usageTrendSummary, usageTrendTone } from '../lib/usageTrendPresentation';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import PlayerName from './PlayerName';

/**
 * Player Detail's identity header, rebuilt from the owner's Player Quick
 * View concept (2026-10-21) so it matches web's PQV header
 * (web-next PlayerHeroHeader):
 * - headshot with a soft accent glow, and the archetype (tier) as a
 *   rounded pill with an icon under it, bordered in the tier's color;
 * - a larger name, with the position badge and a bordered "TEAM • Age N"
 *   pill beside it;
 * - three equal tiles: the player score ring (still the tap target that
 *   expands the Snapshot card below, per coridian_'s "tap the overall for
 *   the expanded information"), value, and the usage trend with its
 *   confidence inside the tile, colored by direction and severity.
 *
 * Missing data keeps its tile with a dash; while the quick-view read is
 * loading, the usage tile shows a placeholder rather than "no trend".
 * Tags, actions, roster recommendation and news still render below as
 * `children`.
 */
export default function PlayerHero({
  playerId,
  avatarId,
  tier,
  tierLabel,
  tierColor,
  name,
  position,
  team,
  age,
  score,
  overallRating,
  ringColor,
  usageTrend,
  simTiles = null,
  usageLoading = false,
  usageLocked = false,
  valueNote,
  valueLabel,
  byeWeek = null,
  onByeThisWeek = false,
  unavailable = false,
  nameAccessory = null,
  rookie = null,
  positionRank,
  overallRank,
  expanded,
  onToggleExpand,
  valueChart = null,
  ovrChart = null,
  gradeTile = null,
  compact = false,
  children,
  info,
  metaLine = null,
  teamLogo = null,
}: {
  /** College prospect: replaces "Age N" in the meta pill with his class / size line. */
  metaLine?: string | null;
  /** College prospect: the school's logo beside the school name. */
  teamLogo?: string | null;
  /** Shown in the tap-the-Value popover (for example the value history chart). */
  /** Fantasy Sim: replaces the Value and Usage tiles (the sim shows neither the model's value nor a real usage feed). */
  simTiles?: { label: string; value: string; note: string }[] | null;
  valueChart?: React.ReactNode;
  /** Shown in the tap-the-Player-score popover (for example the model radar). */
  ovrChart?: React.ReactNode;
  /** Fantasy Sim: a letter-grade tile that REPLACES the Player score ring (no numeric rating in the sim). */
  gradeTile?: React.ReactNode;
  playerId: string;
  /** Photo id when it differs from playerId; null = no photo exists (initials). */
  avatarId?: string | null;
  tier?: string | null;
  /** Archetype pill text (resolvePlayerTier's semantic label); omit for
   * no tier. */
  tierLabel?: string | null;
  tierColor: string;
  name: string;
  position?: string | null;
  team?: string | null;
  age?: number | null;
  score?: number | null;
  /** 0-99 headline rating, null when the position pool is too thin to rank
   * against: the tile shows a dash, never a fabricated value. */
  overallRating: number | null;
  ringColor: string;
  usageTrend: UsageTrend | null;
  usageLoading?: boolean;
  /** Free: the server withheld the usage read (Pro); the empty tile says so instead of "No clear trend". */
  usageLocked?: boolean;
  /** Server-provided reason the Value tile is empty (e.g. "No market value yet"). */
  valueNote?: string | null;
  /** Overrides the VALUE caption (and explainer) when the number is not the real market value: Fantasy Sim passes "Trade value". */
  valueLabel?: string | null;
  /** Team bye week (null when unknown / free agent). */
  byeWeek?: number | null;
  /** True when the current NFL week is that bye. */
  onByeThisWeek?: boolean;
  /** Out/IR/doubtful: the bye stays secondary (pill only). */
  unavailable?: boolean;
  /** Beside the name (the injury chip). */
  nameAccessory?: React.ReactNode;
  /** ROOKIE badge from rookieBadge(bio); null for everyone else. */
  rookie?: { label: string; detail: string | null } | null;
  /** Big positional / overall rank line under the chips ("WR4  #12 overall"). */
  positionRank?: number | null;
  overallRank?: number | null;
  /** Whether the caller's Snapshot detail is currently shown. */
  expanded?: boolean;
  /** Supplying this turns the score tile into the expand toggle for the
   * Snapshot card; omit to keep it static. */
  onToggleExpand?: () => void;
  /** Peek sheet: 56px avatar, no archetype pill, the three tiles collapsed into one summary line (the full snap shows them). */
  compact?: boolean;
  children?: React.ReactNode;
  /** The hero's one InfoMark, inline directly after the player name. */
  info?: React.ReactNode;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const bye = byePills(byeWeek, onByeThisWeek);
  const rankLine = heroRankLine({ position, overallRank, positionRank });
  // Team colour is decoration only: a faint edge + corner glow, never text or status (lib/teamColors.ts).
  const teamTint = hasTeamColor(team) ? teamColor(team) : null;
  // One-line stand-in for the tiles at peek: "Score 64 · Value 60 · ▼ 22%" (the sim shows its own tiles' values only).
  const summary = (simTiles && simTiles.length > 0
    ? [...(gradeTile || overallRating == null ? [] : [`Score ${overallRating}`]), ...simTiles.map((t) => `${t.label} ${t.value}`)]
    : [
        overallRating != null ? `Score ${overallRating}` : null,
        score != null ? `${valueLabel ?? 'Value'} ${Math.round(score).toLocaleString()}` : null,
        usageTrend ? usageTrendSummary(usageTrend) : null,
      ].filter((b): b is string => b != null)
  ).join(' · ');

  const scoreTileBody = (
    <>
      {overallRating !== null ? (
        <OvrGauge rating={overallRating} size="md" color={ringColor} />
      ) : (
        <AppText style={[styles.tileValue, styles.tileValueEmpty]}>—</AppText>
      )}
      <View style={styles.captionRow}>
        <AppText style={styles.tileCaption}>{HERO_TILE_CAPTIONS.score}</AppText>
        {onToggleExpand && overallRating !== null ? (
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={10} color={colors.textTertiary} />
        ) : null}
      </View>
    </>
  );

  return (
    <View style={[styles.wrap, teamTint ? { borderTopWidth: 1.5, borderLeftWidth: 1.5, borderColor: teamTint, shadowColor: teamTint, shadowOpacity: 0.45, shadowRadius: 22, shadowOffset: { width: -8, height: -6 } } : null]} testID={teamTint ? 'player-hero-team-glow' : undefined}>
      <View style={styles.identityRow}>
        <View style={styles.avatarCol}>
          <View style={[styles.avatarGlow, { shadowColor: colors.accent, backgroundColor: colors.surfaceSolid }]}>
            <PlayerAvatar playerId={avatarId === undefined ? playerId : avatarId} size={compact ? 56 : HERO_PHOTO_SIZE} tier={tier} name={name} position={position} team={team} fallbackLabel={heroInitials(name)} />
          </View>
          {tierLabel && !compact ? (
            <View style={[styles.archetypePill, { borderColor: tierColor }]}>
              {tier ? <TierGems tier={tier} size={5} /> : <Ionicons name="person" size={11} color={tierColor} />}
              <AppText style={styles.archetypeText} numberOfLines={1}>
                {tierLabel}
              </AppText>
            </View>
          ) : null}
        </View>
        <View style={styles.infoCol}>
          <View style={styles.nameRow}>
            <PlayerName name={name} short style={styles.name} />
            {info}
            {nameAccessory}
          </View>
          <View style={styles.metaRow}>
            {position ? (
              <SymbolKeyTap id="position" label="Position">
                <PositionBadge position={position} size="md" />
              </SymbolKeyTap>
            ) : null}
            <View style={styles.metaPill}>
              {teamLogo ? <Image source={{ uri: teamLogo }} style={styles.teamLogo} contentFit="contain" accessibilityLabel="" /> : null}
              {teamTint ? <View style={{ width: 12, height: 12, borderRadius: 6, borderWidth: 1.5, borderColor: teamTint, backgroundColor: `${teamTint}55` }} accessibilityElementsHidden importantForAccessibility="no" /> : null}
              <AppText style={styles.metaPillText}>{team || (usageLoading ? '—' : 'FA')}</AppText>
              <AppText style={styles.metaPillDot}>•</AppText>
              <AppText style={styles.metaPillText}>{metaLine ?? `Age ${age ?? (usageLoading ? '—' : 'N/A')}`}</AppText>
              {bye.label ? (
                <>
                  <AppText style={styles.metaPillDot}>•</AppText>
                  <AppText style={styles.metaPillText} testID="pqv-bye-pill">{byeWeek != null ? byePillText(byeWeek, onByeThisWeek === true, unavailable) : bye.label}</AppText>
                </>
              ) : null}
            </View>
            {rookie ? <PlayerBadge kind="rookie" detail={rookie.detail} /> : null}
            {bye.thisWeek && !unavailable ? (
              <SymbolKeyTap id="bye" label="On bye">
                <ToneBadge label="On bye this week" color={colors.textTertiary} />
              </SymbolKeyTap>
            ) : null}
          </View>
          {compact && summary ? <AppText style={styles.peekSummary} numberOfLines={2} testID="pqv-peek-summary">{summary}</AppText> : null}
          {rookie?.detail && !compact ? <AppText style={styles.rookieLine}>Rookie · {rookie.detail}</AppText> : null}
        </View>
      </View>

      {compact ? null : <View style={styles.tilesRow}>
        {gradeTile ? (
          <View style={styles.tile}>{gradeTile}</View>
        ) : onToggleExpand && overallRating !== null ? (
          <PressableScale
            style={styles.tile}
            onPress={onToggleExpand}
            accessibilityRole="button"
            accessibilityLabel={`Player score ${overallRating}. ${expanded ? 'Hide' : 'Show'} value snapshot`}
          >
            {scoreTileBody}
          </PressableScale>
        ) : overallRating !== null ? (
          <TapForWhy metric="ovr" variant="tile" style={styles.tile} spoken={`Player score ${overallRating}`} chart={ovrChart} testID="pqv-ovr-why">
            {scoreTileBody}
          </TapForWhy>
        ) : (
          <View style={styles.tile}>{scoreTileBody}</View>
        )}
        {simTiles && simTiles.length > 0 ? (
          simTiles.map((t) => (
            <View key={t.label} style={styles.tile} testID="pqv-sim-tile">
              <AppText style={styles.tileValue} numberOfLines={1} adjustsFontSizeToFit>{t.value}</AppText>
              <AppText style={styles.tileCaption}>{t.label}</AppText>
              <AppText style={styles.tileNote}>{t.note}</AppText>
            </View>
          ))
        ) : (
          <>
        {score != null ? (
          <TapForWhy metric={valueLabel ? 'trade_value' : 'value'} variant="tile" style={styles.tile} spoken={`${valueLabel ?? 'Value'} ${Math.round(score).toLocaleString()}`} chart={valueChart} testID="pqv-value-why">
            <AppText style={styles.tileValue} numberOfLines={1} adjustsFontSizeToFit>
              {Math.round(score).toLocaleString()}
            </AppText>
            <AppText style={styles.tileCaption}>{valueLabel ?? HERO_TILE_CAPTIONS.value}</AppText>
          </TapForWhy>
        ) : (
          usageLoading ? (
            <View style={styles.tile}>
              <AppText style={[styles.tileValue, styles.tileValueEmpty]}>—</AppText>
              <AppText style={styles.tileCaption}>{valueLabel ?? HERO_TILE_CAPTIONS.value}</AppText>
            </View>
          ) : (
            <TapForWhy
              metric={valueLabel ? 'trade_value' : 'value'}
              variant="tile"
              style={styles.tile}
              spoken="Value, none yet"
              title="Why there is no value"
              extra={[valueNote || 'No market value yet', 'A player gets a value once the market prices him. Until then the tile stays empty rather than showing a made-up number.']}
              testID="pqv-value-empty"
            >
              <AppText style={[styles.tileValue, styles.tileValueEmpty]}>—</AppText>
              <AppText style={styles.tileCaption}>{valueLabel ?? HERO_TILE_CAPTIONS.value}</AppText>
              <AppText style={styles.tileNote}>{valueNote || 'No market value yet'}</AppText>
            </TapForWhy>
          )
        )}
        <UsageTile trend={usageTrend} loading={usageLoading} locked={usageLocked} />
          </>
        )}
      </View>}
      {!compact && rankLine ? <AppText style={styles.rankLine} testID="player-hero-rank">{rankLine}</AppText> : null}
      {children}
    </View>
  );
}

function UsageTile({ trend, loading, locked }: { trend: UsageTrend | null; loading: boolean; locked: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (!trend) {
    return (
      <View style={styles.tile}>
        <AppText style={[styles.tileValue, styles.tileValueEmpty]}>{loading ? '…' : '—'}</AppText>
        <AppText style={styles.tileCaption}>{HERO_TILE_CAPTIONS.usage}</AppText>
        {loading ? null : <AppText style={styles.tileNote}>{locked ? 'Pro' : 'No clear trend'}</AppText>}
      </View>
    );
  }
  const tone = usageTrendTone(trend);
  const tint = tone === 'positive' ? colors.success : tone === 'warning' ? colors.warning : colors.textSecondary;
  const background = tone === 'positive' ? colors.successMuted : tone === 'warning' ? colors.warningMuted : undefined;
  const magnitude = Math.abs(trend.trend_pct);
  const confidence = sentenceCase(trend.confidence_label);
  const lit = usageConfidenceBars(trend.confidence_label);
  return (
    <TapForWhy
      metric="usage_trend"
      variant="tile"
      style={[styles.tile, tone !== 'neutral' && { borderColor: tint, backgroundColor: background }]}
      spoken={`Usage ${trend.direction === 'up' ? 'up' : 'down'} ${magnitude}%, ${confidence.toLowerCase()}`}
      extra={trend.detail ? [trend.detail] : undefined}
      testID="pqv-usage-why"
    >
      <AppText style={[styles.tileValue, { color: tint }]} numberOfLines={1} adjustsFontSizeToFit>
        {trend.arrow} {magnitude}%
      </AppText>
      <AppText style={styles.tileCaption}>{HERO_TILE_CAPTIONS.usage}</AppText>
      <View style={[styles.tileDivider, { backgroundColor: tone === 'neutral' ? colors.border : tint }]} />
      <View style={styles.confidenceRow}>
        <View style={styles.signalBars}>
          {[0, 1, 2].map((index) => (
            <View
              key={index}
              style={[
                styles.signalBar,
                { height: 4 + index * 3, backgroundColor: tint, opacity: index < lit ? 1 : 0.3 },
              ]}
            />
          ))}
        </View>
        <AppText style={[styles.confidenceText, { color: tint }]} numberOfLines={2}>
          {confidence}
        </AppText>
      </View>
    </TapForWhy>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { marginBottom: spacing.lg, gap: spacing.md },
    identityRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.lg },
    rankLine: { fontSize: FS.caption, color: colors.textTertiary },
    avatarCol: { alignItems: 'center', gap: spacing.sm },
    // Soft accent glow around the headshot (concept); the tier prestige
    // ring itself stays PlayerAvatar's.
    // No border and no Android elevation: a bordered wrapper drew a second ring around the glow and elevation
    // paints a rectangular shadow box (coridian_: "you can see the border around the glow"). The solid fill is
    // hidden behind the opaque headshot and only gives the iOS shadow a circle to follow.
    avatarGlow: {
      borderRadius: 999,
      shadowOpacity: 0.45,
      shadowRadius: 14,
      shadowOffset: { width: 0, height: 0 },
    },
    archetypePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      maxWidth: 124,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      borderRadius: radii.pill,
      borderWidth: 1,
      backgroundColor: colors.backgroundElevated,
    },
    archetypeText: { flexShrink: 1, fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    peekSummary: { fontSize: FS.caption, fontWeight: '700', color: colors.textSecondary },
    infoCol: { flex: 1, alignItems: 'flex-start', gap: spacing.sm, paddingTop: spacing.xs },
    nameRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', gap: spacing.sm },
    name: { flexShrink: 1, fontSize: FS.display, fontWeight: '800', color: colors.textPrimary, lineHeight: 32, letterSpacing: -0.3 },
    rookieLine: { fontSize: FS.label, color: colors.textSecondary },
    metaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
    teamLogo: { width: 16, height: 16 },
    metaPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: 2,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.border,
    },
    metaPillText: { fontSize: FS.body, fontWeight: '600', color: colors.textSecondary },
    metaPillDot: { fontSize: FS.caption, color: colors.textTertiary },
    tilesRow: { flexDirection: 'row', gap: spacing.sm },
    tile: {
      flex: 1,
      minHeight: 96,
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.xs,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.backgroundElevated,
    },
    tileValue: { fontSize: FS.headline, fontWeight: '800', color: colors.textPrimary },
    tileValueEmpty: { color: colors.textTertiary },
    captionRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
    tileCaption: { fontSize: FS.caption, fontWeight: '600', color: colors.textTertiary },
    tileNote: { fontSize: FS.caption, color: colors.textTertiary },
    tileDivider: { alignSelf: 'stretch', height: StyleSheet.hairlineWidth, marginHorizontal: spacing.sm, opacity: 0.6 },
    confidenceRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: 2 },
    signalBars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
    signalBar: { width: 3, borderRadius: 1 },
    confidenceText: { flexShrink: 1, fontSize: FS.caption, fontWeight: '700', lineHeight: 14 },
  });
}
