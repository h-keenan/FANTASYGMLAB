import { EMPTY_COPY } from '../lib/pageCopy';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import PressableScale from '../components/PressableScale';
import AppText from '../components/AppText';
import SectionHeading from '../components/SectionHeading';
import CompactModule from '../components/CompactModule';
import ProgressiveRows from '../components/ProgressiveRows';
import { abbreviatePlayerName } from '../lib/formatPlayerName';
import { FINDER_MODULE_TITLES, picksParts, playersParts, wantBackParts } from '../lib/tradeFinderModules';
import { useFocusEffect, useScrollToTop } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import Icon from '../components/Icon';

import Button from '../components/Button';
import AnimatedCard from '../components/AnimatedCard';
import { SkeletonPage } from '../components/Skeleton';
import DraftPickAssetRow from '../components/DraftPickAssetRow';
import PickGroupList from '../components/PickGroupList';
import EmptyState from '../components/EmptyState';
import PremiumLock from '../components/PremiumLock';
import { useShowProTags } from '../lib/useShowProTags';
import { useLatestGate } from '../lib/useLatestGate';
import GridBackground from '../components/GridBackground';
import ExchangeSide from '../components/ExchangeSide';
import PlayerAccordionRow from '../components/PlayerAccordionRow';
import InfoMark from '../components/InfoMark';
import TradeFinderNoResults, {
  TradeFinderClosestSection,
  TradeFinderNoteRow,
  TradeFinderSummary,
} from '../components/TradeFinderNoResults';
import SegmentedTabBar from '../components/SegmentedTabBar';
import TeamNameLink from '../components/TeamNameLink';
import TradeValueHero from '../components/TradeValueHero';
import ValuesCredit from '../components/ValuesCredit';
import {
  api,
  type DraftPickAsset,
  type LineupPlayer,
  type PresentationAsset,
  type RankedPlayer,
  type TradeFinderClosestIdea,
  type TradeFinderSearch,
  type TradeIdea,
} from '../lib/api';
import { useGmStance } from '../context/GmStanceContext';
import { useDensity } from '../context/DensityContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { useValuationLens } from '../context/ValuationLensContext';
import { useOrbClearance } from '../lib/orbLayout';
import { toUserErrorMessage } from '../lib/errorMessages';
import { tradeHubReasonMessage } from '../lib/notReadyPages';
import SelectionActionBar from '../components/SelectionActionBar';
import { TRADE_FINDER_MAX_PICKS, keepAvailable, ownedPicksForRoster, toggleCappedSelection } from '../lib/tradeFinderPicks';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import { valueEdgeBandColor } from '../lib/valueBandColor';
import ErrorState from '../components/ErrorState';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import StanceUnreadStrip from '../components/StanceUnreadStrip';
import { FOOTER_SCROLL } from '../lib/footerScroll';

// Prop-driven now (TradesScreen owns the single `Trades` route and hosts
// this screen as one of its tabs) — leagueId/leagueName/navigation arrive as
// plain props instead of via route.params, but `navigation` is still the
// real root-stack navigation prop, used exactly as before for PlayerDetail/
// PickDetail.
type TradeFinderNavigation = NativeStackNavigationProp<RootStackParamList>;

interface Props {
  leagueId: string;
  leagueName: string;
  navigation: TradeFinderNavigation;
  /** PlayerDetail / Players "Find trades" (tap-depth audit #2): pre-selects
   * this player of yours once the roster loads and runs the search. */
  presetPlayerId?: string;
  /** Changes on every "Find trades" tap (the route's params object), so the same player applies again each time. */
  presetToken?: unknown;
  /** True while this tab is the one showing (the Trades host keeps tabs mounted): a stale roster is re-read when it turns true. */
  active?: boolean;
}

const CONFIDENCE_LEVELS: Record<string, number> = { high: 3, medium: 2, low: 1 };
const REALISM_LEVELS: Record<string, number> = { realistic: 3, plausible: 2, thin: 1 };

// Same shape adapters Trade Hub's idea feed uses to hand a lean
// PresentationAsset off to PlayerDetail/PickDetail — kept local to this
// screen (rather than imported from TradeHubScreen, which isn't a module
// other screens pull from) since they're small, pure display-shape shims,
// not shared business logic. PlayerDetail fetches its own real
// overall/position rank on mount, so those two fields are just placeholders
// here, same as Trade Hub.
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

