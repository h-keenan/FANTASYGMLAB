import React, { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import Icon from './Icon';

import AppText from './AppText';
import TradeCard, { type TradeCardAsset, type TradeListItem } from './TradeCard';
import { TRADE_CARD, tradeQuietLine } from '../lib/tradeCard';
import { tradeFullRationale } from '../lib/tradeHeroView';
import InfoMark from './InfoMark';
import MeterRow from './ConfidenceMeter';
import ManagerTendenciesChips from './ManagerTendenciesChips';
import TeamNameLink from './TeamNameLink';
import Button from './Button';
import ToneBadge from './ToneBadge';
import IdeaPosture from './IdeaPosture';
import { RosterOverflowNote } from './SuggestedDrop';
import TradeSharePreviewModal from './TradeSharePreviewModal';
import TradeOddsEffect, { type OddsAsset } from './TradeOddsEffect';
import { SheetModal, SheetScrollView, SwipeDismissCard } from './SwipeDismissSheet';
import { useExperienceCopy } from '../context/ExperienceLevelContext';
import { useDensity } from '../context/DensityContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { useValuationLens } from '../context/ValuationLensContext';
import { shareAssetsToPicks } from '../lib/tradeShareAssets';
import { partnerFitLine, pickCompactLabel, pickProjectionLine } from '../lib/tradeIdeaPick';
import type { DraftPickAsset, PresentationAsset, RankedPlayer, TradeIdea, TradeVerdict } from '../lib/api';
import { radii, spacing, type ThemeColors, scrim, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import { TapOutside } from './PopupBackdrop';

type TradeHubNavigation = NativeStackNavigationProp<RootStackParamList>;

// PlayerDetail's route param still expects the /rankings RankedPlayer shape;
// Trade Hub only ever has the idea's own lean PresentationAsset, and
// PlayerDetail fetches the real overall/position rank itself on mount, so
// those two fields are just placeholders here.
function assetToRankedPlayer(asset: PresentationAsset): RankedPlayer {
  return {
    player_id: asset.player_id ?? '',
    name: asset.name ?? null,
    position: asset.position ?? null,
    team: asset.team ?? null,
    age: asset.age ?? null,
    status: null,
    injury_status: asset.injury_status ?? null,
    tier: asset.tier ?? null,
    score: asset.score ?? null,
    overall_rank: null,
    position_rank: null,
    rank_unavailable_reason: null,
    opportunity_label: asset.role ?? null,
  };
}

/** Trade Hub's AI-generated pick assets are the same PresentationAsset shape
 * Trade Analyzer's asset picker and Draft Center already turn into a tappable
 * PickDetail — they were just missing the identity/valuation fields until
 * modules/compact_fantasy_assets.py's presentation_asset() started including
 * them (pick_id, owner/original roster ids, the full multiplier breakdown).
 * PickDetailScreen degrades gracefully when the multiplier fields are absent
 * (its own `hasBreakdown` check), so a partial asset still renders fine. */
function assetToDraftPick(asset: PresentationAsset): DraftPickAsset {
  return {
    pick_id: asset.pick_id ?? '',
    label: asset.label ?? null,
    score: asset.score ?? null,
    season: asset.season ? Number(asset.season) : null,
    round: asset.round ? Number(asset.round) : null,
    original_roster_id: asset.original_roster_id ?? '',
    owner_roster_id: asset.owner_roster_id ?? '',
    original_team_name: asset.original_team_name ?? null,
    owner_team_name: asset.owner_team_name ?? null,
    pick_tier: asset.pick_tier ?? null,
    projected_pick_range: asset.projected_range ?? null,
    tier_bucket: asset.tier_bucket ?? null,
    base_score: asset.base_score ?? null,
    years_out: asset.years_out ?? null,
    future_discount: asset.future_discount ?? null,
    team_modifier: asset.team_modifier ?? null,
    format_multiplier: asset.format_multiplier ?? null,
    class_strength_multiplier: asset.class_strength_multiplier ?? null,
    prospect_strength_multiplier: asset.prospect_strength_multiplier ?? null,
    slot_percentile: asset.slot_percentile ?? null,
    projected_slot_percentile: asset.projected_slot_percentile ?? null,
    early_probability: asset.early_probability ?? null,
    mid_probability: asset.mid_probability ?? null,
    late_probability: asset.late_probability ?? null,
    projection_confidence: asset.projection_confidence ?? null,
    projection_source: asset.projection_source ?? null,
    is_current_year_pick: asset.is_current_year_pick ?? null,
  };
}

/** Trade Hub ideas don't carry a full RankedPlayer or TradeVerdict — both
 * are adapted here from the idea's own fields so the same share PNG
 * (built for Trade Analyzer's single-trade evaluation) can render a Trade
 * Hub idea too, without reshaping either shared component's contract. */
export function shareAssetsToPlayers(assets: PresentationAsset[]): RankedPlayer[] {
  return assets
    .filter((asset) => asset.asset_type !== 'pick')
    .map((asset) => ({
      player_id: asset.player_id ?? '',
      name: asset.name ?? null,
      position: asset.position ?? null,
      team: asset.team ?? null,
      age: null,
      status: null,
      injury_status: null,
      tier: null,
      // Was hardcoded null — harmless for the share PNG (it doesn't render
      // a score), but it silently meant Trade Hub-originated shares could
      // never carry a Trade Outcomes baseline value_score (see
      // TradeSharePreviewModal.recordShare), unlike Trade Analyzer's own
      // sendIds/receiveIds which already carry a real score. The idea's own
      // score is already computed under the same lens the idea was
      // generated with, so this is just passing existing data through.
      score: asset.score ?? null,
      overall_rank: null,
      position_rank: null,
      rank_unavailable_reason: null,
      opportunity_label: asset.role ?? null,
    }));
}

export function ideaToShareVerdict(idea: TradeIdea): TradeVerdict {
  const gain = idea.trade_gain;
  return {
    band: idea.market_realism_label || 'Trade Hub idea',
    // Always 'idea'/'IDEA' — this is a suggestion nobody has proposed or
    // acted on, not a real accept/decline verdict (coridian_: "it should
    // never say trade declined or trade accepted on the share sheet").
    // The value-change number below still colors green/red by sign.
    ui_verdict: 'IDEA',
    confidence: idea.confidence_label || 'Low',
    rationale: idea.rationale,
    value_summary: `${gain > 0 ? '+' : ''}${gain} value vs ${idea.partner_team_name}`,
    roster_summary: idea.rationale,
    strategy_summary: idea.reasoning_tags.join(', ') || 'Generated by Trade Hub',
    risk_summary: `${idea.confidence_label || 'Low'} confidence · ${idea.market_realism_label || 'Thin'} market fit`,
    counter_guidance: '',
    fit_total: 0,
    value_delta: gain,
    tone: 'idea',
  };
}


const REALISM_LEVELS: Record<string, number> = { realistic: 3, plausible: 2, thin: 1 };

// modules/trade_hub_ui.py's trade_hub_display_section() taxonomy — mapped
// to the app's existing semantic palette (not a new color per category)
// so a scan down the Trade Hub feed reads as distinct idea types instead
// of one flat gray/blue-gray repeated on every card ("two-tone bluish
// gray... does not look good").
function categoryColors(colors: ThemeColors): Record<string, string> {
  return {
    'Headline Recommendation': colors.accent,
    'Health Relief': colors.danger,
    'Draft Capital': colors.accent,
    'Age Optimization': colors.violet,
    Rebuild: colors.violet,
    Contender: colors.success,
    'Need-Based': colors.accentSoft,
    'High Confidence': colors.success,
  };
}

function categoryColor(category: string, colors: ThemeColors): string {
  return categoryColors(colors)[category] ?? colors.textSecondary;
}

// Semantic-color fix (recommendation-clarity audit, this pass): `sell_high`
// previously rendered in `colors.danger` (red). Per UI_MAGNA_CARTA.md §3,
// red is reserved app-wide for "injury, urgent risk, negative value, serious
// concern, unavailable/out states" — a Sell High tag is the opposite of
// that: it flags a *positive* strategic opportunity (this asset is
// appreciating, move it now), the same family as Buy Low. Coloring it red
// made a good-news recommendation look like a warning at a glance, directly
// undercutting "is it obvious what this recommendation is suggesting."
// `high_impact` moves from amber to cyan (primary GM-intelligence emphasis,
// matching the brief's "cyan = primary GM recommendation/intelligence") so
// it no longer collides with Sell High's new amber ("strategic
// opportunity/moderate caution," the same bucket Draft Capital already
// uses for a timing-sensitive move). Buy Low is unchanged — green already
// matched the spec. No underlying impact_tag/category values changed, only
// their display colors.
export type ImpactTagKey = 'high_impact' | 'buy_low' | 'sell_high';

export function impactTagConfig(
  colors: ThemeColors,
): Record<string, { label: string; icon: keyof typeof Ionicons.glyphMap; color: string }> {
  return {
    high_impact: { label: 'High Impact', icon: 'flash', color: colors.accent },
    buy_low: { label: 'Buy Low', icon: 'trending-down', color: colors.success },
    sell_high: { label: 'Sell High', icon: 'trending-up', color: colors.accent },
  };
}



/**
 * The card shows the rationale in full (no line clamp); this sheet adds the odds effect next to the same text,
 * following the backdrop-Pressable shell RecapTradeDetailModal.tsx uses.
 */
function RationaleDetailModal({
  visible,
  onClose,
  partnerTeamName,
  rationale,
  leagueId,
  send,
  receive,
}: {
  visible: boolean;
  onClose: () => void;
  partnerTeamName: string;
  rationale: string;
  leagueId: string;
  send: OddsAsset[];
  receive: OddsAsset[];
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <SheetModal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TapOutside style={styles.rationaleBackdrop} onPress={onClose}>
        <SwipeDismissCard style={styles.rationaleSheet} onDismiss={onClose}>
          <View style={styles.rationaleSheetHeader}>
            <AppText style={styles.rationaleSheetTitle} numberOfLines={1}>
              Why this works
            </AppText>
            <PressableScale onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
              <Icon name="close" size="md" color={colors.textSecondary} />
            </PressableScale>
          </View>
          <AppText style={styles.rationaleSheetPartner} numberOfLines={1}>
            vs. {partnerTeamName}
          </AppText>
          <SheetScrollView style={styles.rationaleSheetBody}>
            <AppText style={styles.rationaleSheetText}>{rationale}</AppText>
            {visible ? <TradeOddsEffect leagueId={leagueId} send={send} receive={receive} /> : null}
          </SheetScrollView>
        </SwipeDismissCard>
      </TapOutside>
    </SheetModal>
  );
}

export default function TradeIdeaCard({
  idea,
  leagueId,
  leagueName,
  navigation,
  bare = false,
  defaultOpen = false,
}: {
  idea: TradeIdea;
  leagueId: string;
  leagueName: string;
  navigation: TradeHubNavigation;
  /** No glass surface of its own: the card sits inside a list row that was opened. */
  bare?: boolean;
  /** Opened from a GM Plan idea about this one: the details start open. */
  defaultOpen?: boolean;
}) {
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { showExplanations } = useDensity();
  const copy = useExperienceCopy();
  const realismLevel = REALISM_LEVELS[idea.market_realism_label?.toLowerCase()] ?? 1;
  const [shareOpen, setShareOpen] = useState(false);
  // Recorded alongside the share so the quiet Trade Outcomes result sweep
  // can re-value these same players under the same lens later.
  const { lens } = useValuationLens(leagueId);
  const [rationaleOpen, setRationaleOpen] = useState(false);
  const openPlayer = (asset: PresentationAsset) =>
    openQuickView(assetToRankedPlayer(asset), { leagueId, leagueName });
  const openPick = (asset: PresentationAsset) =>
    navigation.navigate('PickDetail', { pick: assetToDraftPick(asset), leagueId, leagueName });

  // One "?" per card (beginner-only): the tag, balance, confidence and acceptance explanations merged.
  const ideaHelpLines = [
    copy.impactTagHelp(idea.impact_tag),
    copy.help('ideaBalance'),
    copy.help('ideaConfidence') && `Confidence: ${copy.help('ideaConfidence')}`,
    copy.help('ideaRealism') && `Partner acceptance: ${copy.help('ideaRealism')}`,
  ].filter((line): line is string => Boolean(line));

  const categoryAccent = categoryColor(idea.category, colors);
  const impactConfig = impactTagConfig(colors)[idea.impact_tag];

  const landedTargetNames = (idea.landed_gm_target_player_ids ?? [])
    .map((playerId) => idea.package.receive.find((asset) => asset.player_id === playerId)?.name)
    .filter((name): name is string => Boolean(name));

  // Always-visible compact card: the partner, a compact player card per asset on the send and get sides (avatar
  // included), a fairness meter; the former card body is the expand-in-place details. Web twin: ui/TradeCompactCard.
  const toCardAsset = (asset: PresentationAsset, index: number): TradeCardAsset =>
    asset.asset_type === 'pick'
      ? { key: `pick-${index}`, pickLabel: pickCompactLabel(asset.label, asset.season, asset.round), pickDetail: pickProjectionLine(asset), value: asset.score ?? null, onPress: () => openPick(asset), onOpenPick: () => openPick(asset) }
      : {
          key: asset.player_id ?? `p-${index}`,
          player: { id: asset.player_id ?? null, name: asset.name || 'Player', position: asset.position, team: asset.team, age: asset.age, tier: asset.tier },
          detail: [asset.team, asset.age ? `Age ${asset.age}` : null].filter(Boolean).join(' · ') || null,
          value: asset.score ?? null,
          ovr: asset.overall_rating ?? null,
          onPress: () => openPlayer(asset),
        };

  const whyText = tradeFullRationale(idea);
  const quiet = tradeQuietLine([`${idea.confidence_label} confidence`]);
  const fit = partnerFitLine(idea.partner_fit_reason);
  return (
    <>
    <TradeCard
      testID="trade-idea-card"
      mode="desk"
      partner={
        <TeamNameLink
          leagueId={leagueId}
          leagueName={leagueName}
          rosterId={idea.partner_roster_id}
          name={idea.partner_team_name}
          avatarId={idea.partner_team_avatar_url}
          showAvatar
          avatarSize={TRADE_CARD.crest}
        >
          <AppText style={[styles.partnerName, idea.partner_roster_id ? { textDecorationLine: 'underline' } : null]}>{idea.partner_team_name}</AppText>
        </TeamNameLink>
      }
      partnerLine={idea.partner_team_archetype_label || null}
      verdict={idea.value_edge_band || null}
      net={idea.trade_gain}
      send={idea.package.send.map(toCardAsset)}
      get={idea.package.receive.map(toCardAsset)}
      reason={showExplanations && whyText ? whyText : null}
      note={quiet}
      actions={<Button label="Share trade" size="sm" onPress={() => setShareOpen(true)} accessibilityLabel="Share this trade" style={styles.shareAction} />}
      bare={bare}
      defaultOpen={defaultOpen}
    >
      {fit ? <AppText style={styles.fitLine} testID="trade-idea-partner-fit">Their side: {fit}</AppText> : null}
      {idea.category || idea.impact_tag || ideaHelpLines.length > 0 ? (
        <View style={[styles.categoryRow, styles.categoryRowSpread]}>
          {idea.category ? <ToneBadge label={idea.category} color={categoryAccent} /> : null}
          <View style={styles.impactGroup}>
            {impactConfig ? <ToneBadge label={impactConfig.label} color={impactConfig.color} /> : null}
            <InfoMark label="this trade idea" beginnerOnly lines={ideaHelpLines} />
          </View>
        </View>
      ) : null}
      {landedTargetNames.length > 0 || idea.source_team_name ? (
        <View style={styles.contextBlock}>
          {landedTargetNames.length > 0 ? (
            <View style={styles.landedTargetRow}>
              <Ionicons name="locate" size={13} color={colors.accent} />
              <AppText style={styles.landedTargetText}>Lands your target: {landedTargetNames.join(', ')}</AppText>
            </View>
          ) : null}
          {idea.source_team_name ? <AppText style={styles.sourceTeamLabel}>For {idea.source_team_name}</AppText> : null}
        </View>
      ) : null}
      {/* Team posture this idea was graded and ranked under: the same chip, label and one-line trade-off the Trade Analyzer shows. */}
      {idea.posture ? (
        <View style={styles.postureBlock}>
          <IdeaPosture idea={idea} />
        </View>
      ) : null}
      {idea.roster_overflow ? <RosterOverflowNote overflow={idea.roster_overflow} compact /> : null}
      {idea.partner_trade_tendency && idea.partner_trade_tendency !== 'Neutral' ? (
        <View style={styles.tendencyChip}>
          <Ionicons name={idea.partner_trade_tendency === 'Seller' ? 'trending-down' : 'trending-up'} size={10} color={idea.partner_trade_tendency === 'Seller' ? colors.accentSoft : colors.accent} />
          <AppText style={[styles.tendencyChipText, { color: idea.partner_trade_tendency === 'Seller' ? colors.accentSoft : colors.accent }]}>
            Real history of {idea.partner_trade_tendency === 'Seller' ? 'selling' : 'buying'}
          </AppText>
        </View>
      ) : null}
      <ManagerTendenciesChips leagueId={leagueId} teamName={idea.partner_team_name} />
      {showExplanations && idea.rationale ? (
        <PressableScale onPress={() => setRationaleOpen(true)} accessibilityRole="button" accessibilityLabel="Why this works">
          <AppText style={styles.rationaleLabel}>Why this works</AppText>
          <AppText style={styles.rationaleExpandHint}>View details</AppText>
        </PressableScale>
      ) : null}
      <View style={styles.footerRow}>
        {idea.market_realism_label ? <MeterRow label={copy.label('ideaRealism', 'Realism')} value={idea.market_realism_label} level={realismLevel} color={colors.accent} /> : null}
      </View>
    </TradeCard>
    <TradeSharePreviewModal
      visible={shareOpen}
      onClose={() => setShareOpen(false)}
      leagueId={leagueId}
      leagueName={leagueName}
      partnerTeamName={idea.partner_team_name}
      partnerTeamAvatarUrl={idea.partner_team_avatar_url}
      partnerRosterId={idea.partner_roster_id}
      myRosterId={idea.source_roster_id}
      partnerReason={idea.partner_fit_reason}
      sendPicks={shareAssetsToPicks(idea.package.send)}
      receivePicks={shareAssetsToPicks(idea.package.receive)}
      verdict={ideaToShareVerdict(idea)}
      sendPlayers={shareAssetsToPlayers(idea.package.send)}
      receivePlayers={shareAssetsToPlayers(idea.package.receive)}
      valuationLens={lens}
    />
    <RationaleDetailModal
      visible={rationaleOpen}
      onClose={() => setRationaleOpen(false)}
      partnerTeamName={idea.partner_team_name}
      rationale={idea.rationale ?? ''}
      leagueId={leagueId}
      send={idea.package.send}
      receive={idea.package.receive}
    />
    </>
  );
}

/** The one line of names for a side of a list row: a player's name, or a pick's short label. */
function assetListName(asset: PresentationAsset): string {
  return asset.asset_type === 'pick' ? pickCompactLabel(asset.label, asset.season, asset.round) : asset.name || 'Player';
}

/** A trade idea as a row of the list (More ideas, All trades, finder results): the main player you get leads, a tap opens the full card in place. */
export function tradeIdeaListItem(
  idea: TradeIdea,
  key: string,
  opts: { leagueId: string; leagueName: string; navigation: TradeHubNavigation; defaultOpen?: boolean; /** The card to open under the row when it is not the Trade Hub idea card (Trade Finder's result card). */ card?: ReactNode; below?: ReactNode },
): TradeListItem {
  const main = idea.package.receive[0];
  const lead = main && main.asset_type !== 'pick' ? { id: main.player_id ?? null, name: main.name || 'Player', position: main.position, team: main.team, age: main.age, tier: main.tier } : null;
  return {
    key,
    lead,
    pickLabel: main && main.asset_type === 'pick' ? pickCompactLabel(main.label, main.season, main.round) : null,
    get: idea.package.receive.map(assetListName),
    send: idea.package.send.map(assetListName),
    team: idea.partner_team_name,
    net: idea.trade_gain,
    defaultOpen: opts.defaultOpen,
    below: opts.below,
    card: opts.card ?? <TradeIdeaCard idea={idea} leagueId={opts.leagueId} leagueName={opts.leagueName} navigation={opts.navigation} bare />,
  };
}


function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  shareAction: { flexGrow: 1, flexBasis: 140 },
  fitLine: { fontSize: FS.bodySm, color: colors.textSecondary },
  card: { padding: 0, gap: 0, marginBottom: spacing.md },
  categoryRow: { paddingHorizontal: spacing.md, paddingTop: spacing.sm },
  impactGroup: { flexDirection: 'row', alignItems: 'center' },
  categoryRowSpread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  // Both concept mockups show this as a quiet, thin-bordered box (no fill,
  // no title inside) rather than the hairline-top-rule-only treatment this
  // screen originally shipped with tonight — "keep the section visually
  // quiet" (brief section 3) still holds with an outline; it's the absence
  // of a heavy fill/shadow that keeps it quiet, not the absence of a border.
  contextBlock: { paddingHorizontal: spacing.md, paddingTop: spacing.xs, gap: 2 },
  landedTargetRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  postureBlock: { paddingHorizontal: spacing.md, paddingTop: spacing.xs },
  landedTargetText: { fontSize: FS.caption, fontWeight: '600', color: colors.accent, flexShrink: 1 },
  sourceTeamLabel: { fontSize: FS.label, fontWeight: '600', color: colors.textSecondary },
  categoryBadge: {
    alignSelf: 'flex-start',
    borderWidth: 0,
    paddingVertical: 3,
  },
  categoryBadgeText: {
    fontSize: FS.label,
    fontWeight: '600',
  },
  // Value-change number + fairness pill share one row (per both concept
  // mockups: the pill rides alongside the value, not the team name) —
  // `valueRow` owns the card's horizontal padding so `valueHero` itself
  // stays unpadded and free to sit flush against the pill.
  valueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xs,
    gap: spacing.sm,
  },
  valueHero: { flexShrink: 1 },
  valueBar: { marginHorizontal: spacing.md, marginBottom: spacing.sm },
  fairnessPill: {
    flexShrink: 0,
    borderWidth: 0,
    borderRadius: 0,
    paddingHorizontal: 0,
    paddingVertical: spacing.xs,
  },
  fairnessPillText: { fontSize: FS.label, fontWeight: '700' },
  partnerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  partnerNameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  partnerAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.glassInset,
    alignItems: 'center',
    justifyContent: 'center',
  },
  partnerInitial: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary },
  partnerTextGroup: { flex: 1 },
  partnerName: { fontSize: FS.bodyLg, fontWeight: '600', color: colors.textPrimary, flexShrink: 1 },
  partnerArchetype: { fontSize: FS.label, fontWeight: '500', color: colors.textSecondary, marginTop: 1 },
  tendencyChip: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 2 },
  tendencyChipText: { fontSize: FS.caption, fontWeight: '600' },
  // Plain icon per the concept mockups — no filled circular backdrop
  // (that read as an extra decorative surface neither concept image has).
  // hitSlop on the TouchableOpacity keeps the tap target comfortable
  // without a visible background box.
  // Clearly visible secondary action: outlined accent, icon + label, 36pt+
  // target. The filled "Share to Propose" button below stays the primary.
  shareButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
  },
  shareButtonText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
  exchangeRow: { flexDirection: 'row', paddingHorizontal: spacing.md, paddingBottom: spacing.xs, gap: spacing.sm },
  // Each side is its own small tinted surface (per section 6: "the
  // strongest visual element in the card") so PlayerIdentityRow/
  // DraftPickAssetRow's dividers have a clear boundary to sit inside of,
  // rather than floating on the card's bare background.
  //
  // Color-system audit follow-up (2026-10-08): this was `backgroundElevated`,
  // the same neutral-elevation token used for sheets/skeletons/input chrome.
  // In light mode that token (#D9E8F0) sits only ~1.1:1 contrast from
  // `background` (#EAF3F8) — both are desaturated pale blues — so the one
  // module the card most wants to pop (what you're actually trading) read as
  // flatter than plain neutral chrome. Switched to `accentMuted` (the token
  // already dedicated to "cyan tint over a surface," proven on
  // SegmentedTabBar's active pill) composited over the card's white
  // `surface`, plus the same `cardBorder` edge AnimatedCard already uses for
  // "this is a branded module" — a flat accentMuted fill alone measured
  // *less* distinct from white than the old backgroundElevated fill did, so
  // the border is what actually carries the separation. Only this role
  // changed; `backgroundElevated` itself is untouched and still backs every
  // genuine neutral-chrome use (gateSecondaryButton, partnerAvatar, swapDisc,
  // rationaleSheet, etc).
  exchangeSide: { flex: 1 },
  exchangeGutter: { width: 26, alignItems: 'center', justifyContent: 'center' },
  swapDisc: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.glassInset,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rationaleLabel: {
    fontSize: FS.label,
    fontWeight: '700',
    color: colors.textPrimary,
    paddingHorizontal: spacing.md,
    marginTop: spacing.sm,
    marginBottom: 2,
  },
  // Quote rail (mirrors web TradeIdeaCard's reason): a 2pt border-strong rail instead of a bare paragraph.
  rationale: {
    fontSize: FS.bodySm,
    color: colors.textSecondary,
    lineHeight: 20,
    marginHorizontal: spacing.md,
    paddingLeft: spacing.sm,
    borderLeftWidth: 2,
    borderLeftColor: colors.border,
  },
  rationaleExpandHint: {
    fontSize: FS.caption,
    fontWeight: '600',
    color: colors.accentSoft,
    paddingHorizontal: spacing.md,
    marginTop: spacing.xs,
  },
  rationaleBackdrop: {
    flex: 1,
    backgroundColor: scrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  rationaleSheet: {
    backgroundColor: colors.backgroundElevated,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.cardBorder,
    padding: spacing.lg,
    width: '100%',
    maxWidth: 420,
    maxHeight: '70%',
  },
  rationaleSheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rationaleSheetTitle: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary, flex: 1, marginRight: spacing.sm },
  rationaleSheetPartner: {
    fontSize: FS.label,
    color: colors.textTertiary,
    marginTop: 2,
    marginBottom: spacing.sm,
  },
  rationaleSheetBody: { flexGrow: 0 },
  rationaleSheetText: { fontSize: FS.body, color: colors.textSecondary, lineHeight: 22 },
  // Compact confidence/realism status strip (section 10): one shared
  // MeterRow component for both metrics, tight vertical padding so it reads
  // as a footer strip rather than a second content section.
  footerRow: {
    flexDirection: 'row',
    marginTop: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.hairline,
    gap: spacing.lg,
  },
  // Primary CTA (recommendation-clarity fix): the one clearly-labeled,
  // real action affordance on the card. Reuses the same primary-button
  // visual language as `gatePrimaryButton` above (cyan fill, dark text) so
  // Trade Hub doesn't invent a second button style — cyan here reads as
  // "primary interaction" per Magna Carta §3/§17, not a value judgment on
  // the trade itself (a bad-value trade gets this exact same button; the
  // button proposes it, it doesn't endorse it).
  proposeButton: { marginHorizontal: spacing.md, marginTop: spacing.sm, marginBottom: spacing.md },
  });
}
