import React, { useMemo } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';
import { Ionicons } from '@expo/vector-icons';
import Icon from './Icon';

import HeroCard from './HeroCard';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import { WAIVER_COPY, waiverHeroKicker, waiverHeroSub, waiverNeedTag, waiverWhyText } from '../lib/waiverHeroView';
import Button from './Button';
import CompactModule from './CompactModule';
import { abbreviatePlayerName } from '../lib/formatPlayerName';
import type { CompactPart } from '../lib/compactModule';
import AppText from './AppText';
import InfoMark from './InfoMark';
import { useExperienceCopy } from '../context/ExperienceLevelContext';
import MeterRow, { confidenceLevelFor } from './ConfidenceMeter';
import FAABGuidance from './FAABGuidance';
import OverallRatingBadge from './OverallRatingBadge';
import PlayerIdentityRow from './PlayerIdentityRow';
import { useThemeMode } from '../context/ThemeModeContext';
import type { WaiverPriorityAdd } from '../lib/api';
import { SuggestedDrop, SuggestedDropPair } from './SuggestedDrop';
import { acquisitionView, waiverReasonChips, waiverReasonLine } from '../lib/waiverChips';
import { faabDisplayText } from '../lib/faabDisplay';
import PositionBadge from './PositionBadge';
import { injuryTone } from '../lib/injuryDisplay';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import Money from './Money';
import { Collapse } from './Presence';
import { toneColor } from '../lib/verdictToneTheme';
import { SurfaceChipRow } from './SurfaceChips';
import { faabConfidenceHint, waiverContextChips } from '../lib/computedSurface';


/** Same risk-vs-watch split WaiversScreen has always used, just relocated
 * next to the card that now owns injury presentation — "Out"-caliber
 * statuses get the solid/urgent pill (via PlayerIdentityRow's `ruledOut`),
 * "Questionable"-caliber statuses get the quieter amber `watch` tone, and
 * everything else renders no pill at all. Exported so WaiversScreen's plain
 * (non-priority) free-agent rows share the exact same classification
 * instead of re-deriving it. */
export function waiverInjuryDisplay(status: string | null): { label: string | null; tone: 'risk' | 'watch'; ruledOut: boolean } {
  const normalized = (status ?? '').trim().toLowerCase();
  if (!normalized) return { label: null, tone: 'risk', ruledOut: false };
  const label = status ? status.charAt(0).toUpperCase() + status.slice(1) : null;
  // The shared injury tone map decides: danger is the solid "ruled out" pill,
  // warning the amber watch pill, everything else no pill.
  const tone = injuryTone(normalized);
  if (tone === 'danger') return { label, tone: 'risk', ruledOut: true };
  if (tone === 'warning') return { label, tone: 'watch', ruledOut: false };
  return { label: null, tone: 'risk', ruledOut: false };
}

export function waiverOpponentContext(player: {
  opponent: string | null;
  opponent_is_home: boolean | null;
  opportunity_label?: string | null;
}): string | null {
  if (player.opponent) return `${player.opponent_is_home ? 'vs' : '@'} ${player.opponent}`;
  return player.opportunity_label ?? null;
}

/** Color override for `waiverOpponentContext`'s string when it's actually
 * showing the opponent (never for the opportunity_label fallback) — tough
 * defense (bad matchup for this free agent's position) reads danger/red,
 * weak defense (good matchup) reads success/green, average/unranked stays
 * the row's normal muted context color. Exact same tier→color mapping
 * Player Detail's Schedule tab already uses for this identical signal
 * (PlayerDetailScreen's `defenseTierColor`) — this is a restrained color
 * change to the existing text, not a new badge. */
export function waiverOpponentContextColor(
  player: { opponent: string | null; opponent_defense_tier?: 'tough' | 'average' | 'weak' | null },
  colors: ThemeColors,
): string | undefined {
  if (!player.opponent) return undefined;
  if (player.opponent_defense_tier === 'tough') return colors.warning;
  if (player.opponent_defense_tier === 'weak') return colors.success;
  return undefined;
}

