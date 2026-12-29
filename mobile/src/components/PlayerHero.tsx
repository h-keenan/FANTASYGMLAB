import React, { useMemo } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import PressableScale from './PressableScale';
import { Ionicons } from '@expo/vector-icons';

import AppText from './AppText';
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
import { teamBlockColor } from '../lib/teamBlockColors';
import GlassCard from './GlassCard';
import { LinearGradient } from 'expo-linear-gradient';
import { withAlpha } from './ToneBadge';
import TierGems from './TierGems';
import { byePillText } from '../lib/playerAvailability';
import { sentenceCase, usageConfidenceBars, usageTrendSummary, usageTrendTone } from '../lib/usageTrendPresentation';
import { useTileStyles } from './StatTiles';
import { layout, radii, spacing, type ThemeColors, FS, fontWeights } from '../theme';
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
  reserveRight,
  children,
  info,
  metaLine = null,
  teamLogo = null,
  flat = false,
}: {
  /** No card: the header sits straight on its sheet and flows into the tab strip under it (the quick view). Player Detail keeps the card. */
  flat?: boolean;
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
  /** Room kept free on the right of the name row (the sheet's help mark and close button sit there). */
  reserveRight?: number;
  children?: React.ReactNode;
  /** The hero's one InfoMark, inline directly after the player name. */
  info?: React.ReactNode;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const bye = byePills(byeWeek, onByeThisWeek);
  const rankLine = heroRankLine({ position, overallRank, positionRank });
  // The header is the website's: photo, name, position tag, team and age on the shared card. The team colour is only a thin edge (an accent, never text or fill behind text).
  const block = teamBlockColor(team);
  const tileBase = useTileStyles();
  const idStyles = styles;
  const scoreTileBody = (
    <>
      <View style={headerSlot(tileBase)}>
        <AppText style={[idStyles.tileValue, overallRating === null ? idStyles.tileValueEmpty : { color: ringColor }]}>{overallRating ?? '—'}</AppText>
      </View>
      <View style={styles.captionRow}>
        <AppText style={idStyles.tileCaption}>{HERO_TILE_CAPTIONS.score}</AppText>
        {onToggleExpand && overallRating !== null ? (
          <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={10} color={colors.textTertiary} />
        ) : null}
      </View>
    </>
  );

  // The header's tiles are the compact size: less height than a screen's stat tiles, same grid and same baselines.
  const tile = { ...tileBase, valueSlot: headerSlot(tileBase) };
  const tileStyle = [tile.frame, { minHeight: 56, paddingVertical: spacing.sm }];
  const Shell = flat ? View : GlassCard;
  const shellProps = flat ? { style: styles.wrapFlat, testID: 'player-hero-flat' } : { padding: 'sm' as const, style: styles.wrap, testID: block ? 'player-hero-team-accent' : 'player-hero' };
  return (
    <Shell {...(shellProps as object)}>
      {block && !flat ? <LinearGradient pointerEvents="none" colors={[withAlpha(block, 0.2), withAlpha(block, 0)]} start={{ x: 0, y: 0 }} end={{ x: 0.85, y: 0.6 }} style={StyleSheet.absoluteFill} /> : null}
      <View style={styles.headerGrid}>
        <View style={styles.identityRow}>
          <PlayerAvatar playerId={avatarId === undefined ? playerId : avatarId} size={56} tier={tier} name={name} position={position} team={team} fallbackLabel={heroInitials(name)} />
          <View style={styles.infoCol}>
            <View style={[styles.nameRow, reserveRight ? { paddingRight: reserveRight } : null]}>
              <PlayerName name={name} short style={idStyles.name} />
              {nameAccessory}
            </View>
            <View style={styles.metaRow}>
              {position ? (
                <SymbolKeyTap id="position" label="Position">
                  <PositionBadge position={position} size="md" />
                </SymbolKeyTap>
              ) : null}
              {teamLogo ? <Image source={{ uri: teamLogo }} style={styles.teamLogo} contentFit="contain" accessibilityLabel="" /> : null}
              <AppText style={idStyles.metaPillText} numberOfLines={1}>
                {[team || (usageLoading ? '—' : 'FA'), metaLine ?? `Age ${age ?? (usageLoading ? '—' : 'N/A')}`, bye.label ? (byeWeek != null ? byePillText(byeWeek, onByeThisWeek === true, unavailable) : bye.label) : null].filter(Boolean).join(' · ')}
              </AppText>
              {rookie ? <PlayerBadge kind="rookie" detail={rookie.detail} /> : null}
              {bye.thisWeek && !unavailable ? (
                <SymbolKeyTap id="bye" label="On bye">
                  <ToneBadge label="On bye this week" color={colors.textTertiary} />
                </SymbolKeyTap>
              ) : null}
            </View>
            {tierLabel && !compact ? (
              <View style={styles.archetypePill}>
                {tier ? <TierGems tier={tier} size={5} /> : <Ionicons name="person" size={11} color={tierColor} />}
                <AppText style={idStyles.archetypeText} numberOfLines={1}>
                  {tierLabel}
                </AppText>
              </View>
            ) : null}
            {rookie?.detail && !compact ? <AppText style={idStyles.rookieLine}>Rookie · {rookie.detail}</AppText> : null}
          </View>
        </View>

        <View style={styles.tilesRow}>
          {gradeTile ? (
            <View style={tileStyle}>{gradeTile}</View>
          ) : onToggleExpand && overallRating !== null ? (
            <PressableScale
              style={tileStyle}
              onPress={onToggleExpand}
              accessibilityRole="button"
              accessibilityLabel={`Player score ${overallRating}. ${expanded ? 'Hide' : 'Show'} value snapshot`}
            >
              {scoreTileBody}
            </PressableScale>
          ) : overallRating !== null ? (
            <TapForWhy metric="ovr" variant="tile" style={tileStyle} spoken={`Player score ${overallRating}`} chart={ovrChart} testID="pqv-ovr-why">
              {scoreTileBody}
            </TapForWhy>
          ) : (
            <View style={tileStyle}>{scoreTileBody}</View>
          )}
          {simTiles && simTiles.length > 0 ? (
            simTiles.map((t) => (
              <View key={t.label} style={tileStyle} testID="pqv-sim-tile">
                <View style={tile.valueSlot}>
                  <AppText style={idStyles.tileValue} numberOfLines={1}>{t.value}</AppText>
                </View>
                <AppText style={idStyles.tileCaption}>{t.label}</AppText>
                {compact ? null : <AppText style={idStyles.tileNote}>{t.note}</AppText>}
              </View>
            ))
          ) : (
            <>
          {score != null ? (
            <TapForWhy metric={valueLabel ? 'trade_value' : 'value'} variant="tile" style={tileStyle} spoken={`${valueLabel ?? 'Value'} ${Math.round(score).toLocaleString()}`} chart={valueChart} testID="pqv-value-why">
              <View style={tile.valueSlot}>
                <AppText style={idStyles.tileValue} numberOfLines={1}>
                  {Math.round(score).toLocaleString()}
                </AppText>
              </View>
              <AppText style={idStyles.tileCaption}>{valueLabel ?? HERO_TILE_CAPTIONS.value}</AppText>
            </TapForWhy>
          ) : (
            usageLoading ? (
              <View style={tileStyle}>
                <View style={tile.valueSlot}><AppText style={[idStyles.tileValue, idStyles.tileValueEmpty]}>—</AppText></View>
                <AppText style={idStyles.tileCaption}>{valueLabel ?? HERO_TILE_CAPTIONS.value}</AppText>
              </View>
            ) : (
              <TapForWhy
                metric={valueLabel ? 'trade_value' : 'value'}
                variant="tile"
                style={tileStyle}
                spoken="Value, none yet"
                title="Why there is no value"
                extra={[valueNote || 'No market value yet', 'A player gets a value once the market prices him. Until then the tile stays empty rather than showing a made-up number.']}
                testID="pqv-value-empty"
              >
                <View style={tile.valueSlot}><AppText style={[idStyles.tileValue, idStyles.tileValueEmpty]}>—</AppText></View>
                <AppText style={idStyles.tileCaption}>{valueLabel ?? HERO_TILE_CAPTIONS.value}</AppText>
                {compact ? null : <AppText style={idStyles.tileNote}>{valueNote || 'No market value yet'}</AppText>}
              </TapForWhy>
            )
          )}
          <UsageTile trend={usageTrend} loading={usageLoading} locked={usageLocked} compact={compact} tileStyle={tileStyle} />
            </>
          )}
        </View>
      </View>
      {!compact && rankLine ? <AppText style={styles.rankLine} testID="player-hero-rank">{rankLine}</AppText> : null}
      {children ? <View style={styles.group}>{children}</View> : null}
    </Shell>
  );
}