function MeterRow({ label, value, level, color }: { label: string; value: string; level: number; color: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.meter}>
      <AppText style={styles.meterLabel}>{label}</AppText>
      <View style={styles.meterSegments}>
        {[1, 2, 3].map((segment) => (
          <View
            key={segment}
            style={[styles.meterSegment, { backgroundColor: segment <= level ? color : colors.borderStrong }]}
          />
        ))}
      </View>
      <AppText style={[styles.meterValue, { color }]}>{value}</AppText>
    </View>
  );
}

/**
 * One grouped, checkbox-led selection row — shared by the roster (player)
 * and pick lists so both selection groups read as the same control.
 */
function SelectableRow({
  selected,
  onToggle,
  isFirst,
  isLast,
  accessibilityLabel,
  disabled = false,
  children,
}: {
  selected: boolean;
  onToggle: () => void;
  isFirst: boolean;
  isLast: boolean;
  accessibilityLabel: string;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View
      style={[
        styles.rosterRow,
        isFirst && styles.rosterRowFirst,
        isLast && styles.rosterRowLast,
        !isLast && styles.rosterRowDivider,
        selected && styles.rosterRowSelected,
        disabled && styles.rosterRowDisabled,
      ]}
    >
      <PressableScale
        onPress={onToggle}
        disabled={disabled}
        hitSlop={8}
        style={styles.checkboxTouch}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: selected, disabled }}
        accessibilityLabel={`${accessibilityLabel}${selected ? ', selected' : ''}`}
      >
        <View style={[styles.checkbox, selected && styles.checkboxChecked]}>
          {selected ? <Icon name="check" size="sm" color={colors.onAccent} /> : null}
        </View>
      </PressableScale>
      <View style={styles.rosterIdentity}>{children}</View>
    </View>
  );
}

const NO_ROWS: never[] = [];

function PickSelectRow({
  pick,
  selected,
  disabled,
  onToggle,
  isFirst,
  isLast,
}: {
  pick: DraftPickAsset;
  selected: boolean;
  disabled: boolean;
  onToggle: () => void;
  isFirst: boolean;
  isLast: boolean;
}) {
  return (
    <SelectableRow
      selected={selected}
      onToggle={onToggle}
      isFirst={isFirst}
      isLast={isLast}
      disabled={disabled}
      accessibilityLabel={pick.label ?? 'Draft pick'}
    >
      <DraftPickAssetRow
        pickId={pick.pick_id}
        round={pick.round}
        label={pick.label}
        projectedRange={pick.projected_pick_range}
        pickTier={pick.pick_tier}
        trailingValue={pick.score != null ? String(Math.round(pick.score)) : null}
        onPress={disabled ? undefined : onToggle}
        showDivider={false}
      />
    </SelectableRow>
  );
}

const RosterRow = React.memo(function RosterRow({
  player,
  selected,
  onToggle,
  isFirst,
  isLast,
}: {
  player: LineupPlayer;
  selected: boolean;
  onToggle: (playerId: string) => void;
  isFirst: boolean;
  isLast: boolean;
}) {
  const toggleRow = () => onToggle(player.player_id);
  return (
    <SelectableRow
      selected={selected}
      onToggle={toggleRow}
      isFirst={isFirst}
      isLast={isLast}
      accessibilityLabel={player.name ?? 'Player'}
    >
      {/* UI pass 5 D9 (coridian_ 2026-11-14): the approved player row (avatar, J. Surname, badge, TEAM · OVR, Value at the right)
          next to the leading checkbox. The row toggles the selection, so it is nonInteractive (no quick view here). */}
      <PlayerAccordionRow
        player={{ id: player.player_id, name: player.name ?? 'Unknown player', position: player.position, team: player.team, tier: player.tier }}
        mode="desk"
        metaText={[player.team || 'FA', player.overall_rating != null ? `OVR ${Math.round(player.overall_rating)}` : null, player.injury_label || null].filter(Boolean).join(' · ')}
        trailingFact={{ key: 'value', label: 'VALUE', value: player.score != null ? Math.round(player.score).toLocaleString() : '—' }}
        open={false}
        onToggle={toggleRow}
        nonInteractive="the whole row toggles the Trade Finder selection"
        testID="trade-finder-roster-row"
      />
    </SelectableRow>
  );
});