/** Sleeper's GLOBAL (cross-league, last-24h) trending-add label for a free
 * agent, or null when the player isn't on Sleeper's trending-add list right
 * now. Deliberately says "Sleeper"/"across Sleeper," never "in your league"
 * — this is a platform-wide add-velocity signal, not anything scoped to
 * this league (see api.ts's WaiverPlayer.sleeper_trending_add doc comment).
 * Shared by WaiversScreen's plain free-agent rows and this card's own
 * identity row so both read the exact same label off PlayerIdentityRow. */
export function waiverTrendingAddLabel(player: {
  sleeper_trending_add?: boolean;
  sleeper_trending_add_count?: number | null;
}): string | null {
  if (!player.sleeper_trending_add) return null;
  const count = player.sleeper_trending_add_count;
  return count ? `Trending on Sleeper +${count.toLocaleString()}` : 'Trending on Sleeper';
}

// Concept-image fidelity: the concept shows a small colored classification
// pill (its mock copy: "IMPACT"/"STARTER") next to every recommendation's
// value number, including the secondary/compact rows below the top target.
// This app has no IMPACT/STARTER classification — waiver_recommendation_label
// in modules/waivers_ui.py only ever returns "Add"/"Stash"/"Watch" with tones
// "opportunity"/"information"/"neutral" — so the compact row below renders
// that real, already-fetched field/tone instead of inventing the mock's
// literal copy. (The primary/top-target card already surfaces this same
// field as its amber actionRow headline above, so it's deliberately not
// re-shown as a second pill there — that would just be the same
// classification said twice on the one card meant to say the least, loudest.)
// Tone -> color follows the Magna Carta semantic map: amber for
// "opportunity" (Section 3's "FAAB/acquisition context" bucket — a distinct
// use of amber from FAABGuidance's own dollar figure below, which is
// deliberately green per coridian_'s 2026-09-23 complaint that a bid read as
// a caution flag; this pill is the row's *action classification*, not the
// bid amount), cyan for "information" (analytical/GM-intelligence, e.g.
// "Stash"), and neutral slate as the fallback (e.g. "Watch").
function recommendationToneColor(tone: string, colors: ThemeColors): string {
  if (tone === 'opportunity') return colors.accent;
  if (tone === 'information') return colors.accent;
  return colors.textSecondary;
}

function RecommendationPill({ label, tone }: { label: string | null; tone: string | null }) {
  const { colors } = useThemeMode();
  if (!label) return null;
  const color = recommendationToneColor(tone ?? 'neutral', colors);
  return (
    <View style={[pillStyles.badge, { backgroundColor: `${color}26`, borderColor: `${color}70` }]}>
      <AppText style={[pillStyles.text, { color }]} numberOfLines={1}>
        {label}
      </AppText>
    </View>
  );
}

const pillStyles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    borderRadius: radii.pill,
    borderWidth: 1,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 1,
  },
  text: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.3, textTransform: 'uppercase' },
});

/** Up to two reason chips from real, already-computed signals only
 * (lib/waiverChips.ts); renders nothing when none apply. */
function ReasonChips({ player }: { player: WaiverPriorityAdd }) {
  const { colors } = useThemeMode();
  const chips = waiverReasonChips(player);
  if (chips.length === 0) return null;
  return (
    <View style={chipStyles.row}>
      {chips.map((chip) => (
        <View key={chip} style={[chipStyles.chip, { borderColor: `${colors.accent}70`, backgroundColor: `${colors.accent}1A` }]}>
          <AppText style={[chipStyles.text, { color: colors.accent }]}>
            {chip}
          </AppText>
        </View>
      ))}
    </View>
  );
}

/** Display-only role flag chip (modules/usage_trends.py); never feeds the score, rank or bid. */
function UsageFlagChip({ player }: { player: WaiverPriorityAdd }) {
  const { colors } = useThemeMode();
  const flag = player.usage_flag;
  if (!flag) return null;
  const tint = flag.tone === 'positive' ? colors.success : toneColor(colors, 'negative');
  return (
    <View style={chipStyles.row}>
      <View style={[chipStyles.chip, { borderColor: `${tint}70`, backgroundColor: `${tint}1A` }]}>
        <AppText style={[chipStyles.text, { color: tint }]}>
          {flag.label}
        </AppText>
      </View>
    </View>
  );
}

