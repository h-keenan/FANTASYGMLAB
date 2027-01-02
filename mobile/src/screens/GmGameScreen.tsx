import React, { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import KeyboardAvoid from '../components/KeyboardAvoid';
import { ActivityIndicator, BackHandler, ScrollView, StyleSheet, View } from 'react-native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHeaderHeight } from '@react-navigation/elements';

import AppText from '../components/AppText';
import Button from '../components/Button';
import ConfirmInPlace from '../components/ConfirmInPlace';
import EmptyState from '../components/EmptyState';
import ErrorState from '../components/ErrorState';
import FadeInView from '../components/FadeInView';
import FilterDropdownButton from '../components/FilterDropdownButton';
import FrostedBackdrop from '../components/FrostedBackdrop';
import GridBackground from '../components/GridBackground';
import Input from '../components/Input';
import PremiumLock from '../components/PremiumLock';
import SectionHeading from '../components/SectionHeading';
import SegmentedTabBar from '../components/SegmentedTabBar';
import BottomPill from '../components/BottomPill';
import { closeOverlaysThen } from '../lib/afterOverlays';
import { usePlanVersion } from '../lib/planChange';
import { simConflictNotice } from '../lib/simConflict';
import { requestSimPlayerSearchFocus } from '../lib/simSearchFocus';
import { barPillBottomOffset } from '../lib/bottomBarMetrics';
import { simHubPresets } from '../lib/simHubPresets';
import { SIM_QUEUED_CLAIMS_QUERY, useSimQueuedClaims } from '../lib/simQueuedClaims';
import { SOLO_CAPS } from '../lib/simSource';
import SimActionBar from '../components/SimActionBar';
import { SimGameHeader, SimStatusChips } from '../components/SimGameHeader';
import { SimNotificationBell, useSimNotifications } from '../components/SimNotificationBell';
import SimGameOrb from '../components/SimGameOrb';
import { SkeletonCard, SkeletonSimHome, SkeletonText } from '../components/Skeleton';
import SettleGate from '../components/SettleGate';
import { SimDraftRecapView, SimGameDraft } from '../components/SimGameDraft';
import { SimWatchPlayback, SimWatchReportCard, SimWatchSliders } from '../components/SimWatch';
import { simWatchSliders } from '../lib/simWatch';
import { useSimCelebrations } from '../lib/useSimCelebrationsNative';
import { SimLeagueTab } from '../components/SimGameLeague';
import SimOffseasonBar from '../components/SimOffseasonBar';
import { SimGameOffseason } from '../components/SimGameOffseason';
import { SimHomeTab } from '../components/SimGameHome';
import { SimPlayerSheet } from '../components/SimGamePlayers';
import { SimPickSheet } from '../components/SimPickSheet';
import { type PickTapRef } from '../components/PlayerOpenContext';
import { SimNotice, SimOpenersProvider, SimPreviewBanner, SimRowAccordion, createSimStyles, type SimCtx } from '../components/SimGameParts';
import { simNoticeStore } from '../lib/simMoments';
import SimHub from '../components/SimHub';
import { SimDailyCard } from '../components/SimDailyViews';
import { commandBody, commandOutcome, sendOnce } from '../lib/simLeagues';
import { EMPTY_SOURCES, startHomeReads, type HomeSources } from '../lib/simHomePage';
import { publishHomeOffers } from '../lib/simSignals';
import { simMenuHero, simRulesParts } from '../lib/simSummaries';
import CompactModule from '../components/CompactModule';
import { Hero } from '../components/ModuleTemplates';
import { SimTeamSheet } from '../components/SimGameTeamSheet';
import HoldWhileClosing from '../components/HoldWhileClosing';
import { SimRealismModule } from '../components/SimRealism';
import { SimToResultBar, SimToResultView, SimToSheet, type SimToRequest } from '../components/SimToControl';
import { SimBlockToggle } from '../components/SimTradeBlock';
import { SimFinalView } from '../components/SimGameRecap';
import SimWeekRecapStory from '../components/SimRecapStory';
import { SimPlayersTab, SimTeamTab } from '../components/SimGameTeam';
import { SimTradesTab } from '../components/SimGameTrades';
import GlassCard from '../components/GlassCard';
import { MotionIn } from '../components/Motion';
import { DifficultyTiles, SetupCard, SetupChoiceRow, SetupField, SetupNote, SetupStepper, SetupStickyBar, SetupSummaryCard, SetupToggleGroup, SetupToggleRow, useSetupBarStacked } from '../components/SimSetupParts';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import { setPillBarPresent } from '../lib/bottomPillStore.ts';
import { useOrbClearance } from '../lib/orbLayout';
import { usePillState } from '../lib/useBottomPillContext.ts';
import { SIM_DIFFICULTY_FOOTNOTE, SIM_SETUP_STEPS, SIM_SETUP_TABS, simSetupCardSummaries, simSetupChips, simSetupHeadline, type SimSetupTab } from '../lib/simSetupView';
import { simGameChrome } from '../lib/simGameChrome';
import {
  SIM_DIFFICULTY_COPY,
  SIM_SCORING_LABELS,
  simAdvanceBlockers,
  simAdvanceLabel,
  simGameGate,
  simGameDeleteFailure,
  simGamePaywalled,
  simGameUnavailableCopy,
  simNewGameBlock,
  simSettingsSummary,
  simSetupAdvancedChanged,
  simSetupBlock,
  simSetupBody,
  simSetupCountOptions,
  simSetupDefaults,
  simSetupDynastyNote,
  simModeNeedsPro,
  simSetupModes,
  simSetupTaxiDefault,
  simStartNotice,
  simSetupSummary,
  simTeamNameChoices,
  simLeagueTeamLabel,
  SIM_NAME_CUSTOM,
  SIM_START_CONNECT_NOTE,
  SIM_START_LEAGUE_LABEL,
  SIM_START_LEAGUE_NOTE,
  SIM_START_NEW_LABEL,
  SIM_START_POINT_LABELS,
  SIM_START_POINT_NOTE,
  SIM_NAME_RANDOM,
  SIM_TEAM_NAME_MAX,
  SIM_TE_PREMIUM_LABELS,
  type SimDifficulty,
  type SimMode,
  type SimFlexType,
  type SimWrSlots,
  type SimTiebreaker,
  SIM_FLEX_TYPE_LABELS,
  SIM_WR_SLOTS_LABELS,
  SIM_TIEBREAKER_LABELS,
  type SimDraftRecap,
  type SimGame,
  type SimGameCreateBody,
  type SimGameDelta,
  type SimGameGate,
  SIM_DELTA_FRESH_MS,
  SIM_RECONCILE_MS,
  simApplyDelta,
  type SimGameLite,
  type SimGameOptionsResponse,
  type SimGamePlayer,
  type SimGamePreview,
  type SimGameTone,
  type SimScoring,
  type SimSetupState,
  type SimStartPoint,
  type SimWaiverClaim,
  simTradeSeedFor,
  type SimTradeSeed,
  type SimToResponse,
  simSeasonText,
  simGatePreview,
  simPreviewBannerVisible,
  simActionFailureMessage,
} from '../lib/simGame';
import { simToProgressLabel, simToRemaining } from '../lib/simTo';
import { simScrollKey, simShouldScrollTop, simTabAfterStageAction } from '../lib/simScroll';
import { useSimScrollKeeper } from '../lib/useSimScrollKeeperNative';
import { simAttachAchievements } from '../lib/simAchievements';
import { SIM_FLOW_INITIAL, simFlowReducer, simRecapsFromAdvance, type SimTab } from '../lib/simGameFlow';
import { takeSimStartSource, trackSimSeasonFinishedOnce, trackSimStarted, trackSimWeekAdvanced } from '../lib/simAnalytics';
import { useSimGameRequest } from '../lib/useSimGameRequest';
import { useSimLeagueTeams } from '../lib/useSimLeagueTeamPicker';
import { useSimSavedLeagues } from '../lib/useSimSavedLeagues';
import { simErrorText } from '../lib/simErrorText';
import { saveSimSetupDraft, takeSimSetupDraft } from '../lib/simSetupDraft';
import { spacing, type ThemeColors, FS, radii } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'GmGame'>;

const UPSELL_FALLBACK = {
  title: 'Your free season is complete',
  body: 'Fantasy Sim is free for 1 season: the draft, every week, the playoffs and your final grade. Pro unlocks more seasons, dynasty mode and mid-season starts.',
};

type FlowState = typeof SIM_FLOW_INITIAL;

/**
 * Fantasy Sim: the GM Game. Standalone and turn-based (no league). Mirrors
 * web-next's SimGameContent: the screens render from simGameStage /
 * simGameGate / simFlowReducer in lib/simGame*.ts (byte-identical twins), so
 * gating (premium_required is a 200 that did nothing, 409 = reload + retry)
 * behaves the same on both platforms.
 */
export default function GmGameScreen({ navigation, route }: Props) {
  // The pinned notice banner lives at the app root; leaving the Sim never leaves one of its notices behind.
  useEffect(() => () => simNoticeStore.clear(), []);
  const quickStart = route.params?.quickStart === true;
  const openGameId = route.params?.gameId ?? '';
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [flow, dispatch] = useReducer(simFlowReducer, SIM_FLOW_INITIAL);
  const [options, setOptions] = useState<SimGameOptionsResponse | null>(null);
  const [games, setGames] = useState<SimGameLite[]>([]);
  const [game, setGameState] = useState<SimGame | null>(null);
  const [preview, setPreview] = useState<SimGamePreview | null>(null);
  const [notice, setNotice] = useState<{ message: string; tone: SimGameTone } | null>(null);
  const [tick, setTick] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [sheetPlayer, setSheetPlayer] = useState<SimGamePlayer | null>(null);
  const [sheetTeam, setSheetTeam] = useState<string | null>(null);
  const [sheetPick, setSheetPick] = useState<PickTapRef | null>(null);
  const [draftRecap, setDraftRecap] = useState<{ recap: SimDraftRecap | null } | null>(null);
  const [simToOpen, setSimToOpen] = useState(false);
  const [simToResult, setSimToResult] = useState<SimToResponse | null>(null);
  const [simToRequest, setSimToRequest] = useState<SimToRequest | null>(null);
  const [simToBusy, setSimToBusy] = useState<string | null>(null);
  // Queued claims come from the game's own players read (lib/simQueuedClaims.ts), so a refresh or reopened game still lists them.
  const claimsGameId = game && (game.status === 'in_season' || game.status === 'playoffs') ? game.id : '';
  const [claims, setClaims] = useSimQueuedClaims(
    useCallback((signal: AbortSignal) => api.getSimGamePlayers(claimsGameId, SIM_QUEUED_CLAIMS_QUERY, signal), [claimsGameId]),
    claimsGameId,
    tick,
  );
  const [tradeSeed, setTradeSeed] = useState<SimTradeSeed | null>(null);
  const [advancing, setAdvancing] = useState(false);
  // A second Advance / Sim to tap before the first answers must do nothing (state alone is stale inside the same tick).
  const advancingRef = useRef(false);
  const [creating, setCreating] = useState(false);
  const creatingRef = useRef(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [managing, setManaging] = useState(false);
  // What the home shows besides your own saved games: each read is its own, a switched-off or failed one draws nothing (lib/simHomePage.ts).
  const [homeSources, setHomeSources] = useState<HomeSources>(EMPTY_SOURCES);
  useEffect(
    () =>
      startHomeReads(
        {
          daily: () => Promise.resolve(api.getDaily()),
          gauntlet: () => Promise.resolve(api.getGauntlet()),
          rankedOptions: () => Promise.resolve(api.getLeagueOptions()),
          lobbyOptions: () => Promise.resolve(api.getSimLobbyOptions()),
          myLeagues: () => Promise.resolve(api.listMyLeagues()),
          myLobbies: () => Promise.resolve(api.listMySimLobbies()),
          leagueHome: (id) => Promise.resolve(api.getLeagueHome(id)),
        },
        (next) => {
          // The header switcher's "needs you" dots reuse what this home learned (lib/simSignals.ts); it reads no league of its own.
          publishHomeOffers(next.offers);
          setHomeSources(next);
        },
      ),
    [],
  );
  const [setupSeed, setSetupSeed] = useState<SimSetupState | null>(null);

  const notify = useCallback((message: string, tone: SimGameTone = 'warning') => setNotice(message ? { message, tone } : null), []);
  // "I'm here" on Your turn: the league's check_in, sent once however many times a lost connection makes it go out (lib/simLeagues.ts sendOnce).
  const checkIn = useCallback(async (leagueId: string, week: number) => {
    try {
      const out = commandOutcome(await sendOnce(`${leagueId}:check_in:home`, (commandId) => api.sendLeagueCommand(leagueId, commandBody({ kind: 'check_in' }, week, commandId))));
      if (out.kind === 'done') {
        setHomeSources((cur) => {
          const rest = { ...cur.away };
          delete rest[leagueId];
          return { ...cur, away: rest };
        });
        notify('Got it. You are here.', 'success');
      } else notify(out.message, 'warning');
    } catch {
      notify('Could not reach the server. Try again.', 'warning');
    }
  }, [notify]);
  const goPaywall = useCallback(() => {
    closeOverlaysThen(() => navigation.navigate('Paywall'));
  }, [navigation]);

  const onGate = useCallback(
    (gate: SimGameGate) => {
      dispatch({ type: 'gate', gate });
      if (gate.kind === 'premium') setPreview(simGatePreview(gate));
      if (gate.kind === 'blocked') notify(gate.message, 'warning');
      if (gate.kind === 'unavailable') notify(simActionFailureMessage(null, gate), 'warning');
    },
    [notify],
  );

  const gameId = flow.gameId;
  // Resolves true when the game was read and applied (or there is nothing to read), false when the read failed.
  const fetchGame = useCallback(async (): Promise<boolean> => {
    if (!gameId) return true;
    try {
      const body = await api.getSimGame(gameId);
      if (body.game) {
        setGameState(body.game);
        dispatch({ type: 'game_updated', game: body.game });
        if (body.preview !== undefined) setPreview(body.preview ?? null);
        if (body.is_premium === true) dispatch({ type: 'dismiss_paywall' });
      }
      return true;
    } catch {
      return false; // the caller decides whether to say so (a background reconcile stays quiet; the next action reports it)
    }
  }, [gameId]);

  // A small action's own response already carries the header slice it changed (`delta`), so right after one
  // the screen applies that and confirms with the server in the background instead of waiting on a second request.
  const deltaAt = useRef(0);
  const reconcileTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (reconcileTimer.current) clearTimeout(reconcileTimer.current);
    },
    [],
  );
  const onDelta = useCallback((delta: SimGameDelta) => {
    deltaAt.current = Date.now();
    setGameState((g) => (g ? simApplyDelta(g, delta) : g));
  }, []);
  const reloadGame = useCallback(async () => {
    if (Date.now() - deltaAt.current < SIM_DELTA_FRESH_MS) {
      if (reconcileTimer.current) clearTimeout(reconcileTimer.current);
      reconcileTimer.current = setTimeout(() => void fetchGame(), SIM_RECONCILE_MS);
      return;
    }
    await fetchGame();
  }, [fetchGame]);

  const call = useSimGameRequest(
    onGate,
    (message) => notify(message, 'danger'),
    () => {
      // 409: the game changed somewhere else. Reload it, then the user retries.
      void fetchGame().then((reloaded) => {
        notify(simConflictNotice(reloaded), 'warning');
        setTick((n) => n + 1);
      });
    },
    onDelta,
    () => {
      setPreview(null);
      dispatch({ type: 'dismiss_paywall' });
    },
  );

  // Hub data: options (works for Free) and the saved games.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const opts = await api.getSimGameOptions();
        if (cancelled) return;
        const gate = simGameGate(opts);
        if (gate.kind === 'unavailable') {
          dispatch({ type: 'gate', gate });
          return;
        }
        setOptions(opts);
        if (opts.preview !== undefined) setPreview(opts.preview ?? null);
        const list = await api.listSimGames();
        if (cancelled) return;
        const listGate = simGameGate(list);
        if (listGate.kind === 'unavailable') {
          dispatch({ type: 'gate', gate: listGate });
          return;
        }
        setGames(list.games ?? []);
        dispatch({ type: 'hub' });
      } catch (error) {
        if (cancelled) return;
        const status = (error as { status?: number })?.status;
        if (status === 404) dispatch({ type: 'gate', gate: { kind: 'unavailable', cause: 'off' } });
        else dispatch({ type: 'error', message: simErrorText(error, 'Fantasy Sim did not load.') });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // A purchase or restore made anywhere (the Paywall opened from here, a late store callback) changes what the hub offers:
  // re-read the options (plan, free season, limits) and the saved games without rebuilding the page the person is on.
  const planVersion = usePlanVersion();
  const handledPlanVersion = useRef(planVersion);
  useEffect(() => {
    if (planVersion === handledPlanVersion.current) return;
    handledPlanVersion.current = planVersion;
    let cancelled = false;
    (async () => {
      try {
        const opts = await api.getSimGameOptions();
        if (cancelled || simGameGate(opts).kind === 'unavailable') return;
        setOptions(opts);
        if (opts.preview !== undefined) setPreview(opts.preview ?? null);
        if (opts.is_premium === true) dispatch({ type: 'dismiss_paywall' });
      } catch {
        // The next action reads the plan from the server anyway.
      }
    })();
    void fetchGame();
    return () => {
      cancelled = true;
    };
  }, [planVersion, fetchGame]);

  // Deep link / onboarding "Play Fantasy Sim": with no saved game yet, open straight into a Quick preset game. The
  // free-season and saved-game limits still apply (a blocked hub stays on the hub; the server enforces the same gate).
  const quickStarted = useRef(false);
  useEffect(() => {
    if (!quickStart || quickStarted.current || flow.view !== 'hub' || !options) return;
    if (games.length > 0 || simNewGameBlock(games.length, options.max_games ?? 1, options.is_premium, options.free_season_used)) return;
    const quick = simHubPresets(options).find((p) => p.id === 'quick');
    if (!quick) return;
    quickStarted.current = true;
    void createGame(simSetupBody(quick.state));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickStart, flow.view, options, games]);

  const refreshList = useCallback(async () => {
    try {
      const list = await api.listSimGames();
      setGames(list.games ?? []);
    } catch {
      /* best effort */
    }
  }, []);

  async function deleteSaved(id: string): Promise<boolean> {
    setDeletingId(id);
    let removed = false;
    try {
      const body = await api.deleteSimGame(id);
      const gate = simGameGate(body);
      if (gate.kind === 'ready') {
        removed = true;
        notify('Game deleted.', 'success');
      } else if (gate.kind === 'blocked') {
        notify(gate.message, 'warning');
      } else if (gate.kind === 'unavailable' && gate.cause === 'busy') {
        notify('The simulator is busy right now. Try again in a few seconds.', 'warning');
      } else {
        notify('Could not delete the game. Try again.', 'danger');
      }
    } catch (error) {
      const failure = simGameDeleteFailure(error);
      removed = failure.remove;
      notify(failure.message, failure.tone);
      if (failure.refresh) void refreshList();
    }
    setDeletingId(null);
    if (removed) {
      // Drop it right away so the count, the limit note and New game update with no reload.
      setGames((prev) => {
        const next = prev.filter((g) => g.id !== id);
        if (next.length === 0) setManaging(false);
        return next;
      });
      void refreshList();
    }
    return removed;
  }

  const openGame = useCallback(
    async (id: string) => {
      setNotice(null);
      const body = await call(() => api.getSimGame(id));
      if (body?.game) {
        setGameState(body.game);
        setPreview(body.preview ?? null);
        setClaims([]);
        setDraftRecap(null);
        dispatch({ type: 'open', game: body.game });
      }
    },
    [call],
  );

  // Deep link from a started friend league: open that save once the hub has loaded.
  const deepOpened = useRef(false);
  useEffect(() => {
    if (!openGameId || deepOpened.current || flow.view !== 'hub') return;
    deepOpened.current = true;
    void openGame(openGameId);
  }, [openGameId, flow.view, openGame]);

  /** Funnel: `firstWeek` is the first week played, `weeks` how many were played; season_finished once per game. */
  function trackSimProgress(firstWeek: number, weeks: number, finished: boolean) {
    if (!game) return;
    const lastPlayed = firstWeek + Math.max(weeks, 1) - 1;
    trackSimWeekAdvanced(lastPlayed);
    if (finished) trackSimSeasonFinishedOnce(game.id, lastPlayed);
  }

  // One start at a time: a second tap in the same frame must not create a second saved game.
  async function createGame(body: SimGameCreateBody) {
    if (creatingRef.current) return;
    creatingRef.current = true;
    setCreating(true);
    const res = await call(() => api.createSimGame(body));
    creatingRef.current = false;
    setCreating(false);
    if (res?.game) {
      setGameState(res.game);
      setPreview(res.preview ?? null);
      setClaims([]);
      dispatch({ type: 'open', game: res.game });
      trackSimStarted(takeSimStartSource(quickStart));
      void refreshList();
      const heads = simStartNotice(res.game, body);
      if (heads) notify(heads, 'warning');
    }
  }

  const setGame = useCallback((next: SimGame) => {
    setGameState(next);
    dispatch({ type: 'game_updated', game: next });
  }, []);

  async function advance() {
    if (!game || advancingRef.current) return;
    const blockers = simAdvanceBlockers(game, preview);
    if (blockers.some((b) => b.code === 'paywalled')) {
      dispatch({ type: 'gate', gate: { kind: 'premium', upsell: null, preview } });
      return;
    }
    if (blockers.length) {
      notify(blockers[0].message, 'danger');
      dispatch({ type: 'tab', tab: 'team' });
      return;
    }
    advancingRef.current = true;
    setAdvancing(true);
    setNotice(null);
    // The server checks the week we think we are in, so a stale tap cannot double-advance.
    const res = await call(() => api.advanceSimGame(game.id, game.week));
    advancingRef.current = false;
    setAdvancing(false);
    if (res?.recap && res.game) {
      setGameState(res.game);
      if (res.preview !== undefined) setPreview(res.preview ?? null);
      setClaims([]);
      dispatch({ type: 'advanced', recaps: simAttachAchievements(simRecapsFromAdvance(res.recap, res.also_played), res.achievements), game: res.game });
      trackSimProgress(game.week, 1, res.game.status === 'complete');
      setTick((n) => n + 1);
      void refreshList();
    }
  }

  async function runSimTo(request: SimToRequest) {
    if (!game || advancingRef.current) return;
    const blockers = simAdvanceBlockers(game, preview);
    if (blockers.some((b) => b.code === 'paywalled')) {
      dispatch({ type: 'gate', gate: { kind: 'premium', upsell: null, preview } });
      return;
    }
    advancingRef.current = true;
    setAdvancing(true);
    setSimToRequest(request);
    setSimToBusy(request.option.label);
    setNotice(null);
    const res = await call(() => api.simToGame(game.id, { target: request.option.id, weeks: request.option.weeks, auto_set: request.autoSet, force_first: request.forceFirst, stops: request.stops }));
    advancingRef.current = false;
    setAdvancing(false);
    setSimToBusy(null);
    if (!res) return;
    if (res.game) {
      setGameState(res.game);
      if (res.preview !== undefined) setPreview(res.preview ?? null);
      if ((res.weeks_played ?? 0) > 0) {
        setClaims([]);
        trackSimProgress(game.week, res.weeks_played ?? 0, res.game.status === 'complete');
        dispatch({ type: 'advanced', recaps: [], game: res.game });
        setTick((n) => n + 1);
        void refreshList();
      }
    }
    setSimToResult(res);
  }

  async function undoSimTo(): Promise<boolean> {
    const from = simToResult?.from_seq;
    if (!game || from == null) return false;
    const res = await call(() => api.undoSimTo(game.id, from));
    if (!res?.game) return false;
    setGameState(res.game);
    setClaims([]);
    dispatch({ type: 'advanced', recaps: [], game: res.game });
    setTick((n) => n + 1);
    setSimToResult(null);
    notify('Took the simulated weeks back.', 'success');
    void refreshList();
    return true;
  }

  const ctx: SimCtx | null = useMemo(
    () =>
      game
        ? {
            gameId: game.id,
            game,
            caps: SOLO_CAPS,
            preview,
            call,
            setGame,
            reloadGame,
            notify,
            tick,
            bump: () => setTick((n) => n + 1),
            openPlayer: setSheetPlayer,
            openTeam: setSheetTeam,
            openPick: setSheetPick,
            renderPlayerSheet: (player, close, leave) => renderPlayerSheetRef.current?.(player, close, leave) ?? null,
            renderTeamSheet: (teamId, close, leave) => renderTeamSheetRef.current?.(teamId, close, leave) ?? null,
          }
        : null,
    [game, preview, call, setGame, reloadGame, notify, tick],
  );
  // The player sheet reads the live game, trade seed and tab dispatch; the ctx above stays stable and reaches it through this ref.
  const renderTeamSheetRef = useRef<NonNullable<SimCtx['renderTeamSheet']> | null>(null);
  renderTeamSheetRef.current = (teamId, close, leave) =>
    ctx ? (
      <SimTeamSheet
        ctx={ctx}
        teamId={teamId}
        onClose={close}
        onTrade={(partner) => {
          close();
          leave?.();
          setTradeSeed({ partner, get: '' });
          dispatch({ type: 'tab', tab: 'trades' });
        }}
      />
    ) : null;
  const renderPlayerSheetRef = useRef<NonNullable<SimCtx['renderPlayerSheet']> | null>(null);
  renderPlayerSheetRef.current = (player, close, leave) =>
    game && ctx ? (
      <SimPlayerSheet
        gameId={game.id}
        startYear={game.settings.start_year}
        seasonLabel={game.dynasty ? simSeasonText(game.dynasty) : null}
        player={player}
        onClose={close}
        actions={
          <>
            {game.can_trade && simTradeSeedFor(player, game.settings) ? (
              <Button
                size="sm"
                variant="secondary"
                label="Add to trade"
                onPress={() => {
                  const seed = simTradeSeedFor(player, game.settings);
                  if (!seed) return;
                  setTradeSeed(seed);
                  close();
                  leave?.();
                  dispatch({ type: 'tab', tab: 'trades' });
                }}
              />
            ) : null}
            <SimBlockToggle ctx={ctx} player={player} />
          </>
        }
      />
    ) : null;

  // A new page (tab, recap, draft -> season, offseason step) starts at the top, instantly.
  const scrollRef = useRef<ScrollView>(null);
  const lastScrollKey = useRef<string | null>(null);
  const scrollKey = simScrollKey({ view: flow.view, stage: flow.stage, tab: flow.tab, recapIndex: flow.recapIndex, hasRecap: flow.recaps.length > 0, draftRecap: draftRecap !== null, simTo: simToResult !== null, week: game?.week ?? null, status: game?.status ?? null, step: game?.dynasty?.stage ?? null });
  useLayoutEffect(() => {
    if (simShouldScrollTop(lastScrollKey.current, scrollKey)) scrollRef.current?.scrollTo({ y: 0, animated: false });
    lastScrollKey.current = scrollKey;
  }, [scrollKey]);
  // Closing ANY pop-up (player, team, pick, claim, menus) leaves the page exactly where it was.
  const scrollKeeper = useSimScrollKeeper(scrollRef, scrollKey);

  // The in-season tabs get a persistent bottom action bar (Advance week / Auto-set) above the orb.
  const insets = useSafeAreaInsets();
  const [stackHeight, setStackHeight] = useState(0);
  // One header only: an open game draws its own (SimGameHeader: back, team, alerts, search, menu), so the app's bar steps aside.
  const ownHeader = flow.view === 'game' && Boolean(game);
  useLayoutEffect(() => {
    // The people icon (with its count) sits at the end of the Fantasy Sim header; it draws nothing while friends are off.
    navigation.setOptions({ headerShown: !ownHeader });
  }, [navigation, ownHeader]);
  const topPad = ownHeader ? insets.top : headerHeight;
  const showBar =
    flow.view === 'game' && Boolean(game) && (flow.stage === 'week' || flow.stage === 'playoffs') && !draftRecap && !flow.recaps[flow.recapIndex] && !simToResult && simWatchSliders(game?.settings) === null;
  const showOffBar = flow.view === 'game' && Boolean(game) && flow.stage === 'offseason' && !draftRecap && !flow.recaps[flow.recapIndex];
  const anyBar = showBar || showOffBar;
  // Smart pill: the game is its phone host. Pages (draft room, team) register page tabs / a primary action; an action bar hosts them,
  // and with no bar (the draft) the page segment shows alone in the same stack.
  const pill = usePillState();
  useEffect(() => {
    setPillBarPresent(true);
    return () => setPillBarPresent(false);
  }, []);
  // The draft has no action bar: the pill is the orb + the page segment (an orb-only pill while the room loads).
  const draftStage = flow.view === 'game' && Boolean(game) && flow.stage === 'draft' && !draftRecap && !flow.recaps[flow.recapIndex];
  const pillOnly = !anyBar && draftStage;
  // The sim recap pins its own Continue / Undo bar in the stack; it replaces the footer pill and orb so nothing overlaps.
  const showResultBar = flow.view === 'game' && Boolean(game) && Boolean(simToResult) && !draftRecap && !flow.recaps[flow.recapIndex];
  const hasStack = anyBar || pillOnly || showResultBar;
  // The game draws its own orb above the Advance pill, so the global GM orb steps aside while it is up.
  useEffect(() => {
    // Only while the stack (and so SimGameOrb) is really rendered; hasStack alone can be true with no game/ctx yet.
    // The new-game setup pins its own bar to the bottom, so the footer and orb step aside there too.
    simGameChrome.set((hasStack && Boolean(game) && Boolean(ctx)) || flow.view === 'setup');
    return () => simGameChrome.set(false);
  }, [hasStack, game, ctx, flow.view]);
  // Continue: back to Sim home, scrolled to the top by the page-change key (simTo flag), footer restored.
  const closeSimToResult = () => {
    setSimToResult(null);
    dispatch({ type: 'tab', tab: simTabAfterStageAction('start_season') });
  };
  const goHub = () => {
    dispatch({ type: 'hub' });
    setGameState(null);
    void refreshList();
  };
  // Android back steps back one level at a time (an open pop-up closes itself first): a sub-page of the game goes to its Home,
  // Home goes to the game list, setup goes back to the list, and only the list lets go of the screen.
  const backRef = useRef<() => boolean>(() => false);
  backRef.current = () => {
    if (!navigation.isFocused()) return false;
    if (flow.view === 'setup') {
      setSetupSeed(null);
      dispatch({ type: 'hub' });
      return true;
    }
    if (flow.view !== 'game' || !game) return false;
    if (simToResult) {
      closeSimToResult();
      return true;
    }
    if (flow.tab !== 'home') {
      dispatch({ type: 'tab', tab: 'home' });
      return true;
    }
    goHub();
    return true;
  };
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => backRef.current());
    return () => sub.remove();
  }, []);
  const orbNode = game ? (
            <SimGameOrb
              tab={flow.tab}
              offseason={showOffBar}
              inbox={game.pending?.inbox ?? 0}
              onTab={(tab) => dispatch({ type: 'tab', tab })}
              onMore={() => dispatch({ type: 'tab', tab: 'more' })}
              onHub={goHub}
              onSimTo={showBar && !simGamePaywalled(preview) ? () => setSimToOpen(true) : undefined}
              onAppHome={() => navigation.navigate('Home')}
            />
  ) : null;
  const shell = (children: React.ReactNode, sheet?: React.ReactNode) => (
    <View style={styles.root}>
      <GridBackground />
      <ScrollView
        ref={scrollRef}
        {...scrollKeeper}
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: hasStack ? stackHeight + spacing.xl : orbClearance, paddingTop: topPad + spacing.sm },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
      {/* No app bar here, so the page needs its own backing behind the clock and battery. */}
      {ownHeader ? <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top }}><FrostedBackdrop /></View> : null}
      {hasStack && game && ctx ? (
        // Bottom stack: ONE bar (Sim to | orb | Advance), in flow inside one absolute container, so nothing overlaps or
        // clips (the content pads by its measured height).
        <View
          style={[styles.bottomStack, { paddingBottom: barPillBottomOffset(insets.bottom) }]}
          pointerEvents="box-none"
          onLayout={(e) => setStackHeight(Math.ceil(e.nativeEvent.layout.height))}
          testID="sim-bottom-stack"
        >
          {showResultBar && simToResult ? (
            <SimToResultBar result={simToResult} onClose={closeSimToResult} onUndo={game?.daily ? undefined : undoSimTo} />
          ) : pillOnly ? (
            <BottomPill contextOnly segment={pill.ctx} orb={orbNode}>{null}</BottomPill>
          ) : showBar ? (
            <SimActionBar orb={orbNode} ctx={ctx} paywalled={simGamePaywalled(preview)} advancing={advancing} onAdvance={advance} onSimTo={() => setSimToOpen(true)} onGoPro={goPaywall} onTab={(tab) => dispatch({ type: 'tab', tab })} tab={flow.tab} />
          ) : (
            <SimOffseasonBar orb={orbNode} ctx={ctx} onTab={(tab) => dispatch({ type: 'tab', tab })} tab={flow.tab} />
          )}
        </View>
      ) : null}
      {sheet}
    </View>
  );

  // ----------------------------------------------------------------- views
  if (flow.view === 'loading') {
    return shell(
      <View style={styles.stack} accessibilityLabel="Loading Fantasy Sim" accessibilityState={{ busy: true }}>
        <SkeletonCard rows={2} />
        <SkeletonCard rows={4} />
      </View>,
    );
  }
  if (flow.view === 'unavailable') {
    const copy = simGameUnavailableCopy(flow.cause ?? 'off');
    return shell(
      <EmptyState
        title={copy.title}
        subtitle={copy.subtitle}
        actionLabel={flow.cause === 'off' ? undefined : 'Try again'}
        onPressAction={
          flow.cause === 'off'
            ? undefined
            : () => {
                dispatch({ type: 'loading' });
                setAttempt((n) => n + 1);
              }
        }
      />,
    );
  }
  if (flow.view === 'error') {
    return (
      <View style={[styles.center, { paddingTop: headerHeight }]}>
        <ErrorState
          title="Fantasy Sim did not load"
          message={flow.message || undefined}
          onRetry={() => {
            dispatch({ type: 'loading' });
            setAttempt((n) => n + 1);
          }}
        />
      </View>
    );
  }

  if (flow.view === 'setup') {
    return (
      <SetupForm
        options={options}
        creating={creating}
        initial={setupSeed}
        onCreate={createGame}
        onBack={() => { setSetupSeed(null); dispatch({ type: 'hub' }); }}
        onConnect={(draft) => {
          // The filled-in setup waits for them: it is restored when the setup form opens again.
          saveSimSetupDraft(draft);
          navigation.navigate('Home', { openAddLeague: true });
        }}
        top={
          <>
            {flow.paywall ? <PaywallCard flow={flow} onDismiss={() => dispatch({ type: 'dismiss_paywall' })} /> : null}
            <SimNotice message={notice?.message ?? ''} tone={notice?.tone} onDismiss={() => setNotice(null)} />
          </>
        }
      />
    );
  }

  if (flow.view === 'game' && game && ctx) {
    return shell(
      <SimOpenersProvider ctx={ctx}>
      <GameScreen
        flow={flow}
        game={game}
        ctx={ctx}
        preview={preview}
        advancing={advancing}
        notice={notice}
        clearNotice={() => setNotice(null)}
        onAdvance={advance}
        onGoPro={goPaywall}
        simToResult={simToResult}
        simToBusy={simToBusy}
        onSimToDone={closeSimToResult}
        onSimToForce={() => {
          if (simToRequest) {
            const played = simToResult?.weeks_played ?? 0;
            setSimToResult(null);
            void runSimTo({ ...simToRequest, option: simToRemaining(simToRequest.option, played), forceFirst: true });
          }
        }}
        onTab={(tab) => dispatch({ type: 'tab', tab })}
        draftRecap={draftRecap}
        onDraftComplete={(recap) => setDraftRecap({ recap })}
        onStartSeason={() => setDraftRecap(null)}
        claims={claims}
        setClaims={setClaims}
        tradeSeed={tradeSeed}
        setTradeSeed={setTradeSeed}
        onRecapNext={() => dispatch({ type: 'recap_next' })}
        onRecapClose={() => dispatch({ type: 'recap_close' })}
        onDismissPaywall={() => dispatch({ type: 'dismiss_paywall' })}
        onHub={goHub}
        onNewGame={() => {
          dispatch({ type: 'setup' });
          setGameState(null);
        }}
        onStartGame={(body) => void createGame(body)}
        onDeleted={() => {
          dispatch({ type: 'deleted' });
          setGameState(null);
          void refreshList();
        }}
      />
      </SimOpenersProvider>,
      <SimOpenersProvider ctx={ctx}>
        <HoldWhileClosing>{simToOpen ? <SimToSheet ctx={ctx} onClose={() => setSimToOpen(false)} onRun={runSimTo} /> : null}</HoldWhileClosing>
        {simToBusy ? (
          <View style={[styles.simToBusy, { bottom: (hasStack ? stackHeight : orbClearance) + spacing.sm }]} accessibilityLiveRegion="polite" testID="sim-to-progress">
            <ActivityIndicator size="small" />
            <AppText style={styles.muted}>{simToProgressLabel(simToBusy)}</AppText>
          </View>
        ) : null}
        <HoldWhileClosing>{sheetPlayer ? renderPlayerSheetRef.current?.(sheetPlayer, () => setSheetPlayer(null)) ?? null : null}</HoldWhileClosing>
        <HoldWhileClosing>{sheetPick ? <SimPickSheet pick={sheetPick} onClose={() => setSheetPick(null)} /> : null}</HoldWhileClosing>
        <HoldWhileClosing>{sheetTeam ? renderTeamSheetRef.current?.(sheetTeam, () => setSheetTeam(null)) ?? null : null}</HoldWhileClosing>
      </SimOpenersProvider>,
    );
  }

  // hub
  // The home settles together: the switches and your leagues answer, then the whole screen shows once (components/SettleGate.tsx).
  const homeReady = [homeSources.daily, homeSources.gauntlet, homeSources.ranked, homeSources.lobbies, homeSources.leagues, homeSources.myLobbies].every((source) => source.status !== 'pending') && homeSources.detailsDone === true;
  const block = simNewGameBlock(games.length, options?.max_games ?? 1, options?.is_premium, options?.free_season_used);
  return shell(
    <>
      <SimPreviewBanner preview={preview} />
      {flow.paywall ? <PaywallCard flow={flow} onDismiss={() => dispatch({ type: 'dismiss_paywall' })} /> : null}
      <SimNotice message={notice?.message ?? ''} tone={notice?.tone} onDismiss={() => setNotice(null)} />
      <SettleGate ownAnswered={homeReady} skeleton={<SkeletonSimHome />}>
      <SimHub
        games={games}
        options={options}
        block={block}
        isPremium={options?.is_premium}
        managing={managing}
        deletingId={deletingId}
        creating={creating}
        onManage={() => setManaging(true)}
        onGoPro={goPaywall}
        home={homeSources}
        renderDaily={() => <SimDailyCard onOpenGame={(id) => closeOverlaysThen(() => void openGame(id))} onOpenBoard={() => closeOverlaysThen(() => navigation.navigate('SimDailyBoard'))} />}
        onNavigate={(path) => openHomePath(navigation, path)}
        onOpen={(id) => void openGame(id)}
        onDelete={deleteSaved}
        onStart={(body) => void createGame(body)}
        onCustomize={(seed) => { setSetupSeed(seed); dispatch({ type: 'setup' }); }}
        onCheckIn={checkIn}
      />
      </SettleGate>
    </>,
  );
}