/**
 * A proposed trade for the selected players — the exact same TradeIdea shape
 * and card language Trade Hub's feed uses (§30: Send/Receive is a canonical
 * shared module), just for the on-demand set of results this specific
 * search returned rather than a passive, paginated board. No category/
 * impact-tag badges or share sheet here: those are Trade Hub *feed*
 * concepts (ranking/browsing many ideas over time), and don't add anything
 * to "here's what this exact selection could fetch."
 */
function ResultCard({
  idea,
  leagueId,
  leagueName,
  onPressPlayer,
  onPressPick,
}: {
  idea: TradeIdea;
  leagueId: string;
  leagueName: string;
  onPressPlayer: (asset: PresentationAsset) => void;
  onPressPick: (asset: PresentationAsset) => void;
}) {
  const { colors } = useThemeMode();
  const { showExplanations } = useDensity();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const confidenceLevel = CONFIDENCE_LEVELS[idea.confidence_label?.toLowerCase()] ?? 1;
  const realismLevel = REALISM_LEVELS[idea.market_realism_label?.toLowerCase()] ?? 1;
  const bandColor = valueEdgeBandColor(colors, idea.value_edge_band);

  return (
    <AnimatedCard style={styles.resultCard}>
      <View style={styles.partnerRow}>
        <View style={styles.partnerTextGroup}>
          <View style={styles.partnerNameRow}>
            <TeamNameLink
              leagueId={leagueId}
              leagueName={leagueName}
              rosterId={idea.partner_roster_id}
              name={idea.partner_team_name}
              avatarId={idea.partner_team_avatar_url}
              showAvatar
              avatarSize={36}
            >
              <View>
                <AppText style={[styles.partnerName, idea.partner_roster_id ? { textDecorationLine: 'underline' } : null]} numberOfLines={2}>
                  {idea.partner_team_name}
                </AppText>
                {idea.partner_team_archetype_label ? (
                  <AppText style={styles.partnerArchetype} numberOfLines={1}>
                    {idea.partner_team_archetype_label}
                  </AppText>
                ) : null}
              </View>
            </TeamNameLink>
            {idea.value_edge_band ? (
              <View style={[styles.fairnessPill, { borderColor: bandColor }]}>
                <AppText style={[styles.fairnessPillText, { color: bandColor }]} numberOfLines={1}>
                  {idea.value_edge_band}
                </AppText>
              </View>
            ) : null}
          </View>
        </View>
      </View>

      <TradeValueHero delta={idea.trade_gain} size="sm" style={styles.valueHero} />

      <View style={styles.exchangeRow}>
        <ExchangeSide
          side="send"
          assets={idea.package.send}
          onPressPlayer={onPressPlayer}
          onPressPick={onPressPick}
          style={styles.exchangeSide}
        />
        <View style={styles.exchangeGutter}>
          <View style={styles.swapDisc}>
            <Icon name="swap" size="sm" color={colors.accent} />
          </View>
        </View>
        <ExchangeSide
          side="get"
          assets={idea.package.receive}
          onPressPlayer={onPressPlayer}
          onPressPick={onPressPick}
          style={styles.exchangeSide}
        />
      </View>

      {showExplanations && idea.rationale ? (
        <>
          <AppText style={styles.rationaleLabel}>Why this works</AppText>
          <AppText style={styles.rationale}>
            {idea.rationale}
          </AppText>
        </>
      ) : null}

      <View style={styles.footerRow}>
        <MeterRow label="CONFIDENCE" value={idea.confidence_label} level={confidenceLevel} color={colors.accent} />
        <MeterRow label="REALISM" value={idea.market_realism_label} level={realismLevel} color={colors.accent} />
      </View>
    </AnimatedCard>
  );
}

/**
 * "Select these specific players, find who'd want them" — coridian_'s own
 * trade-block request, distinct from Trade Hub's passive "here's what we'd
 * suggest" board. Reuses the exact same idea-generation engine and Trust
 * enforcement (GET /v1/leagues/{id}/trade-finder ->
 * modules.trade_hub_engine.generate_trade_finder_records), just restricted
 * to whatever the caller picks here instead of the unrestricted pool.
 */