const chipStyles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  chip: { borderRadius: radii.pill, borderWidth: 1, paddingHorizontal: spacing.sm, paddingVertical: 2, flexShrink: 1 },
  text: { fontSize: FS.caption, fontWeight: '700' },
});

/**
 * Canonical waiver recommendation card — backs both the single "Top Waiver
 * Target" (variant="primary": full glowing AnimatedCard, the loudest thing
 * on the screen) and every subsequent Priority Add (variant="compact": a
 * plain dense row meant to sit inside one shared surface with other compact
 * rows, separated by `showDivider`, so a run of recommendations doesn't
 * repeat a bordered card per player). Both variants share identical data
 * plumbing (identity, value, injury, FAAB, Full Breakdown) so they can never
 * drift apart on what a recommendation actually shows.
 */
export default function WaiverRecommendationCard({
  player,
  onPress,
  variant = 'compact',
  showDivider = false,
  rank,
  open = false,
  onToggle,
  sharedDropId = null,
  addNowUrl = null,
}: {
  /** The league's Sleeper link, where a free agent is added (no per-player add link is documented); null hides "Add now". */
  addNowUrl?: string | null;
  player: WaiverPriorityAdd;
  onPress: () => void;
  variant?: 'primary' | 'compact';
  showDivider?: boolean;
  /** Position in the recommendation list (compact rows: 2, 3, ...). */
  rank?: number;
  /** Compact rows expand in place: the whole row is the control (no chevron). */
  open?: boolean;
  onToggle?: () => void;
  /** The drop player the whole list shares (shown once above the list); a row only names its cut when it differs. */
  sharedDropId?: string | null;
}) {
  const { colors } = useThemeMode();
  const copy = useExperienceCopy();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const injury = waiverInjuryDisplay(player.injury_status);
  const contextLine = player.injury_replacement_fit ? player.injury_replacement_note : waiverOpponentContext(player);
  const contextLineColor = player.injury_replacement_fit ? undefined : waiverOpponentContextColor(player, colors);
  const isPrimary = variant === 'primary';
  const heroBid = faabDisplayText(player.faab, player.acquisition);
  const heroWhy = waiverWhyText(player);

  const identity = (
    <PlayerIdentityRow
      playerId={player.player_id}
      name={player.name}
      position={player.position}
      team={player.team}
      tier={player.tier}
      injuryLabel={injury.label}
      injuryTone={injury.tone}
      ruledOut={injury.ruledOut}
      contextLine={contextLine}
      contextLineColor={contextLineColor}
      trendingAddLabel={waiverTrendingAddLabel(player)}
      slot={rank != null ? String(rank) : undefined}
      nonInteractive="The identity sits inside the card or row press target that already opens or expands the recommendation"
      showDivider={false}
    />
  );

  const acquisition = acquisitionView(player);
  const addNow = acquisition.addNow && addNowUrl ? addNowUrl : null;
  const addNowButton = addNow ? (
    <Button
      label="Add now in Sleeper"
      onPress={() => void Linking.openURL(addNow)}
    />
  ) : null;

  const contextChips = waiverContextChips(player, waiverReasonChips(player, 6));
  const confidenceHint = faabConfidenceHint(player.faab);
  const moveParts: CompactPart[] = [
    { key: 'move', text: player.drop_suggestion?.drop ? `Add ${abbreviatePlayerName(player.name)}, drop ${abbreviatePlayerName(player.drop_suggestion.drop.name)}` : 'Roster move and reasoning', strong: true },
  ];

  if (isPrimary) {
    return (
      <View style={styles.primaryStack}>
      <HeroCard
        enterScope="waivers"
        kicker={waiverHeroKicker(player.steal_available)}
        title={abbreviatePlayerName(player.name) || 'Unknown player'}
        subtitle={waiverHeroSub(player)}
        leading={<PlayerAvatarSlot player={{ id: player.player_id, name: player.name || 'Unknown player', position: player.position, team: player.team, tier: player.tier }} tier="sheet" />}
        tag={waiverNeedTag(player) ?? undefined}
        stats={[{ value: heroBid.primary, label: heroBid.isBid ? WAIVER_COPY.suggestedBid : heroBid.secondary, money: heroBid.isBid }]}
        primaryLabel={addNowButton ? undefined : WAIVER_COPY.reviewAdd}
        onPrimary={onPress}
      >
        {heroWhy ? (
          <Money style={styles.heroWhy} testID={heroWhy === player.recommendation_reason ? 'waiver-fit-reason' : 'waiver-hero-why'}>
            {heroWhy}
          </Money>
        ) : null}
        {player.drop_suggestion ? <SuggestedDropPair suggestion={player.drop_suggestion} showAdd={false} /> : null}
        <ReasonChips player={player} />
        <SurfaceChipRow chips={contextChips} testID="waiver-context-chips" />
        <UsageFlagChip player={player} />
        <View style={styles.metricsRow}>
          <View style={styles.scoreBlock}>
            <AppText style={styles.scoreNumberPrimary}>{player.score != null ? Math.round(player.score) : '—'}</AppText>
            <AppText style={styles.scoreLabel}>Value</AppText>
          </View>
          <OverallRatingBadge rating={player.overall_rating} positionRank={player.position_rank} size="md" />
        </View>
        <InfoMark
          label="this waiver target"
          beginnerOnly
          lines={[
            copy.help('waiverValue'),
            copy.help('faab'),
            player.confidence_label ? copy.help('waiverConfidence') : null,
          ]}
        />
        {addNowButton}
        {addNowButton ? <Button label={WAIVER_COPY.reviewAdd} variant="secondary" onPress={onPress} /> : null}
      </HeroCard>
        <CompactModule id="waivers.top.detail" title="Why and roster move" icon="moves" tone="success" value={player.confidence_label} parts={moveParts}>
        <SurfaceChipRow chips={contextChips} only="hidden" testID="waiver-context-more" />
        {confidenceHint ? (
          <AppText style={styles.faabWhy} testID="faab-low-confidence">
            {confidenceHint}
          </AppText>
        ) : null}
        {/* Evidence-backed "why" for the bid (or the claim guidance in
            non-FAAB leagues) — modules/faab.py FaabGuidance.why. */}
        {/* The hero already shows the bid's why (or the fit reason when there is no bid why) in full. */}
        {player.recommendation_reason && heroWhy !== player.recommendation_reason ? (
          <AppText style={styles.faabWhy} testID="waiver-fit-reason">
            <AppText style={{ fontWeight: '700' }}>Fit: </AppText>
            {player.recommendation_reason}
          </AppText>
        ) : null}
        {/* Display-only role flag (modules/usage_trends.py): never feeds the
            score, rank or bid. Same copy as web's Top Waiver Target card. */}
        {player.usage_flag ? (
          <AppText style={styles.faabWhy}>
            <AppText style={{ fontWeight: '700', color: player.usage_flag.tone === 'positive' ? colors.success : toneColor(colors, 'negative') }}>
              {player.usage_flag.label}:{' '}
            </AppText>
            {player.usage_flag.explanation}
          </AppText>
        ) : null}
        {/* Beginner-only explanations (lib/experienceCopy.ts); nothing renders
            for advanced/unset accounts. Primary card only, so the compact
            rows below stay as dense as before. */}
        {player.drop_suggestion ? <SuggestedDrop suggestion={player.drop_suggestion} /> : null}
        {/* Real need-fit/standout-value confidence for this recommendation
            (modules.waivers_ui.waiver_confidence_label) — the same signals
            that ranked it into Priority Adds, shown with the exact same
            segmented-meter pattern Trade Hub's own confidence display uses. */}
        <View style={styles.confidenceRow}>
          {player.confidence_label ? (
            <View style={styles.confidenceMeter}>
              <MeterRow
                label="CONFIDENCE"
                value={player.confidence_label}
                level={confidenceLevelFor(player.confidence_label)}
                color={colors.accent}
              />
            </View>
          ) : (
            <View style={styles.confidenceMeter} />
          )}
        </View>
        </CompactModule>
      </View>
    );
  }

  const { isBid, primary, secondary } = faabDisplayText(player.faab, player.acquisition);
  const chips = waiverReasonChips(player, 6);
  const reasonLine = waiverReasonLine(player);
  const flag = player.usage_flag;
  const ownDrop = player.drop_suggestion?.drop ?? null;
  const pill = (key: string, label: string, tint: string, icon: 'flash' | 'trending-up' | 'trending-down') => (
    <View key={key} style={[chipStyles.chip, compactChip.chip, { backgroundColor: `${tint}1F` }]} testID="waiver-reason">
      <Ionicons name={icon} size={10} color={tint} />
      <AppText style={[chipStyles.text, { color: tint }]}>
        {label}
      </AppText>
    </View>
  );
  // Row anatomy (module templates): name/position/team + ONE compact bid at the right; reasons as one line of icon pills;
  // the row itself expands (no chevron). The value, ring, bid context, why and roster move live in the expanded body.
  return (
    <View style={[styles.compactRow, showDivider && styles.compactDivider]} testID="waiver-rec-row">
      <PressableScale
        style={styles.compactPress}
        onPress={onToggle ?? onPress}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${player.name ?? 'Player'}, bid ${primary} ${secondary}, ${open ? 'hide' : 'show'} details`}
      >
        <View style={styles.compactTop}>
          <View style={styles.compactIdentity}>{identity}</View>
          <View style={styles.bidChip}>
            <Money all={isBid} style={[styles.compactBid, !isBid && { color: colors.textSecondary }]} numberOfLines={1} testID="waiver-bid">
              {primary}
            </Money>
          </View>
        </View>
        {player.drop_suggestion ? <SuggestedDropPair suggestion={player.drop_suggestion} showAdd={false} /> : null}
        {reasonLine.line || contextChips.length > 0 ? (
          <View style={chipStyles.row}>
            {reasonLine.line
              ? flag && reasonLine.line === flag.label
                ? pill('line', reasonLine.line, flag.tone === 'positive' ? colors.success : toneColor(colors, 'negative'), flag.tone === 'positive' ? 'trending-up' : 'trending-down')
                : pill('line', reasonLine.line, colors.accent, 'flash')
              : null}
            {reasonLine.line && reasonLine.more > 0 ? <AppText style={styles.moreText}>{`+${reasonLine.more} more`}</AppText> : null}
            <SurfaceChipRow chips={contextChips} inline />
          </View>
        ) : null}
      </PressableScale>
      <Collapse open={open}>
        <View style={styles.compactDetails} testID="waiver-rec-details">
          <SurfaceChipRow chips={contextChips} only="hidden" testID="waiver-context-more" />
          {confidenceHint ? (
            <AppText style={styles.faabWhy} testID="faab-low-confidence">
              {confidenceHint}
            </AppText>
          ) : null}
          <View style={chipStyles.row}>
            {chips.map((chip) => pill(`d-${chip}`, chip, colors.accent, 'flash'))}
            {flag ? pill('d-flag', flag.label, flag.tone === 'positive' ? colors.success : toneColor(colors, 'negative'), flag.tone === 'positive' ? 'trending-up' : 'trending-down') : null}
          </View>
          <View style={styles.compactMetaRow}>
            <View style={styles.scoreBlock}>
              <AppText style={styles.scoreLabel}>VALUE</AppText>
              <AppText style={styles.scoreNumberCompact}>{player.score != null ? Math.round(player.score) : '—'}</AppText>
            </View>
            <OverallRatingBadge rating={player.overall_rating} positionRank={player.position_rank} />
            <View style={styles.metricsDivider} />
            <View style={styles.compactSpacer}>
              <FAABGuidance faab={player.faab} acquisition={player.acquisition} size="compact" />
            </View>
          </View>
          {player.recommendation_reason ? (
            <AppText style={styles.faabWhy} testID="waiver-fit-reason">
              <AppText style={{ fontWeight: '700' }}>Fit: </AppText>
              {player.recommendation_reason}
            </AppText>
          ) : null}
          {acquisition.reason ? (
            <AppText style={styles.faabWhy} testID="waiver-acquisition-reason">
              <AppText style={{ fontWeight: '700' }}>Availability: </AppText>
              {acquisition.reason}
            </AppText>
          ) : null}
          {player.faab?.why ? <Money style={styles.faabWhy}>{player.faab.why}</Money> : null}
          {flag ? (
            <AppText style={styles.faabWhy}>
              <AppText style={{ fontWeight: '700', color: flag.tone === 'positive' ? colors.success : toneColor(colors, 'negative') }}>{flag.label}: </AppText>
              {flag.explanation}
            </AppText>
          ) : null}
          {player.drop_suggestion && !(sharedDropId != null && ownDrop?.player_id === sharedDropId) ? <SuggestedDrop suggestion={player.drop_suggestion} bare /> : null}
          {addNowButton}
          <PressableScale
            style={styles.detailsButton}
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={`View details for ${player.name ?? 'player'}`}
          >
            <AppText style={styles.detailsButtonText}>Player details</AppText>
            <Icon name="arrow-right" size="sm" color={colors.accent} />
          </PressableScale>
        </View>
      </Collapse>
    </View>
  );
}

const compactChip = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 0, paddingVertical: 1 },
});

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    primaryStack: { gap: spacing.md },
    metricsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingTop: spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
    confidenceRow: { marginTop: spacing.sm, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    confidenceMeter: { flex: 1, minWidth: 0 },
    detailsButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 36,
      paddingHorizontal: spacing.md,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.accent,
    },
    detailsButtonText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
    heroWhy: { fontSize: FS.body, lineHeight: 22, color: colors.textSecondary },
    faabWhy: { marginTop: spacing.sm, fontSize: FS.label, lineHeight: 18, color: colors.textSecondary },
    scoreBlock: { alignItems: 'flex-start', gap: 1 },
    scoreNumberPrimary: { fontSize: FS.headline, fontWeight: '800', color: colors.accent },
    scoreNumberCompact: { fontSize: FS.titleSm, fontWeight: '700', color: colors.accent },
    scoreLabel: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary, letterSpacing: 0.5 },
    metricsDivider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: colors.border },
    breakdownRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: 2,
      marginTop: spacing.sm,
    },
    breakdownText: { fontSize: FS.label, fontWeight: '700', color: colors.accentSoft },
    compactRow: {
      paddingVertical: spacing.md,
      gap: spacing.sm,
    },
    compactPress: { gap: spacing.sm },
    compactMetaRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radii.md,
      backgroundColor: colors.backgroundElevated,
    },
    compactTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    compactBid: { fontSize: FS.bodySm, fontWeight: '800' },
    bidChip: { borderRadius: radii.pill, backgroundColor: colors.backgroundElevated, paddingHorizontal: spacing.sm, paddingVertical: 2 },
    moreText: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary },
    compactDetails: { gap: spacing.sm, paddingBottom: spacing.sm },
    compactSpacer: { flex: 1, alignItems: 'flex-end' },
    compactDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    compactIdentity: { flex: 1, minWidth: 0 },
    // A bare chevron read as an unlabeled affordance — the concept image
    // and the redesign brief (§7: "Preserve the current Full Breakdown
    // functionality... treat it as a secondary detail action rather than a
    // giant pill") both call for this to stay visible but lightweight on
    // every priority row, not just the top target's own labeled row above.
    // Plain text + a small chevron (not a filled pill, unlike the primary
    // card's more prominent breakdownRow) keeps it a quiet, secondary
    // control per that instruction.
    //
    // Recommendation-clarity audit (product-owner ask, this pass): this was
    // previously colors.textTertiary at 10px — the same muted gray as
    // disabled/metadata text elsewhere in the app, which read as inert
    // rather than as "here is the real, working action for this
    // recommendation." Waivers has no in-app claim/add button (see
    // ScreenInfoNote below), so this chevron+label genuinely *is* the
    // action affordance for every secondary Priority Add — it needed to be
    // legible as one. Recolored to accentSoft (the same interactive-affordance
    // tone the primary card's own breakdownRow already uses) without
    // changing size/weight/shape, so it stays a quiet secondary control,
    // just no longer indistinguishable from static metadata.
  });
}
