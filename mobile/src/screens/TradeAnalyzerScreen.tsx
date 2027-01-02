import NotReadyState from '../components/NotReadyState';
import { PICKS_READ_FAILED, picksUnread } from '../lib/picksRead';
import { tradeAnalyzerReasonMessage } from '../lib/notReadyPages';
import { dropAssetsNotOnPartner, heldAssetsLine, partnerChangeLine, remapHeldAssets, type HeldAssets } from '../lib/heldAssets';
import { bandColor } from '../lib/verdictToneTheme';
import { TRADE_SIDE_LABEL } from '../lib/tradeSideLabels';
import ExchangeSide from '../components/ExchangeSide';
import InjuryTimingNote from '../components/InjuryTimingNote';
import LineupModelSurface from '../components/LineupModelSurface';
import { injuryLineFor, lineupSigmaLabel } from '../lib/dataSurface';
import { dropRepeatedSentences, shortSummary } from '../lib/verdictText';
import { cautionDetail, verdictCautions } from '../lib/tradeCautions';
import NextSteps from '../components/NextSteps';
import ShareToCommunityToggle from '../components/ShareToCommunityToggle';
import type { SharedTradeAssetInput } from '../lib/sharedTrades';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useScrollToTop } from '@react-navigation/native';
import {
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import PressableScale from '../components/PressableScale';
import PostureChip from '../components/PostureChip';
import AppText from '../components/AppText';
import ErrorState from '../components/ErrorState';
import UnresolvedAssets from '../components/UnresolvedAssets';
import { unresolvedHeld, type HeldAsset, type UnresolvedAsset } from '../lib/tradeUnresolved';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import StanceUnreadStrip from '../components/StanceUnreadStrip';
import { LENS_LABELS } from '../components/EvaluationLensHeaderButton';
import Button from '../components/Button';
import KeyboardAvoid from '../components/KeyboardAvoid';
import LimitWall from '../components/LimitWall';
import { limitWallForReason, type LimitWallModel } from '../lib/limitWall';
import { useAuth } from '../context/AuthContext';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import { SkeletonPage } from '../components/Skeleton';
import GridBackground from '../components/GridBackground';
import InfoMark from '../components/InfoMark';
import SectionHeading from '../components/SectionHeading';
import SegmentedTabBar from '../components/SegmentedTabBar';
import MeterRow from '../components/ConfidenceMeter';
import TeamNameLink from '../components/TeamNameLink';
import TeamAvatar from '../components/TeamAvatar';
import ManagerTendenciesChips from '../components/ManagerTendenciesChips';
import MultiTeamTradePanel from '../components/MultiTeamTradePanel';
import { importedPlatformLabel, isEspnLeagueId, leagueServes } from '../lib/leaguePlatform';
import TradeSharePreviewModal from '../components/TradeSharePreviewModal';
import TradeOddsEffect from '../components/TradeOddsEffect';
import TradeValueBar from '../components/TradeValueBar';
import VerdictTrust from '../components/VerdictTrust';
import type { VerdictAssumptions } from '../lib/verdictTrust';
import type { RosterOverflow } from '../lib/api';
import { fetchMissingPlayersById, mergeSearchMatches, useLeaguePlayerSearchState } from '../lib/leaguePlayerSearch';
import { RosterOverflowNote } from '../components/SuggestedDrop';
import { TradeVerdictHero, ImpactTiles, FactRow } from '../components/TradeVerdictHero';
import {
  api,
  type DraftPickAsset,
  type RankedPlayer,
  type TeamProfile,
  type TradeVerdict,
} from '../lib/api';
import { useGmStance } from '../context/GmStanceContext';
import { useValuationLens } from '../context/ValuationLensContext';
import { useOrbClearance } from '../lib/orbLayout';
import SelectionActionBar from '../components/SelectionActionBar';
import { swipeLockProps } from '../components/swipeLock';
import { trackUse } from '../lib/analytics';
import { useLatestGate } from '../lib/useLatestGate';
import { toUserErrorMessage } from '../lib/errorMessages';
import { valueDirectionLabel } from '../lib/tradeValue';
import { dealSizeFor } from '../lib/tradeValueBands.generated';
import { formatTradeGain } from '../lib/liveDraft';
import { idpTradePoolPlayers } from '../lib/idpPresentation';
import { quickAddPlacement } from '../lib/tradeShortcuts';
import TradePickerSheet from '../components/TradePickerSheet';
import TradeScale from '../components/TradeScale';
import type { TradeCardAsset } from '../components/TradeCard';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import { pickToSheetItem, playerToSheetItem } from '../lib/tradeSheetItems';
import { selectedItems, type SheetItem } from '../lib/tradeSheetPicker';
import { offerPrefillKey, resolvePrefill, type OfferPrefill } from '../lib/tradeOffer';
import { handoffApplied } from '../lib/tradesTabs';
import { prefillKey } from '../lib/multiTeamIdeas';
import type { MultiTransfer } from '../lib/multiTeamTrade';
import { useExperienceCopy } from '../context/ExperienceLevelContext';
import ValuesCredit from '../components/ValuesCredit';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { pickCompactLabel, pickProjectionLine } from '../lib/tradeIdeaPick';
import { FOOTER_SCROLL } from '../lib/footerScroll';

// Prop-driven now (TradesScreen owns the single `Trades` route and hosts
// this screen as one of its tabs) — leagueId/leagueName/navigation arrive as
// plain props instead of via route.params, but `navigation` is still the
// real root-stack navigation prop, used exactly as before for PlayerDetail/
// PickDetail/Paywall.
type TradeAnalyzerNavigation = NativeStackNavigationProp<RootStackParamList>;

interface Props {
  leagueId: string;
  leagueName: string;
  navigation: TradeAnalyzerNavigation;
  /** PlayerDetail / Players "Add to Trade" (tap-depth audit #1): filed on
   * the right side once rosters load, owning team selected, and the active
   * side moved to the empty one. */
  /** The navigation that opened this tab (the Trades route params): a new one re-applies a hand-off even with equal content. */
  presetToken?: unknown;
  quickAddPlayer?: RankedPlayer;
  /** A built offer ("Build an offer"): loaded once into both sides so it can
   * be tweaked, regraded and shared. Ids not in this league are skipped. */
  offerPrefill?: OfferPrefill;
  /** A 3-team trade (a Trade Hub idea): opens the Multi-team builder with it loaded and graded. */
  multiPrefill?: MultiTransfer[];
  /** True while this tab is the one showing (the Trades host keeps all tabs mounted): a stale roster is re-read when it turns true. */
  active?: boolean;
}
type Side = 'send' | 'receive';


// modules/trade_offer_analyzer.py's only three confidence strings — mapped
// to a ring fill so "how sure is the model" reads as a glanceable number
// instead of just an adjective next to a wall of text.
const CONFIDENCE_PERCENT: Record<string, number> = {
  'high confidence': 90,
  'moderate confidence': 60,
  'close call': 35,
};

function confidencePercent(confidence: string): number {
  return CONFIDENCE_PERCENT[confidence.toLowerCase()] ?? 50;
}

// Ring level (1-3). With the lineup model the label comes from a computed
// P(direction is right); older servers only send the three label strings.
function confidenceLevel(verdict: TradeVerdict): 1 | 2 | 3 {
  if (verdict.confidence_pct != null) {
    return verdict.confidence_pct >= 88 ? 3 : verdict.confidence_pct >= 70 ? 2 : 1;
  }
  const pct = confidencePercent(verdict.confidence);
  return pct >= 80 ? 3 : pct >= 50 ? 2 : 1;
}

// Signed lineup points: one decimal under 10, none above ("+4.2", "-92").
function formatLineupPoints(points: number): string {
  const rounded = Math.abs(points) < 10 ? Math.round(points * 10) / 10 : Math.round(points);
  return `${rounded > 0 ? '+' : rounded < 0 ? '-' : ''}${Math.abs(rounded)}`;
}

function playerScore(player: RankedPlayer): number {
  return typeof player.score === 'number' ? player.score : 0;
}

const NOT_READY_MESSAGES: Record<string, string> = {
  assets_unresolved:
    'Some players or picks in this package could not be found, so no verdict was given (a verdict on part of a trade would be misleading). Remove them and try again.',
};

interface OtherTeam {
  rosterId: string;
  ownerName: string;
  /** Team name for the multi-team builder (falls back to the owner). */
  teamName: string;
  avatarId: string | null;
  playerIds: Set<string>;
}

const ALL_TEAMS_ID = '__all__';
/** Rosters older than this are re-read when the Analyzer tab is shown again. */
const ROSTERS_FRESH_MS = 60_000;

export default function TradeAnalyzerScreen({ leagueId, leagueName, navigation, presetToken, quickAddPlayer, offerPrefill, multiPrefill, active = true }: Props) {

  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const loadedAt = useRef(0);
  // The league and lens the values on screen belong to.
  const loadedFor = useRef('');
  const [notReadyReason, setNotReadyReason] = useState<string | null>(null);
  const [myRosterIds, setMyRosterIds] = useState<Set<string>>(new Set());
  const [myRosterId, setMyRosterId] = useState('');
  const [otherTeams, setOtherTeams] = useState<OtherTeam[]>([]);
  const [myTeam, setMyTeam] = useState<{ name: string; avatarId: string | null }>({ name: 'Your team', avatarId: null });
  // Two teams (Full Analysis / Quick Compare) or a 3 to 6 team trade. Imported
  // (ESPN, MFL, ...) leagues only get the two team Analyzer.
  const [multiMode, setMultiMode] = useState(Boolean(multiPrefill?.length));
  const multiPrefillKey = multiPrefill?.length ? prefillKey(multiPrefill) : '';
  // A new idea opened while this tab is already mounted switches to Multi-team.
  useEffect(() => {
    if (multiPrefillKey) setMultiMode(true);
  }, [multiPrefillKey]);
  const multiTeamAvailable = !isEspnLeagueId(leagueId);
  const [selectedTeamId, setSelectedTeamId] = useState<string>(ALL_TEAMS_ID);
  const [rankings, setRankings] = useState<RankedPlayer[]>([]);
  const [allPicks, setAllPicks] = useState<DraftPickAsset[]>([]);
  const [sendIds, setSendIds] = useState<RankedPlayer[]>([]);
  const [receiveIds, setReceiveIds] = useState<RankedPlayer[]>([]);
  const [sendPicks, setSendPicks] = useState<DraftPickAsset[]>([]);
  const [receivePicks, setReceivePicks] = useState<DraftPickAsset[]>([]);
  // Which side's piece-picker sheet is open (tap a side to open it), and its search text for server-side matches.
  const [sheetSide, setSheetSide] = useState<Side | null>(null);
  const [sheetSearch, setSheetSearch] = useState('');
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const copy = useExperienceCopy();
  // Quick Compare: an instant, client-side players-only value readout that
  // folds in what used to be the standalone Trade Calculator screen. Picks
  // never supported Trade Calculator, so they're force-excluded below.
  const [quickMode, setQuickMode] = useState(false);
  // Read-only here: stance is changed from the header button only.
  const { strategy } = useGmStance(leagueId);
  const { lens, lensReady } = useValuationLens(leagueId);
  const [analyzing, setAnalyzing] = useState(false);
  const [verdict, setVerdict] = useState<TradeVerdict | null>(null);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  // The ids the server could not find in the last answer (players and picks as sent); named and removable under the message.
  const [unresolvedIds, setUnresolvedIds] = useState<string[]>([]);
  const [limitWall, setLimitWall] = useState<LimitWallModel | null>(null);
  const { isGuest } = useAuth();
  const [planningNote, setPlanningNote] = useState('');
  const [roleNotes, setRoleNotes] = useState<string[]>([]);
  const [roleNotesLocked, setRoleNotesLocked] = useState(false);
  const [assumptions, setAssumptions] = useState<VerdictAssumptions | null>(null);
  const [rosterOverflow, setRosterOverflow] = useState<RosterOverflow | null>(null);
  // Said when a re-read of the rosters took a held player or pick out of the trade (cleared by the person's next edit).
  const [heldNote, setHeldNote] = useState('');

  const orbClearance = useOrbClearance();

  // The ONE way a verdict is retired: the verdict and everything that was said about it (role notes and their Pro lock, the
  // planning note, the assumptions line, the roster-overflow note) go together, so a previous trade's notes never sit under
  // a new trade. Every edit, stance or lens change, and partner change calls this and nothing else.
  const clearVerdict = useCallback(() => {
    setVerdict(null);
    setPlanningNote('');
    setRoleNotes([]);
    setRoleNotesLocked(false);
    setAssumptions(null);
    setRosterOverflow(null);
  }, []);

  // A verdict is analyzed under one stance/lens, so it goes stale the
  // moment either changes. The removed in-page strategy pills cleared it
  // inline; the header buttons can change stance/lens from anywhere, so
  // watch both values instead. (No-op on first render — `verdict` starts
  // null.)
  useEffect(() => {
    clearVerdict();
  }, [strategy, lens, clearVerdict]);
  // The same for the partner: a verdict graded for one team never sits under another.
  useEffect(() => {
    clearVerdict();
  }, [selectedTeamId, clearVerdict]);

  // Another partner: what you receive must come from that team, so a player or pick it does not have is taken out, and said so.
  const choosePartner = (rosterId: string) => {
    setSelectedTeamId(rosterId);
    const team = otherTeams.find((t) => t.rosterId === rosterId);
    const change = dropAssetsNotOnPartner(heldRef.current, team ? rosterId : '', team?.playerIds ?? new Set<string>());
    if (change.dropped.length > 0) {
      setReceiveIds(change.held.receive);
      setReceivePicks(change.held.receivePicks);
    }
    setHeldNote(partnerChangeLine(change.dropped, team?.teamName ?? ''));
  };

  // Entering Quick Compare must never leave an ambiguous state: force
  // players-only (picks never entered Trade Calculator's pool), drop any
  // picks already staged from Full Analysis, and clear any stale verdict
  // from a previous full-analysis run.
  useEffect(() => {
    if (!quickMode) return;
    setSendPicks([]);
    setReceivePicks([]);
    clearVerdict();
  }, [quickMode, clearVerdict]);

  // Ids carried in by a deep link/prefill may be ranked below the top-300 window;
  // the load below resolves them by exact id. A ref so a new prefill does not refetch everything.
  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  useScrollToTop(scrollRef);
  const prefillIdsRef = useRef<string[]>([]);
  // What the trade holds right now, for the re-read to re-map by id (and to fetch held players ranked below the window).
  const heldRef = useRef<HeldAssets<RankedPlayer, DraftPickAsset>>({ send: [], receive: [], sendPicks: [], receivePicks: [] });
  // Whether a grade is on screen when a re-read lands: "the earlier grade was cleared" is only said when there was one.
  const gradedRef = useRef(false);
  gradedRef.current = verdict !== null;
  heldRef.current = { send: sendIds, receive: receiveIds, sendPicks, receivePicks };
  prefillIdsRef.current = [
    quickAddPlayer?.player_id ?? '',
    ...(offerPrefill ? [...offerPrefill.send, ...offerPrefill.receive] : []),
    ...(multiPrefill ?? []).filter((t) => t.type === 'player').map((t) => t.id),
    ...heldRef.current.send.map((p) => p.player_id),
    ...heldRef.current.receive.map((p) => p.player_id),
  ].filter(Boolean);

  useEffect(() => {
    if (!lensReady) return undefined;
    let cancelled = false;
    // A new league lens (or "Try again" / "Check again") reads everything again: drop the last failure and the last "not ready" note first.
    // The "not ready" note stays on screen until the new answer lands (cleared below only when the roster is found), so
    // "Check again" never flashes the full page between answers.
    setError(null);
    setRefreshFailed(false);
    (async () => {
      try {
        const [myRoster, rankingsResult, usersResult, rostersResult, picksResult, teamProfilesResult, idpResult] = await Promise.all([
          api.getMyRoster(leagueId),
          api.getLeagueRankings(leagueId, { lens, limit: 300 }),
          api.getLeagueUsers(leagueId),
          api.getLeagueRosters(leagueId),
          api.getLeagueDraftPicks(leagueId, { lens }).catch(() => ({ ok: true as const, picks: [], reason: PICKS_READ_FAILED })),
          // Same team-profiles endpoint TeamsScreen/MyTeamScreen use for
          // `TeamAvatar` — avatar_id already has the server's real
          // roster-metadata -> user-metadata fallback chain baked in
          // (modules.sleeper.get_league_roster_profiles), unlike reading a
          // raw Sleeper user's `avatar` field directly.
          api.getLeagueTeamProfiles(leagueId).catch(() => ({ ok: true as const, profiles: {} })),
          // IDP leagues only (`idp: false` otherwise); a failure leaves offense untouched.
          leagueServes(leagueId, '/idp/values') ? api.getLeagueIdpValues(leagueId, { includeBelow: true }).catch(() => null) : Promise.resolve(null),
        ]);
        if (cancelled) return;

        let myId = '';
        let mineNow: Set<string> | null = null;
        if (myRoster.reason) {
          setNotReadyReason(myRoster.reason);
        } else {
          setNotReadyReason(null);
          const players = Array.isArray(myRoster.roster?.players) ? (myRoster.roster!.players as unknown[]) : [];
          mineNow = new Set(players.map(String));
          setMyRosterIds(mineNow);
          myId = String(myRoster.roster?.roster_id ?? '');
          setMyRosterId(myId);
        }
        setAllPicks(picksResult.picks);

        const usersById = new Map<string, string>();
        for (const user of usersResult.users) {
          const id = String(user.user_id ?? '');
          if (id) usersById.set(id, String(user.display_name ?? user.username ?? 'Unknown owner'));
        }
        const teamProfiles: Record<string, TeamProfile> = teamProfilesResult.profiles ?? {};
        const teams: OtherTeam[] = rostersResult.rosters
          .map((roster) => {
            const rosterId = String(roster.roster_id ?? '');
            const ownerId = String(roster.owner_id ?? '');
            const players = Array.isArray(roster.players) ? roster.players : [];
            return {
              rosterId,
              ownerName: usersById.get(ownerId) ?? 'Unclaimed team',
              teamName: teamProfiles[rosterId]?.team_name || usersById.get(ownerId) || 'Unclaimed team',
              avatarId: teamProfiles[rosterId]?.avatar_id ?? null,
              playerIds: new Set(players.map(String)),
            };
          })
          .filter((team) => team.rosterId && team.rosterId !== myId);
        setOtherTeams(teams);
        setMyTeam({ name: teamProfiles[myId]?.team_name || 'Your team', avatarId: teamProfiles[myId]?.avatar_id ?? null });

        const extras = await fetchMissingPlayersById(leagueId, lens, prefillIdsRef.current, rankingsResult.players);
        if (cancelled) return;
        const nextRankings = [...mergeSearchMatches(rankingsResult.players, extras), ...idpTradePoolPlayers(idpResult)];
        setRankings(nextRankings);
        // Held players and picks take the new read's values by id; one no longer where the trade needs him is taken out, and said so.
        if (mineNow) {
          const remap = remapHeldAssets(heldRef.current, {
            players: nextRankings,
            picks: picksUnread(picksResult.reason) ? null : picksResult.picks,
            myPlayerIds: mineNow,
            otherPlayerIds: new Set(teams.flatMap((team) => [...team.playerIds])),
            myRosterId: myId,
          }, (a, b) => {
            const x = a as RankedPlayer & DraftPickAsset;
            const y = b as RankedPlayer & DraftPickAsset;
            return x.pick_id !== undefined ? x.score === y.score : playerScore(x) === playerScore(y) && x.overall_rating === y.overall_rating;
          });
          const clearedGrade = remap.repriced && gradedRef.current;
          if (remap.changed) {
            setSendIds(remap.held.send);
            setReceiveIds(remap.held.receive);
            setSendPicks(remap.held.sendPicks);
            setReceivePicks(remap.held.receivePicks);
            clearVerdict();
          }
          setHeldNote(heldAssetsLine({ ...remap, repriced: clearedGrade }));
        }
        loadedAt.current = Date.now();
        loadedFor.current = `${leagueId}:${lens}`;
      } catch (err) {
        // A failed re-read keeps what is on screen (strip with Retry) only when it is this league's and this lens's data: another
        // lens's values must never sit under the new label.
        if (!cancelled) {
          if (loadedAt.current > 0 && loadedFor.current === `${leagueId}:${lens}`) setRefreshFailed(true);
          else {
            loadedAt.current = 0;
            setError(toUserErrorMessage(err, 'Failed to load trade data.'));
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [leagueId, lens, lensReady, reloadToken, clearVerdict]);
  const reload = () => {
    if (loadedAt.current === 0) setLoading(true);
    setReloadToken((n) => n + 1);
  };
  // Showing the tab again after a while re-reads the rosters (a trade or claim made elsewhere would otherwise stay out of date).
  useEffect(() => {
    if (active && loadedAt.current > 0 && Date.now() - loadedAt.current >= ROSTERS_FRESH_MS) setReloadToken((n) => n + 1);
  }, [active]);

  // "Add to Trade" quick-add — once per player id, after the first load
  // (needs myRosterIds/otherTeams to know whose player this is). Mirrors web
  // TradeAnalyzerContent's quickAddPlayerId; a player on no roster here is
  // simply not added (fail open). Prefers the freshly ranked row (current
  // lens score) over the one handed in by the caller.
  const appliedQuickAddId = useRef<unknown>(null);
  useEffect(() => {
    if (loading || !quickAddPlayer?.player_id) return;
    const applied = { token: presetToken, id: quickAddPlayer.player_id };
    if (appliedQuickAddId.current && handoffApplied(appliedQuickAddId.current as typeof applied, applied)) return;
    appliedQuickAddId.current = applied;
    const placement = quickAddPlacement(quickAddPlayer.player_id, myRosterIds, otherTeams);
    if (!placement) {
      setHeldNote('That player is not on a team in this league, so they were not added to the trade.');
      return;
    }
    const player = rankings.find((p) => p.player_id === quickAddPlayer.player_id) ?? quickAddPlayer;
    const addOnce = (prev: RankedPlayer[]) =>
      prev.some((p) => p.player_id === player.player_id) ? prev : [...prev, player];
    if (placement.side === 'send') {
      setSendIds(addOnce);
    } else {
      setReceiveIds(addOnce);
      if (placement.partnerRosterId) setSelectedTeamId(placement.partnerRosterId);
    }
    clearVerdict();
  }, [loading, quickAddPlayer, presetToken, myRosterIds, otherTeams, rankings, clearVerdict]);

  // "Build an offer" hand-off, once per offer, after the first load.
  const appliedOfferKey = useRef<unknown>(null);
  useEffect(() => {
    if (loading || !offerPrefill) return;
    const key = { token: presetToken, id: offerPrefillKey(offerPrefill) };
    if (appliedOfferKey.current && handoffApplied(appliedOfferKey.current as typeof key, key)) return;
    appliedOfferKey.current = key;
    const resolved = resolvePrefill(offerPrefill, rankings, allPicks);
    setSendIds(resolved.send);
    setReceiveIds(resolved.receive);
    setSendPicks(resolved.sendPicks);
    setReceivePicks(resolved.receivePicks);
    const owner = otherTeams.find((team) => resolved.receive.some((p) => team.playerIds.has(p.player_id)));
    if (owner) setSelectedTeamId(owner.rosterId);
    clearVerdict();
  }, [loading, offerPrefill, presetToken, rankings, allPicks, otherTeams, clearVerdict]);

  const hasAnyAssets =
    sendIds.length > 0 || receiveIds.length > 0 || sendPicks.length > 0 || receivePicks.length > 0;

  // `rankings` is the top-300 window; a rostered player ranked below it must still
  // be tradeable, so the sheet's search also asks the server.
  const [sheetSearchAttempt, setSheetSearchAttempt] = useState(0);
  const sheetSearchState = useLeaguePlayerSearchState(leagueId, lens, sheetSearch, { attempt: sheetSearchAttempt });
  const searchMatches = sheetSearchState.players;
  const pool = useMemo(() => mergeSearchMatches(rankings, searchMatches), [rankings, searchMatches]);

  // Items for the open sheet: the side's own pool (your roster, or the partner's / everyone else's), plus whatever
  // that side already holds so applying never drops a prefilled asset that sits outside the pool.
  const sheetItems = useMemo<SheetItem<RankedPlayer | DraftPickAsset>[]>(() => {
    if (!sheetSide) return [];
    const team = otherTeams.find((t) => t.rosterId === selectedTeamId);
    const players =
      sheetSide === 'send'
        ? pool.filter((p) => myRosterIds.has(p.player_id))
        : selectedTeamId === ALL_TEAMS_ID
          ? pool.filter((p) => !myRosterIds.has(p.player_id))
          : team
            ? pool.filter((p) => team.playerIds.has(p.player_id))
            : [];
    const pickPool =
      sheetSide === 'send'
        ? allPicks.filter((p) => p.owner_roster_id === myRosterId)
        : selectedTeamId === ALL_TEAMS_ID
          ? allPicks.filter((p) => p.owner_roster_id !== myRosterId)
          : allPicks.filter((p) => p.owner_roster_id === selectedTeamId);
    const held = sheetSide === 'send' ? { players: sendIds, picks: sendPicks } : { players: receiveIds, picks: receivePicks };
    const playerItems = [...new Map([...players, ...held.players].map((p) => [p.player_id, p])).values()].map(playerToSheetItem);
    const pickItems = [...new Map([...pickPool, ...held.picks].map((p) => [p.pick_id, p])).values()].map(pickToSheetItem);
    return [...playerItems, ...pickItems];
  }, [sheetSide, pool, allPicks, myRosterIds, myRosterId, otherTeams, selectedTeamId, sendIds, sendPicks, receiveIds, receivePicks]);

  const openSheet = (side: Side) => {
    setSheetSearch('');
    setSheetSide(side);
  };

  /** The sheet's Apply: replace this side's players and picks with the selection in one step. */
  const applySheet = (keys: string[]) => {
    if (!sheetSide) return;
    const chosen = selectedItems(sheetItems, keys);
    const players = chosen.filter((i) => i.kind === 'player').map((i) => i.ref as RankedPlayer);
    const pickList = chosen.filter((i) => i.kind === 'pick').map((i) => i.ref as DraftPickAsset);
    if (sheetSide === 'send') {
      setSendIds(players);
      setSendPicks(pickList);
    } else {
      setReceiveIds(players);
      setReceivePicks(pickList);
    }
    clearVerdict();
    setHeldNote('');
    setSheetSide(null);
  };

  const removeFromSide = (side: Side, id: string) => {
    if (side === 'send') {
      setSendIds((prev) => prev.filter((p) => p.player_id !== id));
      setSendPicks((prev) => prev.filter((p) => p.pick_id !== id));
    } else {
      setReceiveIds((prev) => prev.filter((p) => p.player_id !== id));
      setReceivePicks((prev) => prev.filter((p) => p.pick_id !== id));
    }
    clearVerdict();
    setHeldNote('');
  };

  const heldAssets = useMemo<HeldAsset[]>(
    () => [
      ...sendIds.map((p): HeldAsset => ({ id: p.player_id, name: p.name ?? '', side: 'send', kind: 'player' })),
      ...receiveIds.map((p): HeldAsset => ({ id: p.player_id, name: p.name ?? '', side: 'receive', kind: 'player' })),
      ...sendPicks.map((p): HeldAsset => ({ id: p.pick_id, name: p.label ?? '', side: 'send', kind: 'pick' })),
      ...receivePicks.map((p): HeldAsset => ({ id: p.pick_id, name: p.label ?? '', side: 'receive', kind: 'pick' })),
    ],
    [sendIds, receiveIds, sendPicks, receivePicks],
  );
  const unresolvedAssets = unresolvedHeld(unresolvedIds, heldAssets);
  // Removing the last one that could not be found clears the message, so the person can analyze again.
  const removeUnresolved = (asset: UnresolvedAsset) => {
    removeFromSide(asset.side, asset.id);
    const rest = unresolvedIds.filter((id) => id !== asset.id);
    setUnresolvedIds(rest);
    if (rest.length === 0) setAnalyzeError(null);
  };

  const applyCounterAction = () => {
    const action = verdict?.counter_action;
    if (!action || !action.player_id) return;
    if (action.asset_type === 'pick') {
      // Picks round-trip through `player_id` too (trade_analyzer_assembly.
      // pick_asset_from_mapping's `pick_id`, the same DraftPickAsset.pick_id
      // allPicks is already keyed on) — see the player branch below for
      // the original player-only version of this.
      if (action.action === 'remove_from_send') {
        setSendPicks((prev) => prev.filter((p) => p.pick_id !== action.player_id));
      } else if (action.action === 'add_to_receive') {
        const pick = allPicks.find((p) => p.pick_id === action.player_id);
        if (!pick) return;
        setReceivePicks((prev) => (prev.some((p) => p.pick_id === pick.pick_id) ? prev : [...prev, pick]));
      }
    } else if (action.action === 'remove_from_send') {
      setSendIds((prev) => prev.filter((p) => p.player_id !== action.player_id));
    } else if (action.action === 'add_to_receive') {
      const player = rankings.find((p) => p.player_id === action.player_id);
      if (!player) return;
      setReceiveIds((prev) => (prev.some((p) => p.player_id === player.player_id) ? prev : [...prev, player]));
    }
    clearVerdict();
  };

  // Quick Compare's instant readout — receive-side total minus send-side
  // total, players only (ports Trade Calculator's own delta calc). Never
  // server-computed: this is what lets Quick Compare stay instant and never
  // call api.postTradeAnalyzer.
  const quickCompareDelta = useMemo(
    () => receiveIds.reduce((sum, p) => sum + playerScore(p), 0) - sendIds.reduce((sum, p) => sum + playerScore(p), 0),
    [sendIds, receiveIds],
  );

  const quickCompareDealSize = useMemo(
    () =>
      dealSizeFor(
        sendIds.reduce((sum, p) => sum + playerScore(p), 0),
        receiveIds.reduce((sum, p) => sum + playerScore(p), 0),
      ),
    [sendIds, receiveIds],
  );

  const sendCount = sendIds.length + sendPicks.length;
  const receiveCount = receiveIds.length + receivePicks.length;
  const scalePlayer = (p: RankedPlayer): TradeCardAsset => ({
    key: `player:${p.player_id}`,
    player: { id: p.player_id, name: p.name ?? '', position: p.position ?? null, team: p.team ?? null, age: p.age ?? null },
    value: playerScore(p),
    ovr: p.overall_rating ?? null,
    onPress: () => openQuickView(p, { leagueId, leagueName, sourceLabel: 'Trade Analyzer' }),
    footer: (() => {
      const injury = injuryLineFor(verdict?.injury_lines, p.player_id);
      return injury ? <InjuryTimingNote line={injury} /> : null;
    })(),
  });
  const scalePick = (p: DraftPickAsset): TradeCardAsset => ({
    key: `pick:${p.pick_id}`,
    pickLabel: pickCompactLabel(p.label, p.season, p.round),
    pickDetail: pickProjectionLine({ projected_range: p.projected_pick_range, original_team_name: p.original_team_name, owner_team_name: p.owner_team_name }),
    value: p.score,
  });
  const sendScaleAssets = [...sendIds.map(scalePlayer), ...sendPicks.map(scalePick)];
  const receiveScaleAssets = [...receiveIds.map(scalePlayer), ...receivePicks.map(scalePick)];
  const canAnalyze = hasAnyAssets;
  const analyzeLabel = 'Analyze';
  const lensLabel = LENS_LABELS.find((o) => o.value === lens)?.label ?? 'Dynasty';

  // An answer only applies to the exact trade, stance and lens it was asked about: any edit retires the outstanding request.
  const analyzeGate = useLatestGate();
  const selectionKey = [
    sendIds.map((p) => p.player_id).join(','),
    receiveIds.map((p) => p.player_id).join(','),
    sendPicks.map((p) => p.pick_id).join(','),
    receivePicks.map((p) => p.pick_id).join(','),
    selectedTeamId,
    strategy,
    lens,
  ].join('|');
  useEffect(() => {
    analyzeGate.cancel();
    setAnalyzing(false);
  }, [analyzeGate, selectionKey]);

  const analyze = async () => {
    if (quickMode) return;
    const isCurrent = analyzeGate.begin();
    setAnalyzeError(null);
    setUnresolvedIds([]);
    setLimitWall(null);
    setAnalyzing(true);
    try {
      const result = await api.postTradeAnalyzer(leagueId, {
        sendPlayerIds: sendIds.map((p) => p.player_id),
        receivePlayerIds: receiveIds.map((p) => p.player_id),
        sendPickIds: sendPicks.map((p) => p.pick_id),
        receivePickIds: receivePicks.map((p) => p.pick_id),
        strategy,
        lens,
        partnerRosterId: selectedTeamId === ALL_TEAMS_ID ? '' : selectedTeamId,
      });
      if (!isCurrent()) return;
      setPlanningNote(result.planning_note ?? '');
      setRoleNotes(result.role_notes ?? []);
      setRoleNotesLocked(result.role_notes_locked === true);
      setAssumptions(result.assumptions ?? null);
      setRosterOverflow(result.roster_overflow ?? null);
      trackUse('trade_analyzer', 'evaluated', {
        leagueId,
        props: { result: result.verdict ? 'verdict' : 'no_verdict' },
      });
      if (result.verdict) {
        setVerdict(result.verdict);
      } else {
        const wall = limitWallForReason(result.reason, { info: result.limit, isGuest });
        if (wall) setLimitWall(wall);
        else {
          setAnalyzeError(tradeAnalyzerReasonMessage(result.reason, importedPlatformLabel(leagueId)) ?? NOT_READY_MESSAGES[result.reason] ?? 'Could not analyze this trade.');
          if (result.reason === 'assets_unresolved') setUnresolvedIds(result.assets?.unresolved_ids ?? []);
        }
      }
    } catch (err) {
      if (isCurrent()) setAnalyzeError(toUserErrorMessage(err, 'Could not analyze this trade.'));
    } finally {
      if (isCurrent()) setAnalyzing(false);
    }
  };

  // Values on screen belong to the league and lens they were read for; while another lens is still loading they are not shown
  // under the new lens's label (a failed read of it falls through to the error below).
  const valuesAreForAnotherLens = lensReady && loadedFor.current !== `${leagueId}:${lens}` && !error;
  if (loading || valuesAreForAnotherLens) {
    return <SkeletonPage label="Trade Analyzer" layout="detail" family="trades" />;
  }

  if (error && loadedAt.current === 0) {
    return (
      <View style={styles.center}>
        <ErrorState title="The trade analyzer didn't load" message={error} onRetry={reload} />
      </View>
    );
  }

  if (notReadyReason) {
    return (
      <View style={styles.center}>
        {refreshFailed ? <RefreshFailedStrip onRetry={reload} /> : null}
        <NotReadyState
          reason={notReadyReason}
          message={tradeAnalyzerReasonMessage(notReadyReason, importedPlatformLabel(leagueId)) ?? NOT_READY_MESSAGES[notReadyReason] ?? "Couldn't verify your roster in this league."}
          onRetry={reload}
        />
      </View>
    );
  }

  const header = (
    <View>
      {refreshFailed ? <RefreshFailedStrip onRetry={reload} /> : null}
      {quickMode ? null : <StanceUnreadStrip leagueId={leagueId} />}
      <SectionHeading
        title={quickMode ? 'Quick Compare' : 'Trade Analyzer'}
        info={
          <InfoMark
            label={quickMode ? 'Quick Compare' : 'the Trade Analyzer'}
            lines={[
              quickMode
                ? `Raw asset value only: ${leagueName}'s "${lensLabel}" valuations. Does not weigh roster fit or strategy, unlike the full Trade Analyzer.`
                : `The real accept / decline / counter verdict for ${leagueName}. Weighs asset value, starting lineup impact, roster needs, age, draft capital, and injury risk.`,
            ]}
          />
        }
      />

      <View style={styles.modeRow}>
        <SegmentedTabBar<'full' | 'quick' | 'multi'>
          options={[
            { key: 'full', label: 'Full Analysis' },
            { key: 'quick', label: 'Quick Compare' },
            ...(multiTeamAvailable ? [{ key: 'multi' as const, label: 'Multi-team' }] : []),
          ]}
          active={multiMode ? 'multi' : quickMode ? 'quick' : 'full'}
          onChange={(key) => {
            setMultiMode(key === 'multi');
            setQuickMode(key === 'quick');
          }}
        />
      </View>

      {otherTeams.length > 0 ? (
        <View style={styles.partnerBlock}>
          <AppText style={styles.partnerLabel}>TRADING WITH</AppText>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.partnerRow} keyboardShouldPersistTaps="handled" {...swipeLockProps}>
            <PressableScale
              accessibilityRole="button"
              accessibilityState={{ selected: selectedTeamId === ALL_TEAMS_ID }}
              style={[styles.pill, selectedTeamId === ALL_TEAMS_ID && styles.pillActive]}
              onPress={() => choosePartner(ALL_TEAMS_ID)}
            >
              <AppText style={[styles.pillText, selectedTeamId === ALL_TEAMS_ID && styles.pillTextActive]}>Any team</AppText>
            </PressableScale>
            {otherTeams.map((team) => (
              <PressableScale
                accessibilityRole="button"
                accessibilityState={{ selected: selectedTeamId === team.rosterId }}
                key={team.rosterId}
                style={[styles.teamPill, selectedTeamId === team.rosterId && styles.pillActive]}
                onPress={() => choosePartner(team.rosterId)}
              >
                {/* team-tap-exempt: a partner picker pill, tapping selects the trade partner (picker rule); the selected team's sheet opens from the link below */}
                <TeamAvatar avatarId={team.avatarId} name={team.teamName} seat={team.rosterId} size={16} />
                <AppText style={[styles.pillText, selectedTeamId === team.rosterId && styles.pillTextActive]}>
                  {team.ownerName}
                </AppText>
              </PressableScale>
            ))}
          </ScrollView>
          {selectedTeamId !== ALL_TEAMS_ID && otherTeams.some((t) => t.rosterId === selectedTeamId) ? (
            <TeamNameLink
              leagueId={leagueId}
              leagueName={leagueName}
              rosterId={selectedTeamId}
              name={otherTeams.find((t) => t.rosterId === selectedTeamId)?.teamName}
              avatarId={otherTeams.find((t) => t.rosterId === selectedTeamId)?.avatarId}
              showAvatar
              avatarSize={24}
              textStyle={styles.partnerLabel}
            />
          ) : null}
        </View>
      ) : null}

      {heldNote ? <AppText style={styles.planningNote}>{heldNote}</AppText> : null}

      {verdict && !quickMode && !multiMode ? (
        <TradeVerdictHero
          verdict={verdict}
          headerExtra={
            <InfoMark
              label="this verdict"
              beginnerOnly
              lines={[
                copy.verdictHelp(verdict.ui_verdict),
                copy.help('analyzerValueBalance') && `Trade score: ${copy.help('analyzerValueBalance')}`,
                copy.help('analyzerConfidence') && `Confidence: ${copy.help('analyzerConfidence')}`,
              ]}
            />
          }
        />
      ) : null}

      <TradeScale
        hideMeter={!quickMode}
        giveLabel={TRADE_SIDE_LABEL.send}
        getLabel={TRADE_SIDE_LABEL.receive}
        give={sendScaleAssets}
        get={receiveScaleAssets}
        addHint={{ give: 'Add from your roster', get: selectedTeamId === ALL_TEAMS_ID ? 'Add from any team' : `Add from ${otherTeams.find((t) => t.rosterId === selectedTeamId)?.ownerName ?? 'team'}` }}
        onAdd={(side) => openSheet(side === 'give' ? 'send' : 'receive')}
        onRemove={(side, key) => removeFromSide(side === 'give' ? 'send' : 'receive', key.slice(key.indexOf(':') + 1))}
        // The sticky SelectionActionBar is the one Analyze path (a second button here duplicated it).
        onSend={undefined}
        sending={analyzing}
        canSend={canAnalyze}
        sendLabel={analyzing ? 'Analyzing…' : analyzeLabel}
        buildingAction={
          quickMode ? undefined : canAnalyze ? (
            // The sticky SelectionActionBar below the list carries the submit; no second button here.
            <AppText style={styles.analyzeHint}>{sendCount} for {receiveCount} ready. Analyze from the bar below.</AppText>
          ) : (
            <AppText style={styles.analyzeHint}>Add players or picks to analyze.</AppText>
          )
        }
      />

      {!quickMode ? (
        <>
          {limitWall ? <LimitWall wall={limitWall} feature="trade_analyzer_weekly_limit" /> : null}
          {analyzeError ? <ErrorState title="Couldn't analyze this trade" message={analyzeError} onRetry={() => void analyze()} /> : null}
          <UnresolvedAssets assets={unresolvedAssets} onRemove={removeUnresolved} />
          {/* Past the trade deadline the analyzer stays open for offseason
              planning — this note just says the trade can't be sent yet. */}
          {planningNote ? <AppText style={styles.planningNote}>{planningNote}</AppText> : null}
          {roleNotes.length ? (
            <View style={styles.roleNotes}>
              <AppText style={styles.roleNotesTitle}>ROLE CHANGES (PRO)</AppText>
              {roleNotes.map((line) => (
                <AppText key={line} style={styles.roleNote}>
                  {line}
                </AppText>
              ))}
            </View>
          ) : null}
          {roleNotesLocked && !roleNotes.length ? (
            <View style={styles.roleNotesLock} testID="trade-role-notes-lock">
              <AppText style={styles.roleNote}>Pro: role changes for players in this trade</AppText>
              <Button label="See Pro" variant="primary" size="sm" onPress={() => navigation.navigate('Paywall')} />
            </View>
          ) : null}
          {verdict ? (
            <>
            <VerdictCard
              verdict={verdict}
              sendIds={sendIds}
              receiveIds={receiveIds}
              sendPicks={sendPicks}
              receivePicks={receivePicks}
              leagueId={leagueId}
              leagueName={leagueName}
              partnerTeamName={otherTeams.find((t) => t.rosterId === selectedTeamId)?.ownerName ?? ''}
              partnerRosterId={selectedTeamId === ALL_TEAMS_ID ? null : selectedTeamId}
              myRosterId={myRosterId || null}
              onBuildCounter={applyCounterAction}
            />
            {rosterOverflow ? <RosterOverflowNote overflow={rosterOverflow} /> : null}
            <VerdictTrust
              assumptions={assumptions}
              context={{
                surface: 'trade_analyzer',
                platform: Platform.OS === 'ios' ? 'ios' : 'android',
                leagueId,
                lens,
                strategy,
                sendIds: [...sendIds.map((p) => p.player_id), ...sendPicks.map((p) => p.pick_id)],
                receiveIds: [...receiveIds.map((p) => p.player_id), ...receivePicks.map((p) => p.pick_id)],
                verdictLabel: verdict.ui_verdict,
                confidence: verdict.confidence,
                valueDelta: verdict.value_delta,
                assumptionsLine: assumptions?.line ?? '',
              }}
            />
            </>
          ) : null}
        </>
      ) : null}

      {selectedTeamId !== ALL_TEAMS_ID ? (
        <ManagerTendenciesChips
          leagueId={leagueId}
          teamName=""
          rosterId={selectedTeamId}
        />
      ) : null}

      {quickMode ? (
        hasAnyAssets ? (
          <View style={styles.quickCompareSection}>
            <AppText style={styles.deltaLabel}>{valueDirectionLabel(quickCompareDelta, quickCompareDealSize)}</AppText>
            <TradeValueBar delta={quickCompareDelta} style={styles.verdictValueBar} />
          </View>
        ) : null
      ) : (
        <>
        </>
      )}

    </View>
  );

  if (multiMode && multiTeamAvailable) {
    const panelTeams = [
      { rosterId: myRosterId, name: myTeam.name, avatarId: myTeam.avatarId, playerIds: myRosterIds },
      ...otherTeams.map((team) => ({ rosterId: team.rosterId, name: team.teamName, avatarId: team.avatarId, playerIds: team.playerIds })),
    ];
    return (
      <KeyboardAvoid style={styles.root}>
        <GridBackground />
        <ScrollView {...FOOTER_SCROLL}
          ref={scrollRef}
          style={styles.container}
          contentContainerStyle={[styles.resultsList, { paddingBottom: orbClearance }]}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.modeRow}>
            <SegmentedTabBar<'full' | 'quick' | 'multi'>
              options={[
                { key: 'full', label: 'Full Analysis' },
                { key: 'quick', label: 'Quick Compare' },
                { key: 'multi', label: 'Multi-team' },
              ]}
              active="multi"
              onChange={(key) => {
                setMultiMode(key === 'multi');
                setQuickMode(key === 'quick');
              }}
            />
          </View>
          <MultiTeamTradePanel
            key={multiPrefillKey || 'builder'}
            prefill={multiPrefill}
            leagueId={leagueId}
            leagueName={leagueName}
            myRosterId={myRosterId}
            teams={panelTeams}
            rankings={rankings}
            picks={allPicks}
            lens={lens}
          />
          <ValuesCredit />
        </ScrollView>
      </KeyboardAvoid>
    );
  }

  return (
    <KeyboardAvoid style={styles.root}>
      <GridBackground />
      <ScrollView {...FOOTER_SCROLL}
        ref={scrollRef}
        style={styles.container}
        contentContainerStyle={[styles.resultsList, { paddingBottom: !quickMode && canAnalyze ? spacing.lg : orbClearance }]}
        keyboardShouldPersistTaps="handled"
      >
        {header}
        <ValuesCredit />
      </ScrollView>
      {/* Selection mode: the one sticky submit sits below the list, clear of the orb. */}
      {!quickMode ? <SelectionActionBar count={canAnalyze ? sendCount + receiveCount : 0} verb="Analyze trade" busy={analyzing} onPress={analyze} /> : null}
      {sheetSide ? (
        <TradePickerSheet
          key={sheetSide}
          title={sheetSide === 'send' ? TRADE_SIDE_LABEL.send : TRADE_SIDE_LABEL.receive}
          subtitle={
            sheetSide === 'send'
              ? 'From your roster'
              : selectedTeamId === ALL_TEAMS_ID
                ? 'From any team'
                : `From ${otherTeams.find((t) => t.rosterId === selectedTeamId)?.ownerName ?? 'team'}`
          }
          tone={sheetSide === 'send' ? 'danger' : 'success'}
          items={sheetItems}
          playersOnly={quickMode}
          initialSelected={[
            ...(sheetSide === 'send' ? sendIds : receiveIds).map((p) => `player:${p.player_id}`),
            ...(sheetSide === 'send' ? sendPicks : receivePicks).map((p) => `pick:${p.pick_id}`),
          ]}
          onApply={applySheet}
          onClose={() => setSheetSide(null)}
          onSearch={setSheetSearch}
          searching={sheetSearchState.pending}
          searchFailed={sheetSearchState.failed}
          onRetrySearch={() => setSheetSearchAttempt((n) => n + 1)}
          hideOnInfo
          onInfo={(item, restore) =>
            openQuickView(item.ref as RankedPlayer, { leagueId, leagueName, sourceLabel: 'Trade Analyzer', onClosed: restore })
          }
        />
      ) : null}
    </KeyboardAvoid>
  );
}

function toShareAssets(players: RankedPlayer[], picks: DraftPickAsset[]): SharedTradeAssetInput[] {
  return [
    ...players.map((p): SharedTradeAssetInput => ({
      asset_type: 'player',
      name: p.name ?? '',
      position: p.position ?? undefined,
      player_id: p.player_id,
    })),
    ...picks.map((p): SharedTradeAssetInput => ({ asset_type: 'pick', name: p.label ?? 'Draft pick' })),
  ];
}

function VerdictCard({
  verdict,
  sendIds,
  receiveIds,
  sendPicks,
  receivePicks,
  leagueId,
  leagueName,
  partnerTeamName,
  partnerRosterId,
  myRosterId,
  onBuildCounter,
}: {
  verdict: TradeVerdict;
  sendIds: RankedPlayer[];
  receiveIds: RankedPlayer[];
  sendPicks: DraftPickAsset[];
  receivePicks: DraftPickAsset[];
  leagueId: string;
  leagueName: string;
  partnerTeamName: string;
  /** The two teams' roster ids (their fixed seats), for the crest colour on the share card. */
  partnerRosterId: string | null;
  myRosterId: string | null;
  onBuildCounter: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [shareOpen, setShareOpen] = useState(false);
  // The card itself stays neutral: semantic colour is only on the verdict chip, never a red border or glow.
  const cardAccent = colors.accent;
  // The lineup sentence used to print twice (lineup explanation + rationale).
  // Default view shows a one-sentence summary; the rest is behind Read more.
  const lineupExplanation = verdict.lineup_model?.explanation ?? '';
  const summary = shortSummary(verdict.rationale || lineupExplanation);
  const rationaleRest = dropRepeatedSentences(verdict.rationale ?? '', [summary]);
  const lineupRest = dropRepeatedSentences(lineupExplanation, [summary, verdict.rationale ?? '']);
  const alternatePackages = verdict.alternate_packages ?? [];
  const weakest = verdict.lineup_model?.worst_position ?? '';
  const riskLine = shortSummary(verdict.risk_summary ?? '');
  const confidenceText = `${verdict.confidence}${verdict.confidence_pct != null ? ` (${Math.round(verdict.confidence_pct)}%)` : ''}`;
  const whyLabel = verdict.rationale_label === 'The trade-off' ? 'Trade-off' : 'Why';
  // Recorded alongside the share so the quiet Trade Outcomes result sweep
  // can re-value these same players under the same lens later.
  const { lens } = useValuationLens(leagueId);

  return (
    <View style={styles.verdictBody} testID="verdict-body">
      <ImpactTiles verdict={verdict} />

      {summary ? (
        <FactRow label={whyLabel} color={colors.accent} summary={summary} testID="verdict-why">
          {verdict.band !== verdict.ui_verdict ? <AppText style={styles.verdictText}>{verdict.band}</AppText> : null}
          {verdict.rationale_label ? <AppText style={styles.verdictText}>{verdict.rationale_label}</AppText> : null}
          {rationaleRest ? <AppText style={styles.verdictText}>{rationaleRest}</AppText> : null}
          {lineupRest ? <AppText style={styles.lineupWarningDetail}>{lineupRest}</AppText> : null}
          {verdict.roster_summary ? <AppText style={styles.verdictText}>{`Roster impact: ${verdict.roster_summary}`}</AppText> : null}
          {verdict.strategy_summary ? <AppText style={styles.verdictText}>{`Strategy fit: ${verdict.strategy_summary}`}</AppText> : null}
          {verdict.posture_note ? <AppText style={styles.verdictText}>{verdict.posture_note}</AppText> : null}
        </FactRow>
      ) : null}
      {riskLine || weakest || verdict.confidence ? (
        <FactRow
          label="Risks"
          color={colors.warning}
          testID="verdict-risks"
          summary={`${riskLine}${weakest ? ` ${weakest} becomes your weakest spot.` : ''} ${confidenceText}.`.trim()}
        >
          {verdict.risk_summary ? <AppText style={styles.verdictText}>{verdict.risk_summary}</AppText> : null}
          <MeterRow
            label="CONFIDENCE"
            value={verdict.confidence_pct != null ? `${verdict.confidence} (${Math.round(verdict.confidence_pct)}%)` : verdict.confidence}
            level={confidenceLevel(verdict)}
            color={cardAccent}
          />
        </FactRow>
      ) : null}

      {verdict.posture ? <PostureChip posture={verdict.posture} /> : null}
      {verdictCautions(verdict).map((caution) => (
        <View
          key={caution.code}
          testID="verdict-caution"
          accessibilityLabel={`Caution: ${caution.tag}`}
          style={[styles.lineupWarning, { borderLeftColor: colors.warning }]}
        >
          <AppText style={styles.lineupWarningHeadline}>{caution.tag}</AppText>
          <AppText style={styles.lineupWarningDetail}>{cautionDetail(caution, verdict.band)}</AppText>
        </View>
      ))}
      {(verdict.lineup_warnings ?? []).map((warning) => (
        <View
          key={`${warning.code}-${warning.position}`}
          accessibilityRole={warning.severity === 'critical' ? 'alert' : undefined}
          style={[styles.lineupWarning, { borderLeftColor: colors.warning }]}
        >
          <AppText style={styles.lineupWarningHeadline}>{warning.headline}</AppText>
          <AppText style={styles.lineupWarningDetail}>{warning.detail}</AppText>
        </View>
      ))}

      <View style={styles.verdictActions} testID="verdict-actions">
        {verdict.counter_action ? (
          <View style={styles.verdictAction}>
            <Button label="Counter" onPress={onBuildCounter} />
          </View>
        ) : null}
        <View style={styles.verdictAction}>
          <Button label="Share" variant="secondary" onPress={() => setShareOpen(true)} />
        </View>
      </View>

      {verdict.lineup_model ? (
        <View testID="lineup-model" style={styles.lineupModel}>
          <AppText style={styles.lineupModelLabel}>LINEUP IMPACT</AppText>
          <AppText
            style={[
              styles.lineupModelHeadline,
              verdict.posture_assessment?.lineup_costly && { color: bandColor(colors, 'caution') },
            ]}
          >
            {formatLineupPoints(verdict.lineup_model.points.ros_delta)}
            {lineupSigmaLabel(verdict.lineup_model) ? ` ${lineupSigmaLabel(verdict.lineup_model)}` : ''} lineup pts over Weeks{' '}
            {verdict.lineup_model.weeks.first}-{verdict.lineup_model.weeks.last} (
            {formatLineupPoints(verdict.lineup_model.points.this_week_delta)} this week)
          </AppText>
          <LineupModelSurface model={verdict.lineup_model} />
        </View>
      ) : null}
      <TradeOddsEffect
        leagueId={leagueId}
        send={sendIds}
        receive={receiveIds}
        hasPicks={sendPicks.length > 0 || receivePicks.length > 0}
      />
      {alternatePackages.length > 0 ? (
        <View testID="alternate-packages" style={styles.lineupModel}>
          <AppText style={styles.lineupModelLabel}>
            {alternatePackages.every((pkg) => pkg.clears_bar === false) ? 'CLOSEST COUNTER' : 'TRY THIS INSTEAD'}
          </AppText>
          {alternatePackages.map((pkg, index) => (
            <View key={`${pkg.label}-${index}`} style={styles.lineupWarning}>
              <AppText style={styles.lineupWarningHeadline}>
                {pkg.label} ({pkg.ui_verdict || pkg.band})
              </AppText>
              {pkg.why ? <AppText style={styles.lineupWarningDetail}>{pkg.why}</AppText> : null}
              <ExchangeSide side="send" assets={pkg.send_assets} />
              <ExchangeSide side="get" assets={pkg.receive_assets} />
              <AppText style={styles.lineupModelFootnote}>Trade score {formatTradeGain(pkg.trade_score ?? pkg.value_delta)}</AppText>
            </View>
          ))}
        </View>
      ) : verdict.counter_search?.status === 'none' ? (
        <AppText testID="no-counter-found" style={styles.verdictText}>
          {verdict.counter_search.message || 'No better package found.'}
        </AppText>
      ) : null}
      <ShareToCommunityToggle
        key={[...sendIds, ...receiveIds].map((p) => p.player_id).join('|') + [...sendPicks, ...receivePicks].map((p) => p.pick_id).join('|') + verdict.band}
        verdict={verdict}
        send={toShareAssets(sendIds, sendPicks)}
        receive={toShareAssets(receiveIds, receivePicks)}
      />

      <NextSteps title="Want other options?" steps={['trade-finder', 'trade-hub']} leagueId={leagueId} leagueName={leagueName} />

      <AppText style={styles.replyNote}>Reply to your partner directly. There is no in-app accept.</AppText>

      <TradeSharePreviewModal
        visible={shareOpen}
        onClose={() => setShareOpen(false)}
        leagueId={leagueId}
        leagueName={leagueName}
        partnerTeamName={partnerTeamName}
        partnerRosterId={partnerRosterId}
        myRosterId={myRosterId}
        verdict={verdict}
        sendPicks={sendPicks}
        receivePicks={receivePicks}
        sendPlayers={sendIds}
        receivePlayers={receiveIds}
        valuationLens={lens}
      />
    </View>
  );
}

/**
 * One side (You Send / You Receive) of the trade being built — the same
 * Send/Receive card language Trade Hub/Trade Finder use for a proposed
 * trade's asset lists (§30), just editable here: each row's own tap removes
 * it instead of opening detail, and tapping anywhere on the card (not just
 * the label row) makes this side the active add target for the search list
 * below. The card itself is the touchable, so nested per-item rows (each a
 * TouchableOpacity in their own right) still win their own taps for removal
 * — RN resolves the responder to the deepest touchable under the finger.
 */
function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    verdictBandGroup: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
    verdictBody: { gap: spacing.sm, marginBottom: spacing.md },
    verdictActions: { flexDirection: 'row', gap: spacing.sm, alignItems: 'stretch' },
    verdictAction: { flex: 1, minWidth: 0 },
  replyNote: { fontSize: FS.caption, color: colors.textSecondary },
  root: { flex: 1, backgroundColor: 'transparent' },
  container: { flex: 1, backgroundColor: 'transparent', padding: spacing.lg },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
    padding: spacing.xl,
  },
  disclaimer: { fontSize: FS.label, color: colors.textSecondary, marginBottom: spacing.md, lineHeight: 18 },
  notReadyText: { textAlign: 'center', color: colors.textSecondary, lineHeight: 20 },
  modeRow: { marginBottom: spacing.sm },
  sidesRow: { flexDirection: 'column', gap: spacing.sm, marginBottom: spacing.sm },
  // The side panel is a drop target, so it needs a visible edge even when
  // inactive — a `surface` fill alone is only 1.09 against `background`.
  // The 2pt width is unchanged between states; only the color swaps.
  side: {
    flex: 1,
    backgroundColor: colors.glass,
    borderRadius: radii.md,
    borderWidth: 2,
    borderColor: colors.glassBorder,
    padding: spacing.md,
    minHeight: 80,
  },
  sideActive: { borderColor: colors.accent },
  sideLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: spacing.sm },
  sideDot: { width: 7, height: 7, borderRadius: 3.5 },
  sideLabel: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
  sideLabelActive: { color: colors.accent },
  sideEmpty: { fontSize: FS.label, color: colors.textSecondary, fontStyle: 'italic' },
  // Nested inside `side` (a `surface` panel): step *up* the ramp rather than
  // down, so the asset group reads as a raised token instead of a hole
  // punched in the panel at near-identical luminance — same treatment Trade
  // Hub/Trade Finder give their own exchange-side surfaces.
  sideAssetSurface: {
    backgroundColor: colors.backgroundElevated,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
  },
  partnerBlock: { marginBottom: spacing.sm, gap: spacing.xs },
  partnerLabel: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1, color: colors.textTertiary },
  partnerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingVertical: 2 },
  pill: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.glassBorder,
  },
  // Same pill as above, plus the leading TeamAvatar other-team filter pills
  // show next to the owner name — "All Teams" keeps the plain `pill` style
  // since it has no single team/avatar to show.
  teamPill: {
    maxWidth: 240,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.glassBorder,
  },
  pillActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  pillText: { flexShrink: 1, fontSize: FS.label, fontWeight: '600', color: colors.textSecondary },
  pillTextActive: { color: colors.onAccent },
  analyzeButton: { marginBottom: spacing.sm },
  analyzeHint: { color: colors.textTertiary, fontSize: FS.label, marginBottom: spacing.md },
  // Quick Compare's instant readout — same label + bar shape as the full
  // verdict's value strip (below), just driven by a client-computed delta.
  quickCompareSection: { marginBottom: spacing.md },
  deltaLabel: {
    textAlign: 'center',
    fontSize: FS.body,
    fontWeight: '600',
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  // AnimatedCard already supplies the surface fill/radius/border/shadow —
  // this just adds the tone-colored left rail and the card's own spacing.
  verdictCard: {
    borderLeftWidth: 4,
    marginBottom: spacing.md,
  },
  // Extra left-rail weight for the SMASH ACCEPT / HARD DECLINE bands, on top
  // of AnimatedCard's own `glow` rim+shadow — the rail alone reads too close
  // to a normal verdict's 4pt rail once the glow is also present.
  verdictCardExtreme: { borderLeftWidth: 6 },
  // A solid, full-width tone-colored strip above the band — the one
  // "unmissable even at a glance" cue, distinct from every other card on
  // this screen which only ever gets a thin colored rail.
  extremeEyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.pill,
    marginBottom: spacing.sm,
  },
  extremeEyebrowText: { fontSize: FS.caption, fontWeight: '800', color: colors.onAccent, letterSpacing: 0.1 },
  verdictHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  verdictBand: { fontSize: FS.title, fontWeight: '800', marginBottom: spacing.xs },
  verdictBandExtreme: { fontSize: FS.headline },
  shareButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.glassBorder,
  },
  shareButtonText: { fontSize: FS.label, fontWeight: '600', color: colors.textSecondary },
  counterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    marginTop: spacing.sm,
    paddingVertical: spacing.sm,
    borderWidth: 1.5,
    borderColor: colors.accent,
  },
  counterButtonText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
  verdictHeroRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  verdictValueHero: { flex: 1 },
  verdictValueBar: { marginBottom: spacing.md },
  verdictMeter: { flexShrink: 0 },
  verdictSection: { marginTop: spacing.sm, flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  verdictGlyph: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  verdictSectionBody: { flex: 1, minWidth: 0, alignItems: 'flex-start', gap: 4 },
  verdictLabel: {
    fontSize: FS.caption,
    fontWeight: '700',
  },
  verdictText: { fontSize: FS.bodySm, color: colors.textPrimary, lineHeight: 20, flex: 1 },
  // The rationale is a full-width block under the hero strip now, not a
  // flex child sharing a row with the confidence ring.
  verdictRationale: { flex: 0 },
  lineupWarning: {
    marginTop: spacing.sm,
    padding: spacing.sm,
    borderLeftWidth: 4,
    backgroundColor: colors.warningMuted,
  },
  lineupWarningHeadline: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
  lineupWarningDetail: { fontSize: FS.label, color: colors.textSecondary, lineHeight: 19, marginTop: 2 },
  lineupModel: { marginTop: spacing.sm, gap: 2 },
  lineupModelLabel: { fontSize: FS.caption, fontWeight: '700', letterSpacing: 0.1, color: colors.textTertiary },
  lineupModelHeadline: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
  lineupModelFootnote: { fontSize: FS.caption, color: colors.textTertiary, marginTop: 2 },
  resultsList: { paddingBottom: spacing.xl },
  // A pick search row pairs DraftPickAssetRow (which owns the "add to
  // package" tap) with a separate "view pick detail" button — the outer row
  // carries the group divider so both children read as one continuous row.
  pickResultRow: { flexDirection: 'row', alignItems: 'center' },
  pickResultRowInner: { flex: 1 },
  pickResultDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  pickInfoButton: { marginLeft: spacing.sm },
  empty: { textAlign: 'center', color: colors.textSecondary, marginTop: spacing.xl },
  error: { color: colors.danger, textAlign: 'center', marginBottom: spacing.sm },
  planningNote: { color: colors.textSecondary, textAlign: 'center', lineHeight: 20, marginBottom: spacing.sm },
  roleNotes: { gap: spacing.xs, marginBottom: spacing.sm },
  roleNotesLock: { gap: spacing.sm, alignItems: 'flex-start', marginBottom: spacing.sm },
  roleNotesTitle: { fontSize: FS.caption, fontWeight: '700', letterSpacing: 0.1, color: colors.textTertiary },
  roleNote: { fontSize: FS.bodySm, lineHeight: 20, color: colors.textSecondary },
  });
}