export default function TradeFinderScreen({ leagueId, leagueName, navigation, presetPlayerId, presetToken, active = true }: Props) {
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const orbClearance = useOrbClearance();

  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { strategy } = useGmStance(leagueId);
  const { lens, lensReady } = useValuationLens(leagueId);

  const [roster, setRoster] = useState<LineupPlayer[]>([]);
  const [loadingRoster, setLoadingRoster] = useState(true);
  const [rosterError, setRosterError] = useState<string | null>(null);
  // Not a failure: Trade Finder is closed past the trade deadline.
  const [rosterNotice, setRosterNotice] = useState<string | null>(null);
  const [rosterReloadToken, setRosterReloadToken] = useState(0);
  const loadedAt = useRef(0);
  // The league and lens the roster values on screen belong to.
  const loadedFor = useRef('');
  // The same fact as state, so the "Find trades" preset waits for a roster that really loaded for this league and lens.
  const [loadedKey, setLoadedKey] = useState('');
  // Showing the tab again after a minute re-reads the roster (a trade or claim made elsewhere would otherwise stay out of date).
  useEffect(() => {
    if (active && loadedAt.current > 0 && Date.now() - loadedAt.current >= 60_000) setRosterReloadToken((n) => n + 1);
  }, [active]);
  const [pulling, setPulling] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [ownedPicks, setOwnedPicks] = useState<DraftPickAsset[]>([]);
  // The picks read failed: say so with Try again (player-only search still works) instead of hiding the picks.
  const [picksFailed, setPicksFailed] = useState(false);
  const [selectedPickIds, setSelectedPickIds] = useState<Set<string>>(new Set());
  const [returnScope, setReturnScope] = useState<'any' | 'picks' | 'players'>('any');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [ideas, setIdeas] = useState<TradeFinderClosestIdea[] | null>(null);
  // Why nothing realistic came back, plus labelled near misses.
  const [noResults, setNoResults] = useState<{ search?: TradeFinderSearch; closest: TradeFinderClosestIdea[] }>({
    closest: [],
  });

  // An answer only applies to the exact package it was asked about: editing the package or the return scope, or switching league, retires
  // the outstanding search, so a slow answer cannot land on the changed one.
  const finderGate = useLatestGate();
  const retireSearch = useCallback(() => {
    finderGate.cancel();
    setSearching(false);
  }, [finderGate]);
  useEffect(() => {
    retireSearch();
  }, [retireSearch, leagueId]);

  // What is ticked, readable from the roster re-read below without making that read depend on it.
  const selectionRef = useRef({ ids: selectedIds, picks: selectedPickIds });
  useEffect(() => {
    selectionRef.current = { ids: selectedIds, picks: selectedPickIds };
  }, [selectedIds, selectedPickIds]);

  useFocusEffect(
    useCallback(() => {
      if (!lensReady) return undefined;
      let cancelled = false;
      const key = `${leagueId}:${lens}`;
      setRosterError(null);
      setRosterNotice(null);
      // Nothing on screen belongs to this league and lens yet (first read, a lens change, or a retry after a failure): show
      // loading, never "No roster found" or the old lens's values under the new label.
      if (loadedFor.current !== key) setLoadingRoster(true);
      // A failed read keeps the roster on screen only when it is this league's and this lens's.
      const failRead = (message: string) => {
        if (loadedFor.current !== key) setRoster([]);
        setRosterError(message);
      };
      (async () => {
        try {
          const result = await api.getLeagueMyTeam(leagueId, { lens });
          if (cancelled) return;
          if (result.reason) {
            failRead(tradeHubReasonMessage(result.reason) ?? "Couldn't load your roster for this league.");
          } else if (result.trade_window?.trade_deadline_passed) {
            // Past the league's trade deadline Trade Finder stops searching
            // for in-season trades (GET .../my-team's additive trade_window).
            setRosterNotice(result.trade_window.message || 'Trade deadline has passed; trades reopen after the season.');
            // This key's answer holds no roster: an earlier lens's players must not stay in state under it.
            setRoster([]);
            loadedFor.current = key;
            setLoadedKey(key);
          } else {
            // Most valuable first, like the website: the players worth offering lead.
            loadedAt.current = Date.now();
            loadedFor.current = key;
            setLoadedKey(key);
            const nextRoster = [...result.starters, ...result.bench].sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
            setRoster(nextRoster);
            // A player who left the roster since he was ticked cannot be offered: untick him and drop ideas built with him.
            const stillHere = keepAvailable(selectionRef.current.ids, nextRoster.map((p) => p.player_id));
            if (stillHere !== selectionRef.current.ids) {
              retireSearch();
              setSelectedIds(new Set(stillHere));
              setIdeas(null);
            }
            // Your own picks to offer — GET .../draft-picks already reflects
            // Sleeper's traded-picks ownership. Never fatal: a failed pick
            // fetch just leaves player-only search.
            if (result.roster_id) {
              api
                .getLeagueDraftPicks(leagueId, { lens })
                .then((pickResult) => {
                  if (cancelled) return;
                  setPicksFailed(false);
                  const owned = ownedPicksForRoster(pickResult.picks ?? [], result.roster_id);
                  setOwnedPicks(owned);
                  const stillOwned = keepAvailable(selectionRef.current.picks, owned.map((pick) => pick.pick_id));
                  if (stillOwned !== selectionRef.current.picks) {
                    retireSearch();
                    setSelectedPickIds(new Set(stillOwned));
                    setIdeas(null);
                  }
                })
                .catch(() => {
                  if (!cancelled) setPicksFailed(true);
                });
            }
          }
        } catch (err) {
          if (!cancelled) {
            // Another lens's values never stay up under the new one: only a re-read of the same league and lens keeps the roster.
            failRead(toUserErrorMessage(err, 'Failed to load your roster.'));
          }
        } finally {
          if (!cancelled) {
            setLoadingRoster(false);
            setPulling(false);
          }
        }
      })();
      return () => {
        cancelled = true;
      };
    }, [leagueId, lens, lensReady, rosterReloadToken, retireSearch]),
  );

  const toggle = useCallback((playerId: string) => {
    retireSearch();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(playerId)) next.delete(playerId);
      else next.add(playerId);
      return next;
    });
    setIdeas(null);
  }, [retireSearch]);

  const togglePick = (pickId: string) => {
    retireSearch();
    setSelectedPickIds((prev) => toggleCappedSelection(prev, pickId));
    setIdeas(null);
  };

  const selectionCount = selectedIds.size + selectedPickIds.size;

  const [proLock, setProLock] = useState<{ title?: string; body?: string } | null>(null);
  // A confirmed Free account sees the Pro lock up front, before it builds a package and searches (the server still gates the search).
  const confirmedFree = useShowProTags();
  const search = async (playerIds: string[] = Array.from(selectedIds)) => {
    const isCurrent = finderGate.begin();
    setSearchError(null);
    setSearching(true);
    try {
      const result = await api.getTradeFinderIdeas(leagueId, playerIds, strategy, lens, {
        pickIds: Array.from(selectedPickIds),
        returnPicks: returnScope === 'picks',
        returnPlayers: returnScope === 'players',
      });
      if (!isCurrent()) return;
      setIdeas(result.ideas);
      setNoResults({ search: result.search, closest: result.closest ?? [] });
      setProLock(result.is_premium === false ? { title: result.upsell?.title, body: result.upsell?.body } : null);
      if (result.ideas.length === 0 && result.reason) {
        setSearchError(
          result.reason === 'no_players_selected'
            ? 'Select at least one player or pick to search with.'
            : result.reason === 'trade_deadline_passed'
              ? result.message || 'Trade deadline has passed; trades reopen after the season.'
              : "Couldn't search for trades right now.",
        );
      }
    } catch (err) {
      if (isCurrent()) setSearchError(toUserErrorMessage(err, 'Could not search for trades.'));
    } finally {
      if (isCurrent()) setSearching(false);
    }
  };

  // "Find trades" preset — once per player id, after the roster loads, and
  // only when the player really is on your roster (otherwise this is just
  // the normal empty builder). Free users get the same server response a
  // manual search would (this screen's existing gating, unchanged).
  const listRef = useRef<FlatList<never>>(null);
  useScrollToTop(listRef);
  // After a search lands, the results sit below the three modules (the website's order): bring them into view.
  const resultsY = useRef(0);
  useEffect(() => {
    if (ideas !== null && !searching) listRef.current?.scrollToOffset({ offset: Math.max(0, resultsY.current - spacing.sm), animated: true });
  }, [ideas, searching]);
  // One apply per tap: keyed on the tap's token, not the player id, so tapping Find trades for the same player again applies again.
  const appliedPreset = useRef<unknown>(null);
  useEffect(() => {
    const token = presetToken ?? presetPlayerId;
    if (loadingRoster || !presetPlayerId || appliedPreset.current === token) return;
    // Only a roster that really loaded for this league and lens counts: after a failed read the preset waits for the retry.
    if (loadedKey !== `${leagueId}:${lens}`) return;
    appliedPreset.current = token;
    if (!roster.some((p) => p.player_id === presetPlayerId)) return;
    setSelectedIds(new Set([presetPlayerId]));
    setSelectedPickIds(new Set());
    void search([presetPlayerId]);
    // `search` is recreated every render; the ref guard makes this one-shot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadingRoster, presetPlayerId, presetToken, roster, loadedKey, leagueId, lens]);

  const openPlayer = (asset: PresentationAsset) =>
    openQuickView(assetToRankedPlayer(asset), { leagueId, leagueName });
  const openPick = (asset: PresentationAsset) =>
    navigation.navigate('PickDetail', { pick: assetToDraftPick(asset), leagueId, leagueName });

  if (confirmedFree && !proLock) {
    return (
      <View style={[styles.center]}>
        <PremiumLock
          feature="trade_finder"
          leagueName={leagueName}
          title="Build and search for a trade"
          description="Trade Finder is a Pro feature: build a custom package and search every roster in your league for a real match. Upgrade to Pro to unlock it."
        />
      </View>
    );
  }

  if (loadingRoster) {
    return <SkeletonPage label="Trade Finder" layout="cards" family="trades" />;
  }

  if (rosterNotice) {
    return (
      <View style={[styles.center]}>
        <EmptyState icon="time-outline" title="Trade Finder is closed" subtitle={rosterNotice} />
      </View>
    );
  }

  if (proLock) {
    return (
      <View style={[styles.center]}>
        <PremiumLock
          feature="trade_finder"
          leagueName={leagueName}
          title={proLock.title || 'Build and search for a trade'}
          description={proLock.body || 'Trade Finder is a Pro feature: build a custom package and search every roster in your league for a real match. Upgrade to Pro to unlock it.'}
        />
      </View>
    );
  }

  if (rosterError && roster.length === 0) {
    return (
      <View style={[styles.center]}>
        <ErrorState title="Couldn't load your roster" message={rosterError} onRetry={() => setRosterReloadToken((n) => n + 1)} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <GridBackground />
      <FlatList
        {...FOOTER_SCROLL}
        ref={listRef}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => { setPulling(true); setRosterReloadToken((n) => n + 1); }} tintColor={colors.textSecondary} />}
        data={NO_ROWS}
        renderItem={null}
        keyExtractor={(_, index) => String(index)}
        contentContainerStyle={[
          styles.listContent,
          { paddingTop: spacing.sm, paddingBottom: selectionCount > 0 ? spacing.lg : orbClearance + spacing.lg },
        ]}
        // The page is a stack of modules (the website's order), not one long list: the roster rows mount in steps inside their module.
        ListHeaderComponent={
          <View>
        {rosterError ? <RefreshFailedStrip onRetry={() => setRosterReloadToken((n) => n + 1)} /> : null}
        {picksFailed && !rosterError ? <RefreshFailedStrip text="Couldn't load your picks." testID="trade-finder-picks-failed" onRetry={() => setRosterReloadToken((n) => n + 1)} /> : null}
        <StanceUnreadStrip leagueId={leagueId} />
        {roster.length > 0 && selectionCount === 0 ? <AppText style={styles.hint}>Select players or picks to start.</AppText> : null}
        {roster.length === 0 ? (
          <EmptyState icon="people-outline" title="No roster found" subtitle={EMPTY_COPY.tradeFinderNoRoster} />
        ) : (
          <>
            <View style={styles.moduleGap}>
              <CompactModule
                id="trade-finder.players"
                title={FINDER_MODULE_TITLES.players}
                info={
                  <InfoMark
                    label="the Trade Finder"
                    lines={[`Pick the players and draft picks you'd actually consider moving. The engine searches every other roster in ${leagueName} for plausible trades built around exactly that selection.`]}
                  />
                }
                persist={false}
                defaultOpen
                parts={playersParts(
                  roster.filter((p) => selectedIds.has(p.player_id)).map((p) => abbreviatePlayerName(p.name)),
                  selectedIds.size,
                  roster.length,
                )}
              >
                <ProgressiveRows
                  items={roster}
                  renderItem={(item, index) => (
                    <RosterRow
                      key={item.player_id}
                      player={item}
                      selected={selectedIds.has(item.player_id)}
                      onToggle={toggle}
                      isFirst={index === 0}
                      isLast={index === roster.length - 1}
                    />
                  )}
                />
              </CompactModule>
            </View>

            {ownedPicks.length > 0 ? (
              <View style={styles.moduleGap}>
                <CompactModule id="trade-finder.picks" title={FINDER_MODULE_TITLES.picks} persist={false} defaultOpen parts={picksParts(selectedPickIds.size, ownedPicks.length, TRADE_FINDER_MAX_PICKS)}>
                  <PickGroupList
                    picks={ownedPicks}
                    selectedIds={selectedPickIds}
                    renderPick={(pick, isLast) => {
                      const selected = selectedPickIds.has(pick.pick_id);
                      return (
                        <PickSelectRow
                          pick={pick}
                          selected={selected}
                          disabled={!selected && selectedPickIds.size >= TRADE_FINDER_MAX_PICKS}
                          onToggle={() => togglePick(pick.pick_id)}
                          isFirst
                          isLast={isLast}
                        />
                      );
                    }}
                  />
                  <AppText style={styles.pickCap}>Up to {TRADE_FINDER_MAX_PICKS} picks per search.</AppText>
                </CompactModule>
              </View>
            ) : null}

            <View style={styles.moduleGap}>
              <CompactModule id="trade-finder.want" title={FINDER_MODULE_TITLES.want} persist={false} parts={wantBackParts(returnScope)}>
                <SegmentedTabBar<'any' | 'picks' | 'players'>
                  options={[
                    { key: 'any', label: 'Any return' },
                    { key: 'picks', label: 'Picks back' },
                    { key: 'players', label: 'Players back' },
                  ]}
                  active={returnScope}
                  onChange={(key) => {
                    retireSearch();
                    setReturnScope(key);
                    setIdeas(null);
                  }}
                />
              </CompactModule>
            </View>
          </>
        )}

        <View onLayout={(e) => { resultsY.current = e.nativeEvent.layout.y; }}>
        {ideas !== null && ideas.length === 0 && !searchError && !searching ? (
          <View style={styles.resultsSection}>
            <TradeFinderNoResults
              search={noResults.search}
              closest={noResults.closest}
              onRetry={() => void search()}
              renderIdea={(idea, index) => (
                <ResultCard
                  key={`${idea.partner_team_name}-closest-${index}`}
                  idea={idea}
                  leagueId={leagueId}
                  leagueName={leagueName}
                  onPressPlayer={openPlayer}
                  onPressPick={openPick}
                />
              )}
            />
          </View>
        ) : ideas !== null && !searchError ? (
          <View style={styles.resultsSection}>
            <SectionHeading title={searching ? 'Searching…' : `${ideas.length} plausible trade${ideas.length === 1 ? '' : 's'} found`} topGap={12} />
            {!searching ? <TradeFinderSummary search={noResults.search} /> : null}
            {ideas.map((idea, index) => (
              <View key={`${idea.partner_team_name}-${index}`}>
                <TradeFinderNoteRow note={idea.finder_note} />
                <ResultCard idea={idea} leagueId={leagueId} leagueName={leagueName} onPressPlayer={openPlayer} onPressPick={openPick} />
              </View>
            ))}
            {!searching ? (
              <TradeFinderClosestSection
                options={noResults.closest}
                renderIdea={(idea, index) => (
                  <ResultCard
                    key={`${idea.partner_team_name}-closest-${index}`}
                    idea={idea}
                    leagueId={leagueId}
                    leagueName={leagueName}
                    onPressPlayer={openPlayer}
                    onPressPick={openPick}
                  />
                )}
              />
            ) : null}
          </View>
        ) : null}
        </View>
        <ValuesCredit />
          </View>
        }
      />

      {/* Selection mode: ONE sticky submit below the list ("3 selected · Find trades"), clear of the orb. */}
      {/* The search error sits right above the button it belongs to, never out of sight up the page. */}
      {searchError && selectionCount > 0 ? <AppText style={styles.error} accessibilityRole="alert" testID="finder-search-error">{searchError}</AppText> : null}
      <SelectionActionBar count={selectionCount} verb="Find trades" busy={searching} onPress={() => search()} />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: 'transparent' },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'transparent',
      padding: spacing.xl,
    },
    // No `gap` here: the roster rows below need to render flush against
    // each other (hairline dividers, not gaps) to read as one continuous
    // grouped surface per section 12 — see `rosterRow`/`rosterRowDivider`.
    listContent: { padding: spacing.lg, paddingTop: 0 },
    sectionLabel: {
      fontSize: FS.label,
      fontWeight: '700',
      color: colors.textTertiary,
      letterSpacing: 0.1,
      marginTop: spacing.md,
      marginBottom: spacing.sm,
    },
    resultsSection: { marginBottom: spacing.sm },
    moduleGap: { marginBottom: spacing.sm },
    pickCap: { fontSize: FS.bodySm, color: colors.textSecondary, marginTop: spacing.xs },
    // Roster selection list: one continuous grouped surface with hairline
    // dividers between rows (Magna Carta section 12) instead of a bordered
    // card per player — only the group's own first/last row rounds the
    // corners, matching the canonical grouped-row pattern already used by
    // Waivers' free-agent table.
    rosterRow: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.glass,
      paddingHorizontal: spacing.md,
      borderLeftWidth: StyleSheet.hairlineWidth * 1.5,
      borderRightWidth: StyleSheet.hairlineWidth * 1.5,
      borderColor: colors.glassBorder,
    },
    rosterRowFirst: {
      borderTopWidth: StyleSheet.hairlineWidth * 1.5,
      borderTopLeftRadius: radii.md,
      borderTopRightRadius: radii.md,
    },
    rosterRowLast: {
      borderBottomWidth: StyleSheet.hairlineWidth * 1.5,
      borderBottomLeftRadius: radii.md,
      borderBottomRightRadius: radii.md,
    },
    rosterRowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    // Cyan is the app's fixed "selected state" semantic (section 3/14) — a
    // subtle tint on the row itself, not a fresh per-screen selection color.
    rosterRowSelected: { backgroundColor: colors.accentMuted },
    rosterRowDisabled: { opacity: 0.5 },
    checkboxTouch: { paddingVertical: spacing.sm, paddingRight: spacing.sm },
    checkbox: {
      width: 22,
      height: 22,
      borderRadius: radii.sm,
      borderWidth: 1.5,
      borderColor: colors.borderStrong,
      alignItems: 'center',
      justifyContent: 'center',
    },
    checkboxChecked: { backgroundColor: colors.accent, borderColor: colors.accent },
    rosterIdentity: { flex: 1 },
    resultCard: { padding: 0, marginBottom: spacing.sm },
    partnerRow: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: spacing.md,
      paddingBottom: spacing.sm,
      gap: spacing.sm,
    },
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
    partnerNameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    partnerName: { fontSize: FS.bodyLg, fontWeight: '600', color: colors.textPrimary, flexShrink: 1 },
    partnerArchetype: { fontSize: FS.label, fontWeight: '500', color: colors.textSecondary, marginTop: 1 },
    fairnessPill: {
      flexShrink: 0,
      borderWidth: 1,
      borderRadius: radii.pill,
      paddingHorizontal: spacing.sm,
      paddingVertical: 1,
    },
    fairnessPillText: { fontSize: FS.caption, fontWeight: '700' },
    valueHero: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
    exchangeRow: { flexDirection: 'row', paddingHorizontal: spacing.md, paddingBottom: spacing.xs, gap: spacing.sm },
    // Each side is its own small tinted surface so PlayerIdentityRow/
    // DraftPickAssetRow's dividers have a clear boundary to sit inside of,
    // rather than floating on the card's bare background — same pattern
    // Trade Hub's idea feed uses for this exact content type.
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
    rationale: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20, paddingHorizontal: spacing.md },
    footerRow: {
      flexDirection: 'row',
      marginTop: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs + 2,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.hairline,
      // Two meters (label, bar, value) need ~185 each: on a phone they wrap onto two lines instead of running into each other.
      flexWrap: 'wrap',
      columnGap: spacing.lg,
      rowGap: spacing.xs,
    },
    meter: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
    meterLabel: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary, letterSpacing: 0.1 },
    meterSegments: { flexDirection: 'row', gap: 3 },
    meterSegment: { width: 14, height: 4, borderRadius: 2 },
    meterValue: { fontSize: FS.caption, fontWeight: '600', color: colors.textSecondary },
    // A failed search is a notice, not an injury or a loss: amber, never red.
    error: { color: colors.warning, textAlign: 'center', paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
    hint: { fontSize: FS.bodySm, color: colors.textSecondary, marginBottom: spacing.sm },
  });
}
