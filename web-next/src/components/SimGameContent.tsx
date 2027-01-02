"use client";

import { SIM_NEGATIVE_TONE } from "@/lib/simTone";
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from "react";

import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { Input, Select } from "@/components/Input";
import { PageTitle } from "@/components/PageTitle";
import { NavProMarker } from "@/components/NavProMarker";
import { PillRow } from "@/components/PillRow";
import { simWatchSliders } from "@/lib/simWatch";
import { useSimCelebrations } from "@/lib/useSimCelebrations";
import { PremiumUpsellCard } from "@/components/PremiumUpsellCard";
import { SectionHeading } from "@/components/SectionHeading";
import { SimHomeTab } from "@/components/SimGameHome";
import type { PickTapRef } from "@/components/ui/PlayerOpenContext";
import { BottomDock } from "@/components/ui/BottomDock";
import { SimPillHost } from "@/components/SimPillHost";
import { isSelectionAction } from "@/lib/bottomNav";
import { useFooterHideOnScroll } from "@/lib/useFooterHideOnScroll";
import { usePillState } from "@/lib/useBottomPillContext";
import { SimActionBar } from "@/components/SimActionBar";
import { SimGameHeader, SimStatusChips } from "@/components/SimGameHeader";
import { simGameChrome } from "@/lib/simGameChrome";
import { SimGameOrb } from "@/components/SimGameOrb";
import { requestSimPlayerSearchFocus } from "@/lib/simSearchFocus";
import { SimDailyCard } from "@/components/SimDaily";
import { SimHub } from "@/components/SimHub";
import { commandBody, commandOutcome, sendOnce } from "@/lib/simLeagues";
import { EMPTY_SOURCES, startHomeReads, type HomeSources } from "@/lib/simHomePage";
import { publishHomeOffers } from "@/lib/simSignals";
import { Sheet } from "@/components/ui/Sheet";
import { simAttachAchievements } from "@/lib/simAchievements";
import { SimNotificationBell, useSimNotifications } from "@/components/SimNotificationBell";
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import { simMenuHero, simRulesParts } from "@/lib/simSummaries";
import { Hero } from "@/components/ui/ModuleTemplates";
import { CompactModule } from "@/components/ui/CompactModule";
import { SimNoticeBannerHost } from "@/components/SimMoments";
import { SimNotice, SimOpenersProvider, SimPreviewBanner, SimRowAccordion, SimTeamLink, type SimCtx } from "@/components/SimGameParts";
import type { SimToRequest } from "@/components/SimToControl";
import {
  SimDraftRecapView,
  SimFinalView,
  SimGameDraft,
  SimGameOffseason,
  SimBlockToggle,
  SimLeagueTab,
  SimOffseasonBar,
  SimPickSheet,
  SimPlayerSheet,
  SimPlayersTab,
  SimRealismModule,
  SimTeamSheet,
  SimToSheet,
  SimWatchPlayback,
  SimWatchReportCard,
  SimWatchSliders,
  SimTeamTab,
  SimToResultBar,
  SimToResultView,
  SimTradesTab,
  SimWeekRecapStory,
  useSimWarmChunks,
} from "@/components/simLazy";
import { SettleGate } from "@/components/SettleGate";
import { SkeletonSimHome } from "@/components/Skeleton";
import { DifficultyTiles, SetupCard, SetupField, SetupNote, SetupStepper, SetupStickyBar, SetupSummaryCard, SetupToggleGroup, SetupToggleRow } from "@/components/SimSetupParts";
import { MotionIn } from "@/components/Motion";
import { simHubPresets } from "@/lib/simHubPresets";
import { addressHistoryState, simGameAddressStep } from "@/lib/simGameAddress";
import { SIM_QUEUED_CLAIMS_QUERY, useSimQueuedClaims } from "@/lib/simQueuedClaims";
import { SOLO_CAPS } from "@/lib/simSource";
import { SIM_DIFFICULTY_FOOTNOTE, SIM_SETUP_STEPS, SIM_SETUP_TABS, simSetupCardSummaries, simSetupChips, simSetupHeadline, type SimSetupTab } from "@/lib/simSetupView";
import { ReviewGlyphChip } from "@/components/ReviewGlyphChip";
import { overlayStack } from "@/lib/overlayStack";
import { api } from "@/lib/api";
import {
  SIM_DIFFICULTY_COPY,
  SIM_SCORING_LABELS,
  simAdvanceBlockers,
  simAdvanceWarnings,
  simDynastyProgressLine,
  simFmtPts,
  simFmtRecord,
  simGameGate,
  simLeagueTeamLabel,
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
  simSetupSummary,
  simSetupTaxiDefault,
  simStartNotice,
  simTeamNameChoices,
  simWeekHeading,
  SIM_NAME_CUSTOM,
  SIM_START_CONNECT_NOTE,
  SIM_START_LEAGUE_LABEL,
  SIM_START_LEAGUE_NOTE,
  SIM_START_NEW_LABEL,
  SIM_START_POINT_LABELS,
  SIM_START_POINT_NOTE,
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
  type SimGameGate,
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
} from "@/lib/simGame";
import { useSimScrollKeeper } from "@/lib/useSimScrollKeeper";
import { retargetLockedScroll } from "@/lib/scrollLock";
import { simScrollKey, simShouldScrollTop, simTabAfterStageAction } from "@/lib/simScroll";
import { simToProgressLabel, simToRemaining } from "@/lib/simTo";
import { SIM_FLOW_INITIAL, SIM_TABS, simFlowReducer, simRecapsFromAdvance, type SimTab } from "@/lib/simGameFlow";
import { takeSimStartSource, trackSimSeasonFinishedOnce, trackSimStarted, trackSimWeekAdvanced } from "@/lib/simAnalytics";
import { useSimDeltaReload, useSimGameCall } from "@/lib/useSimGameCall";
import { useSimLeagueTeams } from "@/lib/useSimLeagueTeams";
import { useSimLeagueChoices } from "@/lib/useSimLeagueChoices";
import { motionSafeScrollBehavior } from "@/lib/scrollBehavior";
import { simErrorText } from "@/lib/simErrorText";
import { saveSimSetupDraft, takeSimSetupDraft } from "@/lib/simSetupDraft";
import { useRouter } from "@/lib/useAppRouter";

const UPSELL_FALLBACK = {
  title: "Your free season is complete",
  body: "Fantasy Sim is free for 1 season: the draft, every week, the playoffs and your final grade. Pro unlocks more seasons, dynasty mode and mid-season starts.",
};

/** Fantasy Sim: the GM Game. Standalone and turn-based; see lib/simGame.ts and docs/fantasy-sim-game-design.md. */
/**
 * `quickStart` (deep link /gm-game?quickstart=1, used by ads and the onboarding "Play Fantasy Sim" choice): with no saved
 * game yet, the hub opens straight into a Quick preset game. The usual limits still apply: a used free season or a full
 * saved-games list keeps the hub (with its own notice) and the server enforces the same gate.
 */