function PaywallCard({ flow, onDismiss }: { flow: FlowState; onDismiss: () => void }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  return (
    <FadeInView style={common.stack}>
      <PremiumLock
        feature="fantasy_sim"
        title={flow.paywall?.upsell?.title || UPSELL_FALLBACK.title}
        description={flow.paywall?.upsell?.body || UPSELL_FALLBACK.body}
      />
      <Button variant="ghost" size="sm" label="Keep looking around" onPress={onDismiss} />
    </FadeInView>
  );
}

function SetupForm({
  options,
  creating,
  initial,
  onCreate,
  onBack,
  onConnect,
  top,
}: {
  options: SimGameOptionsResponse | null;
  creating: boolean;
  /** A preset from the hub's New game sheet ("Customize everything"): the form opens on Customize with it applied. */
  initial?: SimSetupState | null;
  onCreate: (body: SimGameCreateBody) => void;
  onBack: () => void;
  /** Opens the Add League sheet. Only the "Use my league" option offers it. */
  onConnect: (draft: SimSetupState) => void;
  /** Paywall / notice banners shown above the form. */
  top?: React.ReactNode;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const headerHeight = useHeaderHeight();
  const opts = options?.options;
  const defaults = useMemo(() => simSetupDefaults(options), [options]);
  // A setup saved when they left to connect a league (lib/simSetupDraft.ts) is picked up here, once.
  const [start] = useState<SimSetupState | null>(() => initial ?? takeSimSetupDraft<SimSetupState>());
  const [state, setState] = useState<SimSetupState>(start ?? defaults);
  const [tab, setTab] = useState<SimSetupTab>(start && simSetupAdvancedChanged(start, defaults) > 0 ? 'custom' : 'quick');
  const set = <K extends keyof SimSetupState>(key: K, value: SimSetupState[K]) => setState((prev) => ({ ...prev, [key]: value }));
  const canImport = options?.start_modes?.find((m) => m.id === 'league')?.available ?? false;
  const league = state.start === 'league';
  const leagues = useSimSavedLeagues(league);
  const leagueTeams = useSimLeagueTeams(league ? state.leagueId : '', (rosterId) => set('rosterId', rosterId));
  const nameChoices = simTeamNameChoices(options);
  const nameLabel = (value: string) => nameChoices.find((c) => c.value === value)?.label ?? 'Random';
  const modes = simSetupModes(options);
  const dynasty = state.mode === 'dynasty';
  const canWatch = state.start === 'fresh' && !dynasty;
  const watching = canWatch && state.watch;
  const dynastyNote = simSetupDynastyNote(state);
  const changed = simSetupAdvancedChanged(state, defaults);
  const block = simSetupBlock(state);
  const custom = tab === 'custom';
  const summaries = simSetupCardSummaries(state, state.nameChoice === SIM_NAME_CUSTOM ? state.name.trim() : state.nameChoice === SIM_NAME_RANDOM ? '' : nameLabel(state.nameChoice));
  const detail = `${simSetupSummary(state, options?.layout)}${options?.season ? ` ${options.season.regular_weeks}-week season, then ${options.season.playoff_teams}-team playoffs. Trade deadline week ${options.season.trade_deadline_week}.` : ''}`;
  const cardCount = custom ? 6 : 3;
  // Three steps, one choice each (Team, Difficulty, League rules). Quick start stays one tap: Start is always in the bar.
  const [step, setStep] = useState(0);
  const lastStep = SIM_SETUP_STEPS.length - 1;
  const barStacked = useSetupBarStacked();
  return (
    <View style={styles.root}>
      <GridBackground />
      <KeyboardAvoid style={{ flex: 1 }}>
      <ScrollView style={styles.container} contentContainerStyle={[styles.content, { paddingTop: headerHeight + spacing.sm, paddingBottom: spacing.xl }]} keyboardShouldPersistTaps="handled">
        {top}
        <SectionHeading title="New game" caption="Quick start is one tap. Customize to change the league. Nothing can be changed once the game starts." />
        <SegmentedTabBar<SimSetupTab>
          options={SIM_SETUP_TABS.map((t) => ({ key: t.key, label: t.label, count: t.key === 'custom' && changed ? changed : undefined }))}
          active={tab}
          onChange={setTab}
        />
        <SetupSummaryCard headline={simSetupHeadline(state)} chips={simSetupChips(state)} detail={detail} />
        <SetupStepper active={step} onSelect={setStep} />
        {step === 0 ? (
        <SetupCard id="start" summary={summaries.start} index={0} count={cardCount}>
          {canImport && (custom || league) ? (
            <SetupField label="Starting point" note={league ? SIM_START_LEAGUE_NOTE : undefined}>
              <SegmentedTabBar<string>
                options={[{ key: 'fresh', label: SIM_START_NEW_LABEL }, { key: 'league', label: SIM_START_LEAGUE_LABEL }]}
                active={state.start}
                onChange={(key) => set('start', key as SimSetupState['start'])}
              />
            </SetupField>
          ) : null}
          {league ? (
            <SetupField label="Your league">
              {leagues === null ? <SkeletonText label="your leagues" lines={1} /> : null}
              {leagues !== null && leagues.length === 0 ? (
                <>
                  <SetupNote>{SIM_START_CONNECT_NOTE}</SetupNote>
                  <Button size="sm" variant="secondary" label="Connect a Sleeper league" onPress={() => onConnect(state)} />
                </>
              ) : null}
              {(leagues ?? []).map((row) => (
                <SetupChoiceRow
                  key={row.league_id}
                  avatarName={row.league_name || row.league_id}
                  leagueId={row.league_id}
                  selected={state.leagueId === row.league_id}
                  label={row.league_name || row.league_id}
                  onPress={() => setState((prev) => ({ ...prev, leagueId: row.league_id, rosterId: '' }))}
                />
              ))}
            </SetupField>
          ) : null}
          {league && state.leagueId ? (
            <SetupField label="Your team">
              {leagueTeams.status === 'loading' ? <SkeletonText label="teams" lines={1} /> : null}
              {leagueTeams.status === 'error' ? <SetupNote>{leagueTeams.message}</SetupNote> : null}
              {leagueTeams.status === 'ready' && !leagueTeams.youRosterId ? (
                <SetupNote>We could not tell which team is yours from your Sleeper link. Pick it from the list.</SetupNote>
              ) : null}
              {leagueTeams.status === 'ready'
                ? leagueTeams.teams.map((team) => (
                    <SetupChoiceRow
                      key={team.roster_id}
                      avatarName={team.team_name}
                      seat={team.roster_id}
                      selected={state.rosterId === team.roster_id}
                      label={`${simLeagueTeamLabel(team)}${team.is_you ? ' (you)' : ''}`}
                      onPress={() => set('rosterId', team.roster_id)}
                    />
                  ))
                : null}
            </SetupField>
          ) : null}
          {league && state.leagueId ? (
            <SetupField label="Start from" note={SIM_START_POINT_NOTE}>
              <SegmentedTabBar<string>
                options={(opts?.start_point?.values ?? ['preseason', 'current']).map((v) => ({ key: v, label: SIM_START_POINT_LABELS[v as SimStartPoint] }))}
                active={state.startPoint}
                onChange={(key) => set('startPoint', key as SimStartPoint)}
              />
            </SetupField>
          ) : null}
          {!league ? (
            <SetupField label="Your team name">
              <FilterDropdownButton<string>
                label="Team name"
                options={nameChoices.map((c) => c.label)}
                value={nameLabel(state.nameChoice)}
                allValue="Random"
                onChange={(picked) => set('nameChoice', nameChoices.find((c) => c.label === picked)?.value ?? SIM_NAME_RANDOM)}
              />
              {state.nameChoice === SIM_NAME_CUSTOM ? (
                <Input value={state.name} maxLength={SIM_TEAM_NAME_MAX} placeholder="My Team" onChangeText={(v) => set('name', v)} accessibilityLabel="Custom team name" />
              ) : null}
            </SetupField>
          ) : null}
        </SetupCard>
        ) : null}
        {step === 1 ? (
        <SetupCard id="difficulty" summary={summaries.difficulty} index={1} count={cardCount}>
          <DifficultyTiles values={(opts?.difficulty.values ?? ['easy', 'normal', 'hard']) as SimDifficulty[]} active={state.difficulty} onSelect={(value) => set('difficulty', value)} />
          <SetupNote>{SIM_DIFFICULTY_FOOTNOTE}</SetupNote>
        </SetupCard>
        ) : null}
        {step === 2 && custom ? (
          <>
            <SetupCard id="format" summary={summaries.format} index={2} count={cardCount}>
              {modes.length > 1 ? (
                <SetupField label="Game mode">
                  <SegmentedTabBar<string> options={modes.map((m) => ({ key: m.value, label: m.label, pro: simModeNeedsPro(options, m.value) }))} active={state.mode} onChange={(key) => set('mode', key as SimMode)} showPro />
                </SetupField>
              ) : null}
              {dynasty ? (
                <>
                  <SetupField label="Seasons" note="How many seasons you play. Each one ends with an offseason.">
                    <SegmentedTabBar<string>
                      options={(opts?.seasons?.values ?? [3, 4, 5]).map((n) => ({ key: String(n), label: String(n) }))}
                      active={String(state.seasons)}
                      onChange={(key) => set('seasons', Number(key))}
                    />
                  </SetupField>
                  <SetupField label="Rookie draft rounds">
                    <SegmentedTabBar<string>
                      options={(opts?.rookie_rounds?.values ?? [2, 3, 4, 5]).map((n) => ({ key: String(n), label: String(n) }))}
                      active={String(state.rookieRounds)}
                      onChange={(key) => set('rookieRounds', Number(key))}
                    />
                  </SetupField>
                </>
              ) : null}
              {dynastyNote ? <SetupNote testID="sim-dynasty-note">{dynastyNote}</SetupNote> : null}
            </SetupCard>
            <SetupCard id="league" summary={summaries.league} index={3} count={cardCount}>
              {!league ? (
                <>
                  <SetupField label="League size" note={`You plus ${state.teams - 1} AI managers.`}>
                    <SegmentedTabBar<string>
                      options={(opts?.teams.values ?? [8, 10, 12, 14]).map((n) => ({ key: String(n), label: `${n} teams` }))}
                      active={String(state.teams)}
                      onChange={(key) => setState((prev) => ({ ...prev, teams: Number(key), slot: '' }))}
                    />
                  </SetupField>
                  <SetupField label="Scoring">
                    <SegmentedTabBar<string>
                      options={(opts?.scoring.values ?? ['ppr', 'half', 'std']).map((sc) => ({ key: sc, label: SIM_SCORING_LABELS[sc] }))}
                      active={state.scoring}
                      onChange={(key) => set('scoring', key as SimScoring)}
                    />
                  </SetupField>
                  <SetupField label="TE premium">
                    <SegmentedTabBar<string>
                      options={(opts?.te_premium?.values ?? [0, 0.5, 1]).map((v) => ({ key: String(v), label: SIM_TE_PREMIUM_LABELS[v] ?? `+${v}` }))}
                      active={String(state.tePremium)}
                      onChange={(key) => set('tePremium', Number(key))}
                    />
                  </SetupField>
                  <SetupField label="Flex spot" note="Who can start in the FLEX slot. RB / WR / TE is the standard.">
                    <SegmentedTabBar<string>
                      options={(opts?.flex_type?.values ?? ['flex', 'rb_wr']).map((v) => ({ key: v, label: SIM_FLEX_TYPE_LABELS[v] }))}
                      active={state.flexType}
                      onChange={(key) => set('flexType', key as SimFlexType)}
                    />
                  </SetupField>
                  <SetupField label="Receivers" note="How many wide receivers start. Two is the standard.">
                    <SegmentedTabBar<string>
                      options={(opts?.wr_slots?.values ?? [2, 3]).map((v) => ({ key: String(v), label: SIM_WR_SLOTS_LABELS[v] }))}
                      active={String(state.wrSlots)}
                      onChange={(key) => set('wrSlots', Number(key) as SimWrSlots)}
                    />
                  </SetupField>
                  <SetupToggleGroup>
                    <SetupToggleRow first label="Superflex" note="A second quarterback can start in an extra flex slot." value={state.superflex} onChange={(v) => set('superflex', v)} />
                    <SetupToggleRow label="Kicker" note="Start a K." value={state.includeK} onChange={(v) => set('includeK', v)} />
                    <SetupToggleRow label="Defense (DEF)" note="Start a team defense (estimated from points allowed)." value={state.includeDef} onChange={(v) => set('includeDef', v)} />
                  </SetupToggleGroup>
                  <SetupField label="Tiebreaker" note="Breaks equal records in standings and playoff seeding.">
                    <SegmentedTabBar<string>
                      options={(opts?.tiebreaker?.values ?? ['points_for', 'head_to_head']).map((v) => ({ key: v, label: SIM_TIEBREAKER_LABELS[v] }))}
                      active={state.tiebreaker}
                      onChange={(key) => set('tiebreaker', key as SimTiebreaker)}
                    />
                  </SetupField>
                </>
              ) : (
                <SetupNote>Size, scoring, lineup and rosters come from your Sleeper league.</SetupNote>
              )}
            </SetupCard>
            <SetupCard id="extras" summary={summaries.extras} index={4} count={cardCount}>
              {!league ? (
                <>
                  <SetupField label="Bench size">
                    <SegmentedTabBar<string>
                      scrollable
                      options={Array.from({ length: (opts?.bench?.max ?? 10) - (opts?.bench?.min ?? 4) + 1 }, (_, i) => String((opts?.bench?.min ?? 4) + i)).map((n) => ({ key: n, label: n }))}
                      active={String(state.bench)}
                      onChange={(key) => set('bench', Number(key))}
                    />
                  </SetupField>
                  <SetupField label="Draft position">
                    <SegmentedTabBar<string>
                      scrollable
                      options={[{ key: '', label: 'Random' }, ...Array.from({ length: state.teams }, (_, i) => ({ key: String(i + 1), label: `Pick ${i + 1}` }))]}
                      active={state.slot}
                      onChange={(key) => set('slot', key)}
                    />
                  </SetupField>
                </>
              ) : null}
              <SetupField label="IR slots" note="Injured players stash here and do not use a roster spot.">
                <SegmentedTabBar<string>
                  scrollable
                  options={simSetupCountOptions(opts?.ir_slots?.max ?? 4, opts?.ir_slots?.default ?? null, opts?.ir_slots?.min ?? 0).map((o) => ({ key: o.value, label: o.label }))}
                  active={state.irSlots == null ? '' : String(state.irSlots)}
                  onChange={(key) => set('irSlots', key === '' ? null : Number(key))}
                />
              </SetupField>
              <SetupField label="Taxi slots" note="Young players stash here and do not score or use a roster spot.">
                <SegmentedTabBar<string>
                  scrollable
                  options={simSetupCountOptions(opts?.taxi_slots?.max ?? 8, simSetupTaxiDefault(options, state.mode), opts?.taxi_slots?.min ?? 0).map((o) => ({ key: o.value, label: o.label }))}
                  active={state.taxiSlots == null ? '' : String(state.taxiSlots)}
                  onChange={(key) => set('taxiSlots', key === '' ? null : Number(key))}
                />
              </SetupField>
              <SetupField label="Taxi eligibility" note="Who can go on the taxi squad: rookies only, or players in their first 2, 3 or 4 years.">
                <SegmentedTabBar<string>
                  scrollable
                  options={[{ key: '', label: 'Default' }, ...(opts?.taxi_years?.values ?? [1, 2, 3, 4]).map((n) => ({ key: String(n), label: n === 1 ? 'Rookies' : `${n} years` }))]}
                  active={state.taxiYears == null ? '' : String(state.taxiYears)}
                  onChange={(key) => set('taxiYears', key === '' ? null : Number(key))}
                />
              </SetupField>
            </SetupCard>
          </>
        ) : null}
        {step === 2 ? (
        <MotionIn index={custom ? 5 : 2} count={cardCount}>
          <GlassCard>
            <SetupToggleGroup>
              {watching ? null : <SetupToggleRow first label="Auto-set my lineup" note="Starts your best healthy players each week. You can still change it." value={state.auto} onChange={(v) => set('auto', v)} />}
              {canWatch ? <SetupToggleRow first={watching} label="Mock draft, then watch the season" note="Draft your team, then the season plays itself on the settings below. Counts as your free season." value={state.watch} onChange={(v) => set('watch', v)} /> : null}
            </SetupToggleGroup>
            {watching ? <SimWatchSliders waivers={state.watchWaivers} trades={state.watchTrades} onWaivers={(v) => set('watchWaivers', v)} onTrades={(v) => set('watchTrades', v)} /> : null}
          </GlassCard>
        </MotionIn>
        ) : null}
      </ScrollView>
      </KeyboardAvoid>
      {/* One primary per step: Next until the last step, then the start. Starting early stays one tap away as the quiet action under the row. */}
      <SetupStickyBar
        warning={block}
        quiet={step < lastStep ? <Button variant="ghost" label={league ? 'Start the season' : 'Start the draft'} loading={creating} disabled={Boolean(block)} onPress={() => onCreate(simSetupBody(state))} /> : undefined}
      >
        <Button variant="ghost" label="Back" onPress={step > 0 ? () => setStep(step - 1) : onBack} />
        <View style={barStacked ? styles.barFull : styles.grow}>
          {step < lastStep ? (
            <Button label={`Next: ${SIM_SETUP_STEPS[step + 1].title}`} onPress={() => setStep(step + 1)} />
          ) : (
            <Button label={league ? 'Start the season' : 'Start the draft'} loading={creating} disabled={Boolean(block)} onPress={() => onCreate(simSetupBody(state))} />
          )}
        </View>
      </SetupStickyBar>
    </View>
  );
}

function GameScreen({
  flow,
  game,
  ctx,
  preview,
  advancing,
  notice,
  clearNotice,
  onAdvance,
  onGoPro,
  simToResult,
  simToBusy,
  onSimToDone,
  onSimToForce,
  onTab,
  draftRecap,
  onDraftComplete,
  onStartSeason,
  claims,
  setClaims,
  tradeSeed,
  setTradeSeed,
  onRecapNext,
  onRecapClose,
  onDismissPaywall,
  onHub,
  onNewGame,
  onStartGame,
  onDeleted,
}: {
  flow: FlowState;
  game: SimGame;
  ctx: SimCtx;
  preview: SimGamePreview | null;
  advancing: boolean;
  notice: { message: string; tone: SimGameTone } | null;
  clearNotice: () => void;
  onAdvance: () => void;
  onGoPro: () => void;
  simToResult: SimToResponse | null;
  simToBusy: string | null;
  onSimToDone: () => void;
  onSimToForce: () => void;
  onTab: (tab: SimTab) => void;
  draftRecap: { recap: SimDraftRecap | null } | null;
  onDraftComplete: (recap: SimDraftRecap | null) => void;
  onStartSeason: () => void;
  claims: SimWaiverClaim[];
  setClaims: (claims: SimWaiverClaim[]) => void;
  tradeSeed: SimTradeSeed | null;
  setTradeSeed: (seed: SimTradeSeed | null) => void;
  onRecapNext: () => void;
  onRecapClose: () => void;
  onDismissPaywall: () => void;
  onHub: () => void;
  onNewGame: () => void;
  onStartGame: (body: SimGameCreateBody) => void;
  onDeleted: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const paywalled = simGamePaywalled(preview);
  const notif = useSimNotifications(ctx);
  const stage = flow.stage;
  const recap = flow.recaps[flow.recapIndex];
  const inSeason = (stage === 'week' || stage === 'playoffs') && !draftRecap;
  const watch = simWatchSliders(game.settings) !== null;
  // What the stage shows when no recap, draft recap or sim-to result is up.
  const stageBody = (
  watch && stage === 'final' ? (
    <SimWatchReportCard ctx={ctx} onStartGame={onStartGame} onHub={onHub} />
  ) : stage === 'final' ? (
    <SimFinalView ctx={ctx} onNewGame={onNewGame} onHub={onHub} />
  ) : watch && inSeason ? (
    <SimWatchPlayback ctx={ctx} />
  ) : stage === 'offseason' ? (
    <>
      <FadeInView key={flow.tab}>
        {flow.tab === 'team' ? <SimTeamTab ctx={ctx} onTrade={() => onTab('trades')} /> : null}
        {flow.tab === 'trades' ? <SimTradesTab ctx={ctx} seed={tradeSeed} onSeedUsed={() => setTradeSeed(null)} /> : null}
        {flow.tab === 'league' ? <SimLeagueTab ctx={ctx} /> : null}
        {['team', 'trades', 'league'].includes(flow.tab) ? null : <SimGameOffseason ctx={ctx} onTrade={() => onTab('trades')} onTeam={() => onTab('team')} />}
      </FadeInView>
    </>
  ) : (
    <>
      <FadeInView key={flow.tab}>
        {flow.tab === 'home' ? <SimHomeTab ctx={ctx} setClaims={setClaims} onTab={onTab} /> : null}
        {flow.tab === 'team' ? <SimTeamTab ctx={ctx} onTrade={() => onTab('trades')} /> : null}
        {flow.tab === 'players' ? (
          <SimPlayersTab
            ctx={ctx}
            claims={claims}
            setClaims={setClaims}
            onTradeFor={(player) => {
              if (player.owner?.team_id) setTradeSeed({ partner: player.owner.team_id, get: player.id });
              onTab('trades');
            }}
          />
        ) : null}
        {flow.tab === 'trades' ? <SimTradesTab ctx={ctx} seed={tradeSeed} onSeedUsed={() => setTradeSeed(null)} /> : null}
        {flow.tab === 'league' ? <SimLeagueTab ctx={ctx} /> : null}
        {flow.tab === 'more' ? <SimMoreTab ctx={ctx} onDeleted={onDeleted} onHub={onHub} /> : null}
      </FadeInView>
    </>
  )
  );

  return (
    <SimRowAccordion>
    <View style={styles.stack}>
      <SimGameHeader game={game} onHub={onHub} onTeam={ctx.openTeam} onMore={() => onTab('more')} onSearch={() => { requestSimPlayerSearchFocus(); onTab('players'); }} bell={<SimNotificationBell notif={notif} onOpenTab={onTab} />} />
      {inSeason && !recap && !paywalled && !watch ? <SimStatusChips game={game} onTab={onTab} /> : null}

      {simPreviewBannerVisible(preview, flow.tab, stage) ? <SimPreviewBanner preview={preview} /> : null}
      {flow.paywall ? <PaywallCard flow={flow} onDismiss={onDismissPaywall} /> : null}
      <SimNotice message={notice?.message ?? ''} tone={notice?.tone} onDismiss={clearNotice} />
      {stage === 'draft' ? (
        <SimGameDraft ctx={ctx} onComplete={onDraftComplete} />
      ) : draftRecap ? (
        <SimDraftRecapView recap={draftRecap.recap} ctx={ctx} onStart={onStartSeason} />
      ) : simToResult ? (
        <SimToResultView result={simToResult} onClose={onSimToDone} onTab={(tab) => onTab(tab)} onForce={onSimToForce} onGoPro={onGoPro} playoffTeams={game.settings.playoff_teams} />
      ) : (
        stageBody
      )}
      {/* The week recap story is a full-screen overlay. Whatever it does (hidden by the overlay stack, dismissed natively) the stage page stays rendered underneath, so a recap can never leave an empty body.
          Held while its Modal dismisses, so the native dismissal is a real signal (components/HoldWhileClosing.tsx). */}
      <HoldWhileClosing>
        {stage !== 'draft' && !draftRecap && !simToResult && recap ? (
          <SimWeekRecapStory recap={recap} index={flow.recapIndex} total={flow.recaps.length} ctx={ctx} onNext={onRecapNext} onClose={onRecapClose} onFixLineup={() => { onRecapClose(); onTab('team'); }} />
        ) : null}
      </HoldWhileClosing>
    </View>
    </SimRowAccordion>
  );
}

function SimMoreTab({ ctx, onDeleted, onHub }: { ctx: SimCtx; onDeleted: () => void; onHub: () => void }) {
  const { game, gameId, call } = ctx;
  const [celebrations, setCelebrations] = useSimCelebrations();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const s = game.settings;

  async function revert(): Promise<boolean> {
    const body = await call(() => api.revertSimWeek(gameId));
    if (!body?.game) return false;
    ctx.setGame(body.game);
    ctx.bump();
    ctx.notify(body.reverted ? "This week's decisions were reset." : 'Nothing to reset this week.', 'success');
    return true;
  }
  async function remove(): Promise<boolean> {
    const body = await call(() => api.deleteSimGame(gameId));
    if (!body) return false;
    onDeleted();
    return true;
  }

  return (
    <View style={styles.stack}>
      {(() => {
        const h = simMenuHero(game, SIM_DIFFICULTY_COPY[s.difficulty].label, SIM_SCORING_LABELS[s.scoring] ?? String(s.scoring));
        return <Hero label={h.label} value={h.value} context={h.context} tone="accent" testID="sim-menu-hero" />;
      })()}
      {game.daily ? null : (
      <CompactModule
        id="sim.menu.week"
        title="This week"
        parts={[{ key: 'u', text: 'Undo lineup edits, claims, cuts and trades', strong: true }, { key: 'n', text: 'not an advanced week', tone: 'muted' }]}
        tone="warning"
        persist={false}
      >
        <AppText style={styles.body}>Undo this week&apos;s lineup edits, claims, cuts and trades back to how the week started. You cannot undo a week you already advanced.</AppText>
        <ConfirmInPlace label="Reset this week" buttonVariant="secondary" size="sm" onConfirm={revert} style={styles.start} />
      </CompactModule>
      )}

      <CompactModule id="sim.menu.celebrations" title="Celebrations" parts={[{ key: 'c', text: celebrations ? 'On' : 'Off', strong: true }]} tone="accent" persist={false}>
        <SetupToggleGroup>
          <SetupToggleRow first label="Celebrations" note="Pick reveals, score roll-ins, win and loss stamps and streak badges." value={celebrations} onChange={setCelebrations} />
        </SetupToggleGroup>
      </CompactModule>

      <SimRealismModule ctx={ctx} />

      <CompactModule id="sim.menu.rules" title="League rules" parts={simRulesParts(s)} tone="muted" defaultOpen>
        <AppText style={styles.body}>
          {simSettingsSummary(s)} · {SIM_DIFFICULTY_COPY[s.difficulty].label}
        </AppText>
        <AppText style={styles.body}>
          Starters: {s.slots.join(', ')} · roster limit {s.roster_limit}
        </AppText>
        <AppText style={styles.body}>
          {s.regular_weeks}-week season, {s.playoff_teams}-team playoffs. Trade deadline: week {s.trade_deadline_week}.
        </AppText>
        <AppText style={styles.body}>Waiver claims resolve when you advance, before games are scored, worst record first.</AppText>
      </CompactModule>

      <CompactModule id="sim.menu.game" title="Game" parts={[{ key: 'a', text: 'All games', strong: true }, { key: 'd', text: 'Delete this game', tone: 'danger' }]} tone="danger" persist={false} defaultOpen>
      <View style={styles.wrapRow}>
        <Button size="sm" variant="secondary" label="All games" onPress={onHub} />
        <ConfirmInPlace
          variant="button"
          mode="sheet"
          size="sm"
          label="Delete game"
          keepLabel="Keep it"
          prompt={game.daily ? "Delete this game? Today's try stays used." : 'Delete this game?'}
          confirmLabel="Delete"
          errorText="Could not delete it. Try again."
          onConfirm={remove}
        />
      </View>
      </CompactModule>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1 },
    container: { flex: 1 },
    content: { padding: spacing.lg, gap: spacing.md },
    center: { flex: 1, justifyContent: 'center' },
    stack: { gap: spacing.md },
    tight: { gap: spacing.xs },
    wrapRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
    grow: { flex: 1, minWidth: 0 },
    barFull: { flexBasis: '100%', minWidth: 0 },
    bottomStack: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: spacing.md, gap: spacing.sm },
    start: { alignSelf: 'flex-start' },
    kicker: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1, color: colors.textTertiary },
    heroTitle: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary },
    heading: { fontSize: FS.title, fontWeight: '800', color: colors.textPrimary },
    label: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    body: { fontSize: FS.body, lineHeight: 21, color: colors.textSecondary },
    bodyStrong: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    muted: { fontSize: FS.label, lineHeight: 18, color: colors.textTertiary },
    link: { fontSize: FS.label, fontWeight: '700', color: colors.accent },
    simToBusy: { position: 'absolute', left: spacing.lg, right: spacing.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.sm, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.backgroundElevated, zIndex: 20 },
  });
}

/** Where a path of the home page goes in the app (the web paths are the one vocabulary lib/simHomePage.ts speaks). */
function openHomePath(navigation: NativeStackNavigationProp<RootStackParamList>, path: string): void {
  const trades = /^\/sim-leagues\/([^/]+)\/trades$/.exec(path);
  const league = /^\/sim-leagues\/([^/]+)$/.exec(path);
  const lobby = /^\/sim-lobby\/([^/]+)$/.exec(path);
  if (trades) navigation.navigate('SimLeagueTrades', { id: decodeURIComponent(trades[1]!) });
  else if (league) navigation.navigate('SimLeagueDetail', { id: decodeURIComponent(league[1]!) });
  else if (lobby) navigation.navigate('SimLobbyDetail', { code: decodeURIComponent(lobby[1]!) });
  else if (path === '/sim-leagues') navigation.navigate('SimLeagues');
  else if (path === '/sim-lobby') navigation.navigate('SimLobby');
  else if (path === '/sim-gauntlet') navigation.navigate('SimGauntlet');
}