/** The header's value slot: the shared tile slot at the compact height. EVERY tile in the header must use it. */
function headerSlot(base: ReturnType<typeof useTileStyles>) {
  return [base.valueSlot, { height: 28 }];
}

function UsageTile({ trend, loading, locked, compact, tileStyle }: { trend: UsageTrend | null; loading: boolean; locked: boolean; compact: boolean; tileStyle: StyleProp<ViewStyle> }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const tile = { valueSlot: headerSlot(useTileStyles()) };
  if (!trend) {
    return (
      <View style={tileStyle}>
        <View style={tile.valueSlot}><AppText style={[styles.tileValue, styles.tileValueEmpty]}>{loading ? '…' : '—'}</AppText></View>
        <AppText style={styles.tileCaption}>{HERO_TILE_CAPTIONS.usage}</AppText>
        {loading || compact ? null : <AppText style={styles.tileNote}>{locked ? 'Pro' : 'No clear trend'}</AppText>}
      </View>
    );
  }
  const tone = usageTrendTone(trend);
  const tint = tone === 'positive' ? colors.success : tone === 'warning' ? colors.warning : colors.textSecondary;
  const magnitude = Math.abs(trend.trend_pct);
  const confidence = sentenceCase(trend.confidence_label);
  const lit = usageConfidenceBars(trend.confidence_label);
  return (
    <TapForWhy
      metric="usage_trend"
      variant="tile"
      style={tileStyle}
      spoken={`Usage ${trend.direction === 'up' ? 'up' : 'down'} ${magnitude}%, ${confidence.toLowerCase()}`}
      extra={trend.detail ? [trend.detail] : undefined}
      testID="pqv-usage-why"
    >
      <View style={tile.valueSlot}>
        <AppText style={[styles.tileValue, { color: tint }]} numberOfLines={1}>
          {trend.arrow} {magnitude}%
        </AppText>
      </View>
      <AppText style={styles.tileCaption}>{HERO_TILE_CAPTIONS.usage}</AppText>
      {compact ? null : (
        <View style={styles.confidenceRow}>
          <View style={styles.signalBars}>
            {[0, 1, 2].map((index) => (
              <View key={index} style={[styles.signalBar, { height: 4 + index * 3, backgroundColor: tint, opacity: index < lit ? 1 : 0.3 }]} />
            ))}
          </View>
          <AppText style={[styles.confidenceText, { color: tint }]}>
            {confidence}
          </AppText>
        </View>
      )}
    </TapForWhy>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { gap: spacing.sm, overflow: 'hidden' },
    wrapFlat: { gap: spacing.sm },
    // One grid: photo, then name / facts / tier in one column, then the three equal tiles.
    headerGrid: { gap: spacing.sm },
    // Rank, depth chart and role: one group under one hairline.
    group: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm, rowGap: spacing.xs, paddingTop: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    identityRow: { flexDirection: 'row', alignItems: 'center', gap: layout.innerGap },
    rankLine: { fontSize: FS.caption, color: colors.textTertiary },
    archetypePill: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    archetypeText: { flexShrink: 1, fontSize: FS.bodySm, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    infoCol: { flex: 1, minWidth: 0, alignItems: 'flex-start', gap: spacing.xs },
    nameRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch', gap: spacing.sm },
    name: { flexShrink: 1, fontSize: FS.headline, lineHeight: 30, fontWeight: fontWeights.bold, color: colors.textPrimary, letterSpacing: -0.3 },
    rookieLine: { fontSize: FS.caption, color: colors.textSecondary },
    metaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
    teamLogo: { width: 16, height: 16 },
    metaPillText: { flexShrink: 1, fontSize: FS.bodySm, fontWeight: fontWeights.semibold, color: colors.textSecondary },
    tilesRow: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.sm },
    tileValue: { fontSize: FS.title, lineHeight: 26, fontWeight: fontWeights.bold, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    tileValueEmpty: { color: colors.textTertiary },
    captionRow: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 16 },
    tileCaption: { height: 16, fontSize: FS.caption, lineHeight: 16, color: colors.textSecondary },
    tileNote: { fontSize: FS.caption, lineHeight: 16, color: colors.textTertiary },
    confidenceRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    signalBars: { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
    signalBar: { width: 3, borderRadius: 1 },
    confidenceText: { flexShrink: 1, fontSize: FS.caption, fontWeight: fontWeights.bold, lineHeight: 16 },
  });
}