export function SimGameContent({ quickStart = false, openGameId = "" }: { quickStart?: boolean; openGameId?: string } = {}) {
  useSimWarmChunks();
  const router = useRouter();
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
  // Queued claims come from the game's own players read (lib/simQueuedClaims.ts), so a refresh or reopened game still lists them.
  const claimsGameId = game && (game.status === "in_season" || game.status === "playoffs") ? game.id : "";
  const [claims, setClaims] = useSimQueuedClaims(
    useCallback((signal: AbortSignal) => api.getSimGamePlayers(claimsGameId, SIM_QUEUED_CLAIMS_QUERY, signal), [claimsGameId]),
    claimsGameId,
    tick,
  );
  const [tradeSeed, setTradeSeed] = useState<SimTradeSeed | null>(null);
  const [advancing, setAdvancing] = useState(false);
  // A second Advance / Sim to tap before the first answers must do nothing (state alone is stale inside the same tick).
  const advancingRef = useRef(false);
  const [simToOpen, setSimToOpen] = useState(false);
  const [simToResult, setSimToResult] = useState<SimToResponse | null>(null);
  const [simToRequest, setSimToRequest] = useState<SimToRequest | null>(null);
  const [simToBusy, setSimToBusy] = useState<string | null>(null);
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
  // "I'm here" on Your turn: the league's check_in, sent once however many times a lost connection makes it go out (lib/simLeagues.ts sendOnce).
  const checkIn = useCallback(async (leagueId: string, week: number) => {
    try {
      const out = commandOutcome(await sendOnce(`${leagueId}:check_in:home`, (commandId) => api.sendLeagueCommand(leagueId, commandBody({ kind: "check_in" }, week, commandId))));
      if (out.kind === "done") {
        setHomeSources((cur) => {
          const rest = { ...cur.away };
          delete rest[leagueId];
          return { ...cur, away: rest };
        });
        setNotice({ message: "Got it. You are here.", tone: "success" });
      } else setNotice({ message: out.message, tone: "warning" });
    } catch {
      setNotice({ message: "Could not reach the server. Try again.", tone: "warning" });
    }
  }, []);

  // One overlay at a time (lib/overlayStack.ts): a player card opened from a trade picker / claim sheet replaces it on screen
  // and shows "‹ Back to ..." itself. `stackedUnder` (card opened from another pop-up) hides the card's trade shortcut.
  const overlayCount = useSyncExternalStore(overlayStack.subscribe, () => overlayStack.size(), () => 0);
  const stackedUnder = Boolean(sheetPlayer) && overlayCount > 1;

  // A new page (tab, recap, draft -> season, offseason step) starts at the top, instantly.
  const scrollKey = simScrollKey({ view: flow.view, stage: flow.stage, tab: flow.tab, recapIndex: flow.recapIndex, hasRecap: flow.recaps.length > 0, draftRecap: draftRecap !== null, simTo: simToResult !== null, week: game?.week ?? null, status: game?.status ?? null, step: game?.dynasty?.stage ?? null });
  const lastScrollKey = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (simShouldScrollTop(lastScrollKey.current, scrollKey)) {
      window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      // A page picked from a pop-up (the navigator menu) changes while the body is pinned: its release must not put the old offset back.
      retargetLockedScroll(0);
    }
    lastScrollKey.current = scrollKey;
  }, [scrollKey]);
  // Closing ANY pop-up (player, team, pick, claim, menus) leaves the page exactly where it was.
  useSimScrollKeeper(scrollKey);

  const notify = useCallback((message: string, tone: SimGameTone = "warning") => setNotice(message ? { message, tone } : null), []);

  const onGate = useCallback(
    (gate: SimGameGate) => {
      dispatch({ type: "gate", gate });
      if (gate.kind === "premium") setPreview(simGatePreview(gate));
      if (gate.kind === "blocked") notify(gate.message, "warning");
      if (gate.kind === "unavailable") notify(simActionFailureMessage(null, gate), "warning");
    },
    [notify],
  );

  const gameId = flow.gameId;
  const fetchGame = useCallback(async () => {
    if (!gameId) return;
    try {
      const body = await api.getSimGame(gameId);
      if (body.game) {
        setGameState(body.game);
        dispatch({ type: "game_updated", game: body.game });
        if (body.preview !== undefined) setPreview(body.preview ?? null);
        if (body.is_premium === true) dispatch({ type: "dismiss_paywall" });
      }
    } catch {
      // The screen keeps the game it has; say the refresh did not land so the numbers are not silently stale.
      notify("Couldn't refresh your game. What you see may be out of date.", SIM_NEGATIVE_TONE);
    }
  }, [gameId, notify]);

  // A small action's own response already carries the header slice it changed (`delta`), so right after one
  // the screen applies that and confirms with the server in the background instead of waiting on a second request.
  const { onDelta, reloadGame } = useSimDeltaReload(fetchGame, setGameState);

  const call = useSimGameCall(
    onGate,
    (message) => notify(message, SIM_NEGATIVE_TONE),
    () => {
      notify("The game changed somewhere else. We reloaded it. Try again.", "warning");
      void fetchGame();
      setTick((n) => n + 1);
    },
    onDelta,
    () => {
      setPreview(null);
      dispatch({ type: "dismiss_paywall" });
    },
  );

  // Hub data: options (works for Free) and the saved games.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Both reads start together (they are independent): the list used to wait for the options answer, one wasted round trip.
        const listRequest = Promise.resolve(api.listSimGames());
        listRequest.catch(() => undefined); // an early options failure returns before the list is awaited: never leave it unhandled
        const opts = await api.getSimGameOptions();
        if (cancelled) return;
        const gate = simGameGate(opts);
        if (gate.kind === "unavailable") {
          dispatch({ type: "gate", gate });
          return;
        }
        setOptions(opts);
        if (opts.preview !== undefined) setPreview(opts.preview ?? null);
        const list = await listRequest;
        if (cancelled) return;
        const listGate = simGameGate(list);
        if (listGate.kind === "unavailable") {
          dispatch({ type: "gate", gate: listGate });
          return;
        }
        setGames(list.games ?? []);
        dispatch({ type: "hub" });
      } catch (error) {
        if (cancelled) return;
        const status = (error as { status?: number })?.status;
        if (status === 404) dispatch({ type: "gate", gate: { kind: "unavailable", cause: "off" } });
        else dispatch({ type: "error", message: simErrorText(error, "Could not load Fantasy Sim.") });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const refreshList = useCallback(async () => {
    try {
      const list = await api.listSimGames();
      setGames(list.games ?? []);
    } catch {
      notify("Couldn't refresh your saved games.", SIM_NEGATIVE_TONE);
    }
  }, [notify]);

  async function deleteSaved(id: string): Promise<boolean> {
    setDeletingId(id);
    let removed = false;
    try {
      const body = await api.deleteSimGame(id);
      const gate = simGameGate(body);
      if (gate.kind === "ready") {
        removed = true;
        notify("Game deleted.", "success");
      } else if (gate.kind === "blocked") {
        notify(gate.message, "warning");
      } else if (gate.kind === "unavailable" && gate.cause === "busy") {
        notify("The simulator is busy right now. Try again in a few seconds.", "warning");
      } else {
        notify("Could not delete the game. Try again.", SIM_NEGATIVE_TONE);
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
      // The Home and lineup reads only need the game id: start them with the game read instead of after it (they used to
      // wait for the game answer and the render). The request cache hands the tabs these same answers a moment later.
      const status = games.find((g) => g.id === id)?.status;
      if (status === "in_season" || status === "playoffs") {
        void Promise.resolve(api.getSimHome(id)).catch(() => undefined);
        void Promise.resolve(api.getSimLineup(id)).catch(() => undefined);
      }
      const body = await call(() => api.getSimGame(id));
      if (body?.game) {
        setGameState(body.game);
        setPreview(body.preview ?? null);
        setClaims([]);
        setDraftRecap(null);
        dispatch({ type: "open", game: body.game });
      }
    },
    [call, games, setClaims],
  );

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
      dispatch({ type: "open", game: res.game });
      trackSimStarted(takeSimStartSource(quickStart));
      void refreshList();
      const heads = simStartNotice(res.game, body);
      if (heads) notify(heads);
    }
  }

  const setGame = useCallback((next: SimGame) => {
    setGameState(next);
    dispatch({ type: "game_updated", game: next });
  }, []);

  async function advance() {
    if (!game || advancingRef.current) return;
    const blockers = simAdvanceBlockers(game, preview);
    if (blockers.some((b) => b.code === "paywalled")) {
      dispatch({ type: "gate", gate: { kind: "premium", upsell: null, preview } });
      return;
    }
    if (blockers.length) {
      notify(blockers[0].message, SIM_NEGATIVE_TONE);
      dispatch({ type: "tab", tab: "team" });
      return;
    }
    advancingRef.current = true;
    setAdvancing(true);
    setNotice(null);
    const res = await call(() => api.advanceSimGame(game.id, game.week));
    advancingRef.current = false;
    setAdvancing(false);
    if (res?.recap && res.game) {
      setGameState(res.game);
      if (res.preview !== undefined) setPreview(res.preview ?? null);
      setClaims([]);
      dispatch({ type: "advanced", recaps: simAttachAchievements(simRecapsFromAdvance(res.recap, res.also_played), res.achievements), game: res.game });
      trackSimProgress(game.week, 1, res.game.status === "complete");
      setTick((n) => n + 1);
      void refreshList();
    }
  }

  async function runSimTo(request: SimToRequest) {
    if (!game || advancingRef.current) return;
    const blockers = simAdvanceBlockers(game, preview);
    if (blockers.some((b) => b.code === "paywalled")) {
      dispatch({ type: "gate", gate: { kind: "premium", upsell: null, preview } });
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
        trackSimProgress(game.week, res.weeks_played ?? 0, res.game.status === "complete");
        dispatch({ type: "advanced", recaps: [], game: res.game });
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
    dispatch({ type: "advanced", recaps: [], game: res.game });
    setTick((n) => n + 1);
    setSimToResult(null);
    notify("Took the simulated weeks back.", "success");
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
          }
        : null,
    [game, preview, call, setGame, reloadGame, notify, tick],
  );

  const quickStarted = useRef(false);
  useEffect(() => {
    if (!quickStart || quickStarted.current || flow.view !== "hub" || !options) return;
    if (games.length > 0 || simNewGameBlock(games.length, options.max_games ?? 1, options.is_premium, options.free_season_used)) return;
    const quick = simHubPresets(options).find((p) => p.id === "quick");
    if (!quick) return;
    quickStarted.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot quickstart deep link
    void createGame(simSetupBody(quick.state));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quickStart, flow.view, options, games]);

  // The open game lives in the address (?game=<id>): a refresh reopens it and the browser's Back from a game goes to the hub
  // (lib/simGameAddress.ts is the rule). Opening a game from the hub pushes ONE entry; leaving it with the page's own buttons
  // pops that entry (never pushes another), so Back and Forward never loop. A link that arrives with ?game= opens that save once
  // the hub has loaded (a started friend league), and Back from it goes to where the link came from.
  const openId = flow.view === "game" ? flow.gameId ?? "" : "";
  const prevOpenId = useRef("");
  const prevAddressGame = useRef(openGameId);
  const pushedEntry = useRef(false);
  const openedFor = useRef("");
  useEffect(() => {
    const prev = prevOpenId.current;
    prevOpenId.current = openId;
    if (typeof window === "undefined") return;
    const step = simGameAddressStep({ prevOpen: prev, open: openId, address: window.location.href, pushedByUs: pushedEntry.current, overlayEntries: Boolean((window.history.state as { fgOverlay?: number } | null)?.fgOverlay) });
    if (step.kind === "push") {
      window.history.pushState(addressHistoryState(window.history.state), "", step.url);
      pushedEntry.current = true;
    } else if (step.kind === "replace") {
      window.history.replaceState(addressHistoryState(window.history.state), "", step.url);
      if (step.clearsPushed) pushedEntry.current = false;
    } else if (step.kind === "back") {
      pushedEntry.current = false;
      window.history.back();
    }
  }, [openId]);
  useEffect(() => {
    const before = prevAddressGame.current;
    prevAddressGame.current = openGameId;
    if (!openGameId) {
      openedFor.current = "";
      // The address lost its game while one is open: the browser's Back. Go to the hub.
      if (before && openId) {
        pushedEntry.current = false;
        dispatch({ type: "hub" });
        setGameState(null);
        void refreshList();
      }
      return;
    }
    if (openGameId === openId) {
      // This address has been honored. Leaving the game pops the entry a moment later: until then the hub still sees the old
      // address and must not open the game again.
      openedFor.current = openGameId;
      return;
    }
    if (openedFor.current === openGameId || flow.view !== "hub") return;
    openedFor.current = openGameId;
    void openGame(openGameId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openGameId, flow.view, openId, openGame]);

  // ----------------------------------------------------------------- views
  if (flow.view === "loading") {
    return (
      // The same silhouette and width as the home it becomes, so the first load and the settle step are one continuous skeleton.
      <Shell desk>
        <SkeletonSimHome />
      </Shell>
    );
  }
  if (flow.view === "unavailable") {
    const copy = simGameUnavailableCopy(flow.cause ?? "off");
    return (
      <Shell>
        <EmptyState
          title={copy.title}
          subtitle={copy.subtitle}
          actionLabel={flow.cause === "off" ? undefined : "Try again"}
          onAction={flow.cause === "off" ? undefined : () => { dispatch({ type: "loading" }); setAttempt((n) => n + 1); }}
        />
      </Shell>
    );
  }
  if (flow.view === "error") {
    return <ErrorState message={flow.message || "Could not load Fantasy Sim."} onRetry={() => { dispatch({ type: "loading" }); setAttempt((n) => n + 1); }} />;
  }

  if (flow.view === "setup") {
    return (
      <Shell>
        {flow.paywall ? <PaywallCard flow={flow} onDismiss={() => dispatch({ type: "dismiss_paywall" })} /> : null}
        <SimNotice message={notice?.message ?? ""} tone={notice?.tone} onDismiss={() => setNotice(null)} />
        <SetupForm options={options} creating={creating} initial={setupSeed} onCreate={createGame} onBack={() => { setSetupSeed(null); dispatch({ type: "hub" }); }} />
      </Shell>
    );
  }

  if (flow.view === "game" && game && ctx) {
    return (
      <Shell wide game>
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
          onSimTo={() => setSimToOpen(true)}
          simToOpen={simToOpen}
          onSimToClose={() => setSimToOpen(false)}
          onRunSimTo={runSimTo}
          simToResult={simToResult}
          simToBusy={simToBusy}
          onSimToDone={() => { setSimToResult(null); dispatch({ type: "tab", tab: simTabAfterStageAction("start_season") }); }}
          onSimToForce={() => { if (simToRequest) { const played = simToResult?.weeks_played ?? 0; setSimToResult(null); void runSimTo({ ...simToRequest, option: simToRemaining(simToRequest.option, played), forceFirst: true }); } }}
          onSimToUndo={undoSimTo}
          onSimToGoPro={() => dispatch({ type: "gate", gate: { kind: "premium", upsell: null, preview } })}
          onTab={(tab) => dispatch({ type: "tab", tab })}
          draftRecap={draftRecap}
          onDraftComplete={(recap) => setDraftRecap({ recap })}
          onStartSeason={() => setDraftRecap(null)}
          claims={claims}
          setClaims={setClaims}
          tradeSeed={tradeSeed}
          setTradeSeed={setTradeSeed}
          onRecapNext={() => dispatch({ type: "recap_next" })}
          onRecapClose={() => dispatch({ type: "recap_close" })}
          onDismissPaywall={() => dispatch({ type: "dismiss_paywall" })}
          onHub={() => { dispatch({ type: "hub" }); setGameState(null); void refreshList(); }}
          onNewGame={() => { dispatch({ type: "setup" }); setGameState(null); }}
          onStartGame={(body) => void createGame(body)}
          onDeleted={() => { dispatch({ type: "deleted" }); setGameState(null); void refreshList(); }}
        />
        {sheetPlayer ? (
          <SimPlayerSheet
            gameId={game.id}
            startYear={game.settings.start_year}
            seasonLabel={game.dynasty ? simSeasonText(game.dynasty) : null}
            player={sheetPlayer}
            onClose={() => setSheetPlayer(null)}
            actions={
              <>
                {game.can_trade && !stackedUnder && simTradeSeedFor(sheetPlayer, game.settings) ? (
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={`Add ${sheetPlayer.name} to trade`}
                  onClick={() => {
                    const seed = simTradeSeedFor(sheetPlayer, game.settings);
                    if (!seed) return;
                    setTradeSeed(seed);
                    setSheetPlayer(null);
                    dispatch({ type: "tab", tab: "trades" });
                  }}
                >
                  Add to trade
                </Button>
              ) : null}
              <SimBlockToggle ctx={ctx} player={sheetPlayer} />
              </>
            }
          />
        ) : null}
        {sheetPick ? <SimPickSheet pick={sheetPick} onClose={() => setSheetPick(null)} /> : null}
        {sheetTeam ? (
          <SimTeamSheet
            ctx={ctx}
            teamId={sheetTeam}
            onClose={() => setSheetTeam(null)}
            onTrade={(partner) => {
              setSheetTeam(null);
              setTradeSeed({ partner, get: "" });
              dispatch({ type: "tab", tab: "trades" });
            }}
          />
        ) : null}
        </SimOpenersProvider>
      </Shell>
    );
  }

  // hub
  const homeReady = [homeSources.daily, homeSources.gauntlet, homeSources.ranked, homeSources.lobbies, homeSources.leagues, homeSources.myLobbies].every((source) => source.status !== "pending") && homeSources.detailsDone === true;
  const block = simNewGameBlock(games.length, options?.max_games ?? 1, options?.is_premium, options?.free_season_used);
  return (
    <Shell desk>
      <SimPreviewBanner preview={preview} />
      {flow.paywall ? <PaywallCard flow={flow} onDismiss={() => dispatch({ type: "dismiss_paywall" })} /> : null}
      <SimNotice message={notice?.message ?? ""} tone={notice?.tone} onDismiss={() => setNotice(null)} />
      {/* The home settles together: the switches and your leagues answer, then the whole page shows once (components/SettleGate.tsx). */}
      <SettleGate className="flex flex-col gap-3" ownAnswered={homeReady} skeleton={<SkeletonSimHome />}>
      <SimHub
        games={games}
        options={options}
        block={block}
        isPremium={options?.is_premium}
        managing={managing}
        deletingId={deletingId}
        creating={creating}
        home={homeSources}
        renderDaily={(close) => <SimDailyCard onOpenGame={(id) => { close(); void openGame(id); }} />}
        onNavigate={(path) => router.push(path)}
        onManage={() => { setManaging(true); document.getElementById("sim-saved-games")?.scrollIntoView?.({ behavior: motionSafeScrollBehavior(), block: "start" }); }}
        onOpen={(id) => void openGame(id)}
        onDelete={deleteSaved}
        onStart={(body) => void createGame(body)}
        onCustomize={(seed) => { setSetupSeed(seed); dispatch({ type: "setup" }); }}
        onCheckIn={checkIn}
      />
      </SettleGate>
    </Shell>
  );
}

function Shell({ children, wide = false, game = false, desk = false }: { children: React.ReactNode; wide?: boolean; game?: boolean; /** The hub: reading width below 1440px, two columns (main and side) from 1440px. */ desk?: boolean }) {
  return (
    // `game`: on phones the in-game screen owns the whole viewport (its own compact header on top, bottom tab bar
    // in flow at the bottom of a 100dvh column), so no outer padding or gap.
    <main className={`sim-root flex-auto flex flex-col gap-3 px-4 py-3 w-full mx-auto ${game ? "max-md:min-h-dvh max-md:pt-0 max-md:pb-0 max-md:gap-0" : ""} ${wide ? "max-w-5xl xl:max-w-[1200px]" : desk ? "max-w-3xl min-[1440px]:max-w-[1200px]" : "max-w-3xl"}`}>
      <PageTitle page="Fantasy Sim" />
      <SimNoticeBannerHost />
      {children}
    </main>
  );
}

function PaywallCard({ flow, onDismiss }: { flow: typeof SIM_FLOW_INITIAL; onDismiss: () => void }) {
  return (
    <div className="flex flex-col gap-2 enter-rise" data-testid="sim-paywall">
      <PremiumUpsellCard
        bare
        kicker="Fantasy Sim"
        upsell={flow.paywall?.upsell ?? null}
        fallbackTitle={UPSELL_FALLBACK.title}
        fallbackBody={UPSELL_FALLBACK.body}
      />
      <Button variant="ghost" size="sm" onClick={onDismiss}>Keep looking around</Button>
    </div>
  );
}

function SetupForm({
  options,
  creating,
  initial,
  onCreate,
  onBack,
}: {
  options: SimGameOptionsResponse | null;
  creating: boolean;
  /** A preset from the hub's New game sheet ("Customize everything"): the form opens on Customize with it applied. */
  initial?: SimSetupState | null;
  onCreate: (body: SimGameCreateBody) => void;
  onBack: () => void;
}) {
  const opts = options?.options;
  const defaults = useMemo(() => simSetupDefaults(options), [options]);
  // A setup saved when they left to connect a league (lib/simSetupDraft.ts) is picked up here, once.
  const [start] = useState<SimSetupState | null>(() => initial ?? takeSimSetupDraft<SimSetupState>());
  const [state, setState] = useState<SimSetupState>(start ?? defaults);
  const set = <K extends keyof SimSetupState>(key: K, value: SimSetupState[K]) => setState((prev) => ({ ...prev, [key]: value }));
  const league = state.start === "league";
  const leagueMode = options?.start_modes?.find((m) => m.id === "league");
  const canImport = leagueMode ? leagueMode.available : false;
  const leagues = useSimLeagueChoices(state.start === "league");
  const leagueTeams = useSimLeagueTeams(league ? state.leagueId : "", (rosterId) => set("rosterId", rosterId));
  const nameChoices = simTeamNameChoices(options);
  const modes = simSetupModes(options);
  const dynasty = state.mode === "dynasty";
  const canWatch = state.start === "fresh" && !dynasty;
  const watching = canWatch && state.watch;
  const dynastyNote = simSetupDynastyNote(state);
  const changed = simSetupAdvancedChanged(state, defaults);
  const block = simSetupBlock(state);
  const [tab, setTab] = useState<SimSetupTab>(start && simSetupAdvancedChanged(start, defaults) > 0 ? "custom" : "quick");
  const nameLabel = nameChoices.find((choice) => choice.value === state.nameChoice)?.label ?? "";
  const summaries = simSetupCardSummaries(state, state.nameChoice === SIM_NAME_CUSTOM ? state.name.trim() : nameLabel);
  const custom = tab === "custom";
  const detail = `${simSetupSummary(state, options?.layout)} ${options?.season ? `${options.season.regular_weeks}-week season, then ${options.season.playoff_teams}-team playoffs. Trade deadline week ${options.season.trade_deadline_week}.` : ""}`.trim();
  const cardCount = custom ? 6 : 3;
  // Three steps, one choice each (Team, Difficulty, League rules). Quick start stays one tap: Start is always in the bar.
  const [step, setStep] = useState(0);
  const lastStep = SIM_SETUP_STEPS.length - 1;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!block) onCreate(simSetupBody(state));
      }}
    >
      <SectionHeading note="Quick start is one tap. Customize to change the league. Nothing can be changed once the game starts.">New game</SectionHeading>
      <PillRow
        ariaLabel="Setup mode"
        variant="fill"
        options={SIM_SETUP_TABS.map((t) => ({ label: t.label, value: t.key, count: t.key === "custom" && changed ? changed : undefined }))}
        active={tab}
        onSelect={(value) => setTab(value as SimSetupTab)}
      />
      <SetupSummaryCard headline={simSetupHeadline(state)} chips={simSetupChips(state)} detail={detail} testId="sim-setup-summary" />
      <SetupStepper active={step} onSelect={setStep} />
      {step === 0 ? (
      <SetupCard id="start" summary={summaries.start} index={0} count={cardCount}>
        {canImport && (custom || league) ? (
          <SetupField label="Starting point" note={league ? SIM_START_LEAGUE_NOTE : undefined}>
            <PillRow
              ariaLabel="Starting point"
              variant="fill"
              options={[{ label: SIM_START_NEW_LABEL, value: "fresh" }, { label: SIM_START_LEAGUE_LABEL, value: "league" }]}
              active={state.start}
              onSelect={(value) => set("start", value as SimSetupState["start"])}
            />
          </SetupField>
        ) : null}
        {league && leagues !== null && leagues.length === 0 ? (
          <div className="flex flex-col gap-2 items-start" data-testid="sim-connect-in-option">
            <SetupNote>{SIM_START_CONNECT_NOTE}</SetupNote>
            <ButtonLink href="/connect-league" variant="secondary" size="sm" onClick={() => saveSimSetupDraft(state)}>Connect a Sleeper league</ButtonLink>
          </div>
        ) : null}
        {league && (leagues === null || leagues.length > 0) ? (
          <label className="flex flex-col gap-2 text-sm font-bold">
            Your league
            <Select value={state.leagueId} onChange={(event) => { const leagueId = event.target.value; setState((prev) => ({ ...prev, leagueId, rosterId: "" })); }} aria-label="League to start from" disabled={leagues === null}>
              <option value="">{leagues === null ? "Loading your leagues..." : "Choose a league"}</option>
              {(leagues ?? []).map((row) => (
                <option key={row.league_id} value={row.league_id}>{row.league_name || row.league_id}</option>
              ))}
            </Select>
          </label>
        ) : null}
        {league && state.leagueId ? (
          <div className="flex flex-col gap-2" data-testid="sim-team-picker">
            <label className="flex flex-col gap-2 text-sm font-bold">
              Your team
              <Select
                value={state.rosterId}
                onChange={(event) => set("rosterId", event.target.value)}
                aria-label="Your team in this league"
                disabled={leagueTeams.status !== "ready"}
              >
                <option value="">
                  {leagueTeams.status === "loading" ? "Loading teams..." : leagueTeams.status === "error" ? "Teams unavailable" : "Choose your team"}
                </option>
                {leagueTeams.status === "ready"
                  ? leagueTeams.teams.map((team) => (
                      <option key={team.roster_id} value={team.roster_id}>
                        {simLeagueTeamLabel(team)}
                        {team.is_you ? " (you)" : ""}
                      </option>
                    ))
                  : null}
              </Select>
            </label>
            {leagueTeams.status === "error" ? (
              <p className="text-label" role="status" style={{ color: "var(--color-warning)" }}>{leagueTeams.message}</p>
            ) : leagueTeams.status === "ready" && !leagueTeams.youRosterId ? (
              <SetupNote>We could not tell which team is yours from your Sleeper link. Pick it from the list.</SetupNote>
            ) : null}
            <SetupField label="Start from" note={SIM_START_POINT_NOTE}>
              <PillRow
                ariaLabel="Start from"
                variant="fill"
                options={(opts?.start_point?.values ?? ["preseason", "current"]).map((v) => ({ label: SIM_START_POINT_LABELS[v], value: v }))}
                active={state.startPoint}
                onSelect={(value) => set("startPoint", value as SimStartPoint)}
              />
            </SetupField>
          </div>
        ) : null}
        {!league ? (
          <div className="flex flex-col gap-2">
            <label className="flex flex-col gap-2 text-sm font-bold">
              Your team name
              <Select value={state.nameChoice} onChange={(event) => set("nameChoice", event.target.value)} aria-label="Your team name">
                {nameChoices.map((choice) => (
                  <option key={choice.value} value={choice.value}>{choice.label}</option>
                ))}
              </Select>
            </label>
            {state.nameChoice === SIM_NAME_CUSTOM ? (
              <Input value={state.name} maxLength={SIM_TEAM_NAME_MAX} placeholder="My Team" aria-label="Custom team name" onChange={(event) => set("name", event.target.value)} />
            ) : null}
          </div>
        ) : null}
      </SetupCard>
      ) : null}
      {step === 1 ? (
      <SetupCard id="difficulty" summary={summaries.difficulty} index={1} count={cardCount}>
        <DifficultyTiles values={(opts?.difficulty.values ?? ["easy", "normal", "hard"]) as SimDifficulty[]} active={state.difficulty} onSelect={(value) => set("difficulty", value)} />
        <SetupNote>{SIM_DIFFICULTY_FOOTNOTE}</SetupNote>
      </SetupCard>
      ) : null}
      {step === 2 && custom ? (
        <>
          <SetupCard id="format" summary={summaries.format} index={2} count={cardCount}>
            {modes.length > 1 ? (
              <SetupField label="Game mode">
                <PillRow ariaLabel="Game mode" variant="fill" options={modes.map((m) => ({ ...m, icon: simModeNeedsPro(options, m.value) ? <NavProMarker /> : undefined }))} active={state.mode} onSelect={(value) => set("mode", value as SimMode)} />
              </SetupField>
            ) : null}
            {dynasty ? (
              <>
                <SetupField label="Seasons" note="How many seasons you play. Each one ends with an offseason.">
                  <PillRow
                    ariaLabel="Seasons"
                    variant="fill"
                    options={(opts?.seasons?.values ?? [3, 4, 5]).map((n) => ({ label: String(n), value: String(n) }))}
                    active={String(state.seasons)}
                    onSelect={(value) => set("seasons", Number(value))}
                  />
                </SetupField>
                <SetupField label="Rookie draft rounds">
                  <PillRow
                    ariaLabel="Rookie draft rounds"
                    variant="fill"
                    options={(opts?.rookie_rounds?.values ?? [2, 3, 4, 5]).map((n) => ({ label: String(n), value: String(n) }))}
                    active={String(state.rookieRounds)}
                    onSelect={(value) => set("rookieRounds", Number(value))}
                  />
                </SetupField>
              </>
            ) : null}
            {dynastyNote ? <SetupNote testId="sim-dynasty-note">{dynastyNote}</SetupNote> : null}
          </SetupCard>
          <SetupCard id="league" summary={summaries.league} index={3} count={cardCount}>
            {!league ? (
              <>
                <SetupField label="League size" note={`You plus ${state.teams - 1} AI managers.`}>
                  <PillRow
                    ariaLabel="League size"
                    variant="fill"
                    options={(opts?.teams.values ?? [8, 10, 12, 14]).map((n) => ({ label: `${n} teams`, value: String(n) }))}
                    active={String(state.teams)}
                    onSelect={(value) => setState((prev) => ({ ...prev, teams: Number(value), slot: "" }))}
                  />
                </SetupField>
                <SetupField label="Scoring">
                  <PillRow
                    ariaLabel="Scoring"
                    variant="fill"
                    options={(opts?.scoring.values ?? ["ppr", "half", "std"]).map((sc) => ({ label: SIM_SCORING_LABELS[sc], value: sc }))}
                    active={state.scoring}
                    onSelect={(value) => set("scoring", value as SimScoring)}
                  />
                </SetupField>
                <SetupField label="TE premium">
                  <PillRow
                    ariaLabel="TE premium"
                    variant="fill"
                    options={(opts?.te_premium?.values ?? [0, 0.5, 1]).map((v) => ({ label: SIM_TE_PREMIUM_LABELS[v] ?? `+${v}`, value: String(v) }))}
                    active={String(state.tePremium)}
                    onSelect={(value) => set("tePremium", Number(value))}
                  />
                </SetupField>
                <SetupField label="Flex spot" note="Who can start in the FLEX slot. RB / WR / TE is the standard.">
                  <PillRow
                    ariaLabel="Flex spot"
                    variant="fill"
                    options={(opts?.flex_type?.values ?? ["flex", "rb_wr"]).map((v) => ({ label: SIM_FLEX_TYPE_LABELS[v], value: v }))}
                    active={state.flexType}
                    onSelect={(value) => set("flexType", value as SimFlexType)}
                  />
                </SetupField>
                <SetupField label="Receivers" note="How many wide receivers start. Two is the standard.">
                  <PillRow
                    ariaLabel="Receivers"
                    variant="fill"
                    options={(opts?.wr_slots?.values ?? [2, 3]).map((v) => ({ label: SIM_WR_SLOTS_LABELS[v], value: String(v) }))}
                    active={String(state.wrSlots)}
                    onSelect={(value) => set("wrSlots", Number(value) as SimWrSlots)}
                  />
                </SetupField>
                <SetupToggleGroup>
                  <SetupToggleRow first label="Superflex" note="A second quarterback can start in an extra flex slot." checked={state.superflex} onChange={(v) => set("superflex", v)} />
                  <SetupToggleRow label="Kicker" note="Start a K." checked={state.includeK} onChange={(v) => set("includeK", v)} />
                  <SetupToggleRow label="Defense (DEF)" note="Start a team defense (estimated from points allowed)." checked={state.includeDef} onChange={(v) => set("includeDef", v)} />
                </SetupToggleGroup>
                <SetupField label="Tiebreaker" note="Breaks equal records in standings and playoff seeding.">
                  <PillRow
                    ariaLabel="Tiebreaker"
                    variant="fill"
                    options={(opts?.tiebreaker?.values ?? ["points_for", "head_to_head"]).map((v) => ({ label: SIM_TIEBREAKER_LABELS[v], value: v }))}
                    active={state.tiebreaker}
                    onSelect={(value) => set("tiebreaker", value as SimTiebreaker)}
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
                <SetupField label="Bench size" id="sim-bench-label">
                  <PillRow
                    ariaLabel="Bench size"
                    variant="scroll"
                    options={Array.from({ length: (opts?.bench?.max ?? 10) - (opts?.bench?.min ?? 4) + 1 }, (_, i) => String((opts?.bench?.min ?? 4) + i)).map((n) => ({ label: n, value: n }))}
                    active={String(state.bench)}
                    onSelect={(value) => set("bench", Number(value))}
                  />
                </SetupField>
                <label className="flex flex-col gap-2 text-sm font-bold">
                  Draft position
                  <Select value={state.slot} onChange={(event) => set("slot", event.target.value)} aria-label="Draft position">
                    <option value="">Random</option>
                    {Array.from({ length: state.teams }, (_, i) => (
                      <option key={i + 1} value={String(i + 1)}>
                        Pick {i + 1}
                      </option>
                    ))}
                  </Select>
                </label>
              </>
            ) : null}
            <SetupField label="IR slots" note="Injured players stash here and do not use a roster spot.">
              <PillRow
                ariaLabel="IR slots"
                variant="scroll"
                options={simSetupCountOptions(opts?.ir_slots?.max ?? 4, opts?.ir_slots?.default ?? null, opts?.ir_slots?.min ?? 0)}
                active={state.irSlots == null ? "" : String(state.irSlots)}
                onSelect={(value) => set("irSlots", value === "" ? null : Number(value))}
              />
            </SetupField>
            <SetupField label="Taxi slots" note="Young players stash here and do not score or use a roster spot.">
              <PillRow
                ariaLabel="Taxi slots"
                variant="scroll"
                options={simSetupCountOptions(opts?.taxi_slots?.max ?? 8, simSetupTaxiDefault(options, state.mode), opts?.taxi_slots?.min ?? 0)}
                active={state.taxiSlots == null ? "" : String(state.taxiSlots)}
                onSelect={(value) => set("taxiSlots", value === "" ? null : Number(value))}
              />
            </SetupField>
            <SetupField label="Taxi eligibility" note="Who can go on the taxi squad: rookies only, or players in their first 2, 3 or 4 years.">
              <PillRow
                ariaLabel="Taxi eligibility"
                variant="fill"
                options={[{ label: "Default", value: "" }, ...(opts?.taxi_years?.values ?? [1, 2, 3, 4]).map((n) => ({ label: n === 1 ? "Rookies" : `${n} years`, value: String(n) }))]}
                active={state.taxiYears == null ? "" : String(state.taxiYears)}
                onSelect={(value) => set("taxiYears", value === "" ? null : Number(value))}
              />
            </SetupField>
          </SetupCard>
        </>
      ) : null}
      {step === 2 ? (
      <MotionIn index={custom ? 5 : 2} count={cardCount}>
        <section className="glass-surface p-4 min-w-0 flex flex-col gap-3" aria-label="Lineup management">
          <SetupToggleGroup>
            {watching ? null : <SetupToggleRow first label="Auto-set my lineup" note="Starts your best healthy players each week. You can still change it." checked={state.auto} onChange={(v) => set("auto", v)} />}
            {canWatch ? <SetupToggleRow first={watching} label="Mock draft, then watch the season" note="Draft your team, then the season plays itself on the settings below. Counts as your free season." checked={state.watch} onChange={(v) => set("watch", v)} /> : null}
          </SetupToggleGroup>
          {watching ? <SimWatchSliders waivers={state.watchWaivers} trades={state.watchTrades} onWaivers={(v) => set("watchWaivers", v)} onTrades={(v) => set("watchTrades", v)} /> : null}
        </section>
      </MotionIn>
      ) : null}
      {/* One primary per step: Next until the last step, then the start. Starting early stays one tap away as the quiet action under the row. */}
      <SetupStickyBar
        warning={block}
        quiet={step < lastStep ? <Button type="submit" variant="ghost" loading={creating} disabled={Boolean(block)}>{league ? "Start the season" : "Start the draft"}</Button> : undefined}
      >
        <Button type="button" variant="ghost" onClick={step > 0 ? () => setStep(step - 1) : onBack}>Back</Button>
        {step < lastStep ? (
          <Button type="button" className="flex-1" fullWidth onClick={() => setStep(step + 1)}>Next: {SIM_SETUP_STEPS[step + 1].title}</Button>
        ) : (
          <Button type="submit" className="flex-1 glass-start" fullWidth loading={creating} disabled={Boolean(block)}>{league ? "Start the season" : "Start the draft"}</Button>
        )}
      </SetupStickyBar>
    </form>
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
  onSimTo,
  simToOpen,
  onSimToClose,
  onRunSimTo,
  simToResult,
  simToBusy,
  onSimToDone,
  onSimToForce,
  onSimToUndo,
  onSimToGoPro,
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
  flow: typeof SIM_FLOW_INITIAL;
  game: SimGame;
  ctx: SimCtx;
  preview: SimCtx["preview"];
  advancing: boolean;
  notice: { message: string; tone: SimGameTone } | null;
  clearNotice: () => void;
  onAdvance: () => void;
  onSimTo: () => void;
  simToOpen: boolean;
  onSimToClose: () => void;
  onRunSimTo: (request: SimToRequest) => void;
  simToResult: SimToResponse | null;
  simToBusy: string | null;
  onSimToDone: () => void;
  onSimToForce: () => void;
  onSimToUndo: () => Promise<boolean>;
  onSimToGoPro: () => void;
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
  const paywalled = simGamePaywalled(preview);
  const notif = useSimNotifications(ctx);
  const stage = flow.stage;
  const recap = flow.recaps[flow.recapIndex];
  const warnings = simAdvanceWarnings(game);
  const youLine = game.you;
  const inSeason = (stage === "week" || stage === "playoffs") && !draftRecap;
  const watch = simWatchSliders(game.settings) !== null;
  // What the stage shows when no recap, draft recap or sim-to result is up.
  const stageBody = (
  watch && stage === "final" ? (
    <SimWatchReportCard ctx={ctx} onStartGame={onStartGame} onHub={onHub} />
  ) : stage === "final" ? (
    <SimFinalView ctx={ctx} onNewGame={onNewGame} onHub={onHub} />
  ) : watch && inSeason ? (
    <SimWatchPlayback ctx={ctx} />
  ) : stage === "offseason" ? (
    <>
      <PillRow
        className="max-md:hidden"
        ariaLabel="Offseason sections"
        variant="fill"
        sticky
        options={[
          { label: "Offseason", value: "home" },
          { label: "Team", value: "team" },
          { label: "Trades", value: "trades" },
          { label: "League", value: "league" },
        ]}
        active={["team", "trades", "league"].includes(flow.tab) ? flow.tab : "home"}
        onSelect={(value) => onTab(value as SimTab)}
      />
      <div key={flow.tab} className="enter-rise flex-auto max-md:pb-16">
        {flow.tab === "team" ? <SimTeamTab ctx={ctx} onTrade={() => onTab("trades")} /> : null}
        {flow.tab === "trades" ? <SimTradesTab ctx={ctx} seed={tradeSeed} onSeedUsed={() => setTradeSeed(null)} /> : null}
        {flow.tab === "league" ? <SimLeagueTab ctx={ctx} /> : null}
        {["team", "trades", "league"].includes(flow.tab) ? null : <SimGameOffseason ctx={ctx} onTrade={() => onTab("trades")} onTeam={() => onTab("team")} />}
      </div>
    </>
  ) : (
    <>
      <PillRow
        className="max-md:hidden"
        ariaLabel="Game sections"
        variant="fill"
        sticky
        options={SIM_TABS.map((t) => ({ label: t.label, value: t.value, glyph: t.glyph, count: t.value === "trades" ? game.pending?.inbox ?? 0 : undefined }))}
        active={flow.tab}
        onSelect={(value) => onTab(value as SimTab)}
      />
      <div key={flow.tab} className="enter-rise flex-auto max-md:pb-16">
        {flow.tab === "home" ? <SimHomeTab ctx={ctx} setClaims={setClaims} onTab={onTab} /> : null}
        {flow.tab === "team" ? <SimTeamTab ctx={ctx} onTrade={() => onTab("trades")} /> : null}
        {flow.tab === "players" ? (
          <SimPlayersTab
            ctx={ctx}
            claims={claims}
            setClaims={setClaims}
            onTradeFor={(player) => {
              if (player.owner?.team_id) setTradeSeed({ partner: player.owner.team_id, get: player.id });
              onTab("trades");
            }}
          />
        ) : null}
        {flow.tab === "trades" ? <SimTradesTab ctx={ctx} seed={tradeSeed} onSeedUsed={() => setTradeSeed(null)} /> : null}
        {flow.tab === "league" ? <SimLeagueTab ctx={ctx} /> : null}
        {flow.tab === "more" ? <SimMoreTab ctx={ctx} onDeleted={onDeleted} onHub={onHub} /> : null}
      </div>
    </>
  )
  );
  const showBar = inSeason && !recap && !simToResult && !watch;
  const showOffBar = stage === "offseason" && !draftRecap && !recap;
  // The sim recap pins its own Continue / Undo bar in the dock; it replaces the footer pill so nothing overlaps.
  const showResultBar = Boolean(simToResult) && !draftRecap && !recap;
  const [moreOpen, setMoreOpen] = useState(false);
  // Phones: the footer slides away scrolling down and returns scrolling up (stays while a selection submit is showing).
  useFooterHideOnScroll(isSelectionAction(usePillState().ctx?.primary) || showResultBar); // the recap's Continue bar never slides away
  // Phones: the game orb (docked above the Advance pill) is the page navigator; the top PillRows render from md up.
  const showOrb = showBar || showOffBar || (stage === "draft" && !draftRecap && !recap);
  // Tell the global chrome the game draws its own orb + bar; the hub/setup screens do not, so they keep the global footer.
  useEffect(() => {
    simGameChrome.set(showOrb || showResultBar);
    return () => simGameChrome.set(false);
  }, [showOrb, showResultBar]);
  const orbNode = showOrb ? (
    <SimGameOrb
              tab={flow.tab}
              offseason={stage === "offseason"}
              inbox={game.pending?.inbox ?? 0}
              onTab={onTab}
              onMore={() => setMoreOpen(true)}
              onHub={onHub}
              onSimTo={showBar && !paywalled ? onSimTo : undefined}
            />
  ) : null;

  return (
    <SimRowAccordion>
    {/* Phones: a 100dvh flex column. Compact header on top, content flex-1, and the action pill + bottom tab bar as an in-flow
        sticky footer (no position:fixed, no JS placement), so iOS Safari viewport quirks cannot float it. */}
    <div className={`flex flex-auto flex-col gap-3 max-md:gap-2 dock-clear md:pb-3`}>
      <SimGameHeader game={game} onHub={onHub} onTeam={(id) => ctx.openTeam(id)} onMore={() => setMoreOpen(true)} onSearch={() => { requestSimPlayerSearchFocus(); onTab("players"); }} bell={<SimNotificationBell notif={notif} onOpenTab={onTab} />} />
      <div className="hidden items-center justify-between gap-2 md:flex">
        <div className="flex min-w-0 flex-col">
          <button type="button" className="tap-link text-xs font-bold self-start" style={{ color: "var(--color-accent)" }} onClick={onHub}>
            All games
          </button>
          <h2 className="text-lg font-extrabold break-words" data-testid="game-heading">{simWeekHeading(game)}</h2>
          {game.dynasty ? (
            <p className="text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="dynasty-progress">{simDynastyProgressLine(game.dynasty)}</p>
          ) : null}
          {youLine && stage !== "draft" ? (
            <div className="flex flex-wrap items-center gap-x-2 text-xs" style={{ color: "var(--color-text-muted)" }}>
              <SimTeamLink teamId={youLine.team_id} name={youLine.name} size="chip" bold={false} />
              <span>{simFmtRecord(youLine)}{youLine.rank ? ` · #${youLine.rank}` : ""} · {simFmtPts(youLine.pf)} PF</span>
            </div>
          ) : null}
        </div>
        <SimNotificationBell notif={notif} onOpenTab={onTab} />
      </div>

      {simPreviewBannerVisible(preview, flow.tab, stage) ? <SimPreviewBanner preview={preview} /> : null}
      {flow.paywall ? <PaywallCard flow={flow} onDismiss={onDismissPaywall} /> : null}
      <SimNotice message={notice?.message ?? ""} tone={notice?.tone} onDismiss={clearNotice} />
      {inSeason && !recap && !paywalled && warnings.length > 0 ? (
        <ul className="hidden flex-col gap-0.5 text-xs md:flex" style={{ color: "var(--color-text-muted)" }} aria-label="Before you advance">
          {warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      ) : null}
      {inSeason && !recap && !paywalled && !watch ? <SimStatusChips game={game} onTab={onTab} /> : null}

      {stage === "draft" ? (
        <SimGameDraft ctx={ctx} onComplete={onDraftComplete} />
      ) : draftRecap ? (
        <SimDraftRecapView recap={draftRecap.recap} ctx={ctx} onStart={onStartSeason} />
      ) : simToResult ? (
        <SimToResultView result={simToResult} onClose={onSimToDone} onTab={(tab) => onTab(tab)} onForce={onSimToForce} onGoPro={onSimToGoPro} playoffTeams={game.settings.playoff_teams} />
      ) : recap ? (
        <>
          <SimWeekRecapStory recap={recap} index={flow.recapIndex} total={flow.recaps.length} ctx={ctx} onNext={onRecapNext} onClose={onRecapClose} onFixLineup={() => { onRecapClose(); onTab("team"); }} />
          {/* The story is a full-screen overlay. Whatever it does (hidden by the overlay stack, dismissed natively) the stage page stays rendered underneath, so a recap can never leave an empty body. */}
          {stageBody}
        </>
      ) : (
        stageBody
      )}
      <BottomDock testId="sim-bottom-stack">
        {showResultBar && simToResult ? <SimToResultBar result={simToResult} onClose={onSimToDone} onUndo={game.daily ? undefined : onSimToUndo} /> : <SimPillHost standalone={!showBar && !showOffBar} orb={orbNode} />}
        {showOffBar ? <SimOffseasonBar ctx={ctx} onTab={onTab} orb={orbNode} tab={flow.tab} /> : null}
        {showBar ? <SimActionBar ctx={ctx} paywalled={paywalled} advancing={advancing} onAdvance={onAdvance} onSimTo={onSimTo} onTab={onTab} orb={orbNode} tab={flow.tab} /> : null}
      </BottomDock>
      {simToOpen ? <SimToSheet ctx={ctx} open={simToOpen} onClose={onSimToClose} onRun={onRunSimTo} /> : null}
      {simToBusy ? (
        <div className="fixed inset-x-0 bottom-24 z-40 mx-auto flex w-fit max-w-[90vw] items-center gap-2 glass-surface px-4 py-2 text-sm font-bold" role="status" aria-live="polite" data-testid="sim-to-progress">
          <span className="inline-block h-3 w-3 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />
          {simToProgressLabel(simToBusy)}
        </div>
      ) : null}
      <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} title="Game menu" description="Rules, reset the week, or leave this game.">
        <SimMoreTab ctx={ctx} onDeleted={() => { setMoreOpen(false); onDeleted(); }} onHub={() => { setMoreOpen(false); onHub(); }} />
      </Sheet>
    </div>
    </SimRowAccordion>
  );
}

export function SimMoreTab({ ctx, onDeleted, onHub }: { ctx: SimCtx; onDeleted: () => void; onHub: () => void }) {
  const { game, gameId, call } = ctx;
  const [celebrations, setCelebrations] = useSimCelebrations();
  const s = game.settings;

  async function revert(): Promise<boolean> {
    const body = await call(() => api.revertSimWeek(gameId));
    if (!body?.game) return false;
    ctx.setGame(body.game);
    ctx.bump();
    ctx.notify(body.reverted ? "This week's decisions were reset." : "Nothing to reset this week.", "success");
    return true;
  }
  async function remove(): Promise<boolean> {
    const body = await call(() => api.deleteSimGame(gameId));
    if (!body) return false;
    onDeleted();
    return true;
  }

  return (
    <div className="flex flex-col gap-2">
      {(() => {
        const h = simMenuHero(game, SIM_DIFFICULTY_COPY[s.difficulty].label, SIM_SCORING_LABELS[s.scoring] ?? String(s.scoring));
        return <Hero label={h.label} value={h.value} context={h.context} tone="accent" testId="sim-menu-hero" />;
      })()}
      {game.daily ? null : (
      <CompactModule
        id="sim.menu.week"
        title="This week"
        parts={[{ key: "u", text: "Undo lineup edits, claims, cuts and trades", strong: true }, { key: "n", text: "not an advanced week", tone: "muted" }]}
        tone="warning"
        persist={false}
      >
        <p className="text-sm">Undo this week&apos;s lineup edits, claims, cuts and trades back to how the week started. You cannot undo a week you already advanced.</p>
        <ConfirmInPlace label="Reset this week" buttonVariant="secondary" size="sm" onConfirm={revert} />
      </CompactModule>
      )}

      <CompactModule id="sim.menu.celebrations" title="Celebrations" parts={[{ key: "c", text: celebrations ? "On" : "Off", strong: true }]} tone="accent" persist={false}>
        <SetupToggleGroup>
          <SetupToggleRow first label="Celebrations" note="Pick reveals, score roll-ins, win and loss stamps and streak badges." checked={celebrations} onChange={setCelebrations} />
        </SetupToggleGroup>
      </CompactModule>

      <SimRealismModule ctx={ctx} />

      <CompactModule id="sim.menu.rules" title="League rules" parts={simRulesParts(s)} tone="muted" defaultOpen>
        <ul className="flex flex-col gap-2 text-sm">
          {([
            ["stats", "accent", `${simSettingsSummary(s)} · ${SIM_DIFFICULTY_COPY[s.difficulty].label}`],
            ["lineup", "success", `Starters: ${s.slots.join(", ")} · roster limit ${s.roster_limit}`],
            ["trophy", "warning", `${s.regular_weeks}-week season, ${s.playoff_teams}-team playoffs. Trade deadline: week ${s.trade_deadline_week}.`],
            ["waiver", "accent", "Waiver claims resolve when you advance, before games are scored, worst record first."],
          ] as const).map(([glyph, tone, text]) => (
            <li key={glyph} className="flex items-start gap-2">
              <ReviewGlyphChip glyph={glyph} tone={tone} size={24} />
              <span className="flex-1 min-w-0">{text}</span>
            </li>
          ))}
        </ul>
      </CompactModule>

      <CompactModule id="sim.menu.game" title="Game" parts={[{ key: "a", text: "All games", strong: true }, { key: "d", text: "Delete this game", tone: "danger" as const }]} tone="danger" persist={false} defaultOpen>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={onHub}>All games</Button>
        <ConfirmInPlace
          variant="button"
          mode="sheet"
          size="sm"
          label="Delete game"
          keepLabel="Keep it"
          prompt={game.daily ? "Delete this game? Today's try stays used." : "Delete this game?"}
          confirmLabel="Delete"
          errorText="Could not delete it. Try again."
          onConfirm={remove}
        />
      </div>
      </CompactModule>
    </div>
  );
}
