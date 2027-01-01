import React, { useEffect, useMemo, useRef, useState } from 'react';
import { InteractionManager, Linking, View } from 'react-native';
import { isSimQuickStartUrl } from '../lib/simDeepLink';
import { tryTabFromUrl } from '../lib/tryDeepLink';
import type { SampleTab } from '../lib/sampleLeague';
import PressableScale from '../components/PressableScale';
import AppBackground from '../components/AppBackground';
import { DarkTheme, DefaultTheme, NavigationContainer, type Theme } from '@react-navigation/native';
import { createNativeStackNavigator, type NativeStackNavigationOptions } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import type { DraftPickAsset, RankedPlayer } from '../lib/api';
import HeaderBackdrop from '../components/HeaderBackdrop';
import AppFooter from '../components/AppFooter';
import GmOrb from '../components/GmOrb';
import TradeOutcomePrompt from '../components/TradeOutcomePrompt';
import PushKeepPrompt from '../components/PushKeepPrompt';
import PurchaseSyncWatcher from '../components/PurchaseSyncWatcher';
import { pushTapQueue } from '../lib/pushNotifications';
import GuessThePlayerPrompt from '../components/GuessThePlayerPrompt';
import GuessThePlayerNameMatchPrompt from '../components/GuessThePlayerNameMatchPrompt';
import { navigationRef } from './navigationRef';
import { isFriendCreateUrl, joinCodeFromUrl } from '../lib/friendLeagues';
import { friendTokenFromUrl } from '../lib/simFriends';
import { peekPendingFriendAdd, takePendingFriendAdd } from '../lib/pendingFriendAdd';
import { peekPendingJoin, restorePendingJoin } from '../lib/pendingJoin';
import '../lib/pendingJoinStorage';

import { useAuth } from '../context/AuthContext';
import { useOnboarding } from '../context/OnboardingContext';
import { useThemeMode } from '../context/ThemeModeContext';
import LoginScreen from '../screens/LoginScreen';
import type { DeskGame } from '../lib/deskTypes';
import { PlayerQuickViewProvider } from '../context/PlayerQuickViewContext';
import type { OfferPrefill } from '../lib/tradeOffer';
import type { MultiTransfer } from '../lib/multiTeamTrade';
import LoadingScreen from '../screens/LoadingScreen';
import { withinDeadline } from '../lib/onboardingGate';
import { trackScreen } from '../lib/analytics';
import { noteSurfaceOpened } from '../lib/announceGate';
import { isLegacyRedirectRoute } from '../lib/homeRedirects';
import { preloadInSequence } from '../lib/lazyModule';
import { getLastLeague } from '../lib/lastLeague';
import { decideLaunchRoute, type LaunchRoute } from '../lib/launchRoute';
import { lapsedTrialExpiration } from '../lib/revenuecat';
import { getShownTrialLapseExpiration } from '../lib/trialLapsedSeen';
import { isShowcaseModeEnabled } from '../lib/showcaseMode';
import { useReducedMotion } from 'react-native-reanimated';
import TabsNavigator from './TabsNavigator';
import { pageOptions, stackScreenOptions } from './screenOptions';
import { SCREEN_COMPONENTS, TOP_SCREEN_LOADERS } from './screens';
import { ROOT_ONLY_PAGES, TAB_STACK_PAGES, TABS_ROUTE, type RootRouteName } from './routeTable';
import { clearParkedTabs, rootTabsRouter, tabsRouteParams } from './tabsRouter';
import { UsernameGateProvider } from '../context/UsernameGateContext';

/** Deadline for each device-storage read that decides the cold-start screen. */
const LAUNCH_READ_MS = 3000;



export type RootStackParamList = {
  /** The kept-alive tabs (navigation/TabsNavigator.tsx). `screen`/`params`/`pop` pick the tab and its root page; `lg` is the league the tabs show (navigation/tabsRouter.ts). */
  Tabs: { screen?: string; params?: object; initial?: boolean; pop?: boolean; lg?: string } | undefined;
  /** `openAddLeague`: opens Home's Add League sheet on arrival (the header
   * league switcher's "Add a league" row). */
  /** `focus: 'standing'` scrolls to the cross-league standing section (the retired Portfolio page). */
  /** `connectPlatform`: with `openAddLeague`, opens the sheet on that platform's connect step (a saved league whose login ended). */
  Home: { openAddLeague?: boolean; connectPlatform?: 'yahoo' | 'espn'; focus?: 'standing' } | undefined;
  /** The retired Desk: a deep link or old saved state that names it is sent to the league dashboard (navigation/openToday.tsx). */
  Desk: undefined;
  /** Moves across every league (Today's "See all") and Play (from the menu). */
  Moves: undefined;
  /** This week's NFL games (the menu's NFL games row); each game opens GameDetail. */
  NflGames: undefined;
  Play: undefined;
  /** Your players across leagues (menu, General) and one NFL game opened from Today's scores. */
  YourPlayers: undefined;
  GameDetail: { game: DeskGame };
  Onboarding: { replay?: boolean } | undefined;
  LeagueDetail: { leagueId: string; leagueName: string };
  TeamRoster: { ownerName: string; playerIds: string[]; leagueId: string; leagueName: string; rosterId: string };
  /** `fromOnboarding`: shown as the first-run trial offer right after the
   * intro carousel (web-next's OnboardingPaywall step), so closing it means
   * "continue free" and finishes onboarding. 'getStarted' = finished the
   * carousel (arms Team Situation routing), 'skip' = skipped it. */
  Paywall: { fromOnboarding?: 'getStarted' | 'skip' } | undefined;
  TrialLapsed: undefined;
  /** playerId/playerName filter the feed to one player's news (quick view's "See all news"). */
  /** News hosts two tabs: NFL news and My League (the retired League Recaps page, with its own recapsTab/week). */
  News: {
    playerId?: string;
    playerName?: string;
    initialTab?: 'nfl' | 'league';
    leagueId?: string;
    leagueName?: string;
    recapsTab?: 'recap' | 'roundup' | 'history' | 'storylines';
    week?: number;
  } | undefined;
  /** leagueId/leagueName: My Team links here so the league-type setting (League settings) stays reachable. */
  More: { leagueId?: string; leagueName?: string } | undefined;
  /** Hidden design-system reference; reachable only by long-pressing the Legal heading on More. */
  Design: undefined;
  /** Static fictional demo league for users with no league connected yet. */
  /** `tab`: open on that sample view (deep link fantasygmlab://try/<topic>, lib/tryDeepLink.ts). */
  SampleLeague: { tab?: SampleTab } | undefined;
  LegalPage: { pageKey: string };
  HowWeEvaluate: undefined;
  FirstLeagueGuide: undefined;
  Basketball: undefined;
  BasketballRecap: undefined;
  Players: { leagueId: string; leagueName: string; tab?: 'players' | 'prospects' };
  PlayerDetail: {
    player: RankedPlayer;
    leagueId: string;
    leagueName: string;
    /** Tab to open on (the quick view's "See all news" opens 'news'). */
    initialTab?: 'stats' | 'trends' | 'schedule' | 'career' | 'news';
  };
  PlayerCompare: { player: RankedPlayer; leagueId: string; leagueName: string };
  GmTargets: { leagueId: string; leagueName: string };
  TeamStance: { leagueId: string; leagueName: string };
  GmPlan: { leagueId: string; leagueName: string; initialTab?: 'overview' | 'trades' | 'core' | 'watching' };
  /** A league page like its sibling tabs; a caller or deep link with no league falls back to the last league opened. */
  TradeHistory: { leagueId?: string; leagueName?: string } | undefined;
  Community: undefined;
  /** "What FantasyDesk can do". League params only when a link carries one (else the last league). */
  Features: { leagueId?: string; leagueName?: string } | undefined;
  Waivers: { leagueId: string; leagueName: string; playerId?: string; tab?: 'recommended' | 'explore' | 'watchlist' };
  // Retired: redirects to News > My League (lib/homeRedirects.ts).
  Recap: { leagueId: string; leagueName: string; initialTab?: 'recap' | 'roundup'; week?: number };
  // `focus: 'alerts'` expands and scrolls to the Alerts section.
  /** `cameFrom`: the leagues left behind by "Other leagues" on Today (lib/leagueTrail.ts); Back returns to the newest. */
  Dashboard: { leagueId: string; leagueName: string; focus?: 'alerts'; fromLaunch?: boolean; cameFrom?: Array<{ leagueId: string; leagueName: string }> };
  // Single consolidated host for Trade Hub ("Hub"), Trade Finder
  // ("Finder"), and Trade Analyzer ("Analyzer") — see TradesScreen.
  // `initialTab` defaults to 'block' when omitted. `tradePlayer` is the
  // player a PlayerDetail / Players "Add to Trade" or "Find trades" shortcut
  // started from: 'make' files them on the right side of Trade Analyzer,
  // 'search' pre-selects them in Trade Finder and runs the search.
  Trades: {
    leagueId: string;
    leagueName: string;
    initialTab?: 'block' | 'search' | 'make';
    tradePlayer?: RankedPlayer;
    // GM Plan "View details": Trade Hub opens on the idea whose package holds this player (web: ?playerId=).
    highlightPlayerId?: string;
    // A built offer ("Build an offer") loaded into the Analyzer tab to tweak/share.
    offerPrefill?: OfferPrefill;
    // A 3-team idea from Trade Hub, loaded into the Analyzer's Multi-team builder and graded.
    multiPrefill?: MultiTransfer[];
  };
  // "Build an offer": 2-3 built packages to get a player off another team.
  TradeOffer: { leagueId: string; leagueName: string; playerId: string };
  // `metric` picks which TeamRanking rank field the leaderboard sorts/labels
  // by (defaults to 'power' when omitted, matching every pre-existing
  // caller) — added so My Team's Age tile (TeamAnalysisPanel) can drill
  // into a real per-team Age tier list via this same shared leaderboard
  // instead of needing a standalone screen.
  Teams: {
    leagueId: string;
    leagueName: string;
    metric?: 'power' | 'franchise' | 'draft_capital' | 'starter' | 'bench' | 'age';
    // League Rankings hosts two tabs (Rankings / Playoff Odds); defaults to
    // 'rankings'. Ignored for ESPN leagues, which only have Rankings.
    initialTab?: 'rankings' | 'playoff';
  };
  // Retired: Playoff Odds is now the 'playoff' tab of Teams. Kept registered
  // as a redirect (see lib/homeRedirects.ts) so deep links and stale nav
  // state still resolve.
  PlayoffOdds: { leagueId: string; leagueName: string };
  Games: { leagueId: string; leagueName: string; tab?: 'sim' | 'pickem' };
  Commissioner: { leagueId: string; leagueName: string };
  DraftCenter: { leagueId: string; leagueName: string; tab?: 'overview' | 'picks' | 'live' };
  FantasySim: { leagueId: string; leagueName: string };
  PickDetail: { pick: DraftPickAsset; leagueId: string; leagueName: string };
  MyTeam: { leagueId: string; leagueName: string; tab?: 'needs' };
  /** `plan`: open the lineup planner on that move (`swap`, with `out` and `in` player ids) or on every suggested move (`all`); from Today's Swap / Fix all. */
  Matchup: { leagueId: string; leagueName: string; plan?: 'swap' | 'all'; out?: string; in?: string };
  Alerts: { leagueId: string; leagueName: string };
  // Not league-scoped — shared prospect pool + personal watchlist span every league.
  // Retired as a menu page: Players > Prospects (redirects when a league is known).
  CollegeProspects: undefined;
  // Not league-scoped — the whole point is standing/needs across every
  // saved league at once, not one league's context.
  Portfolio: undefined;
  // quickStart (deep link fantasygmlab://gm-game?quickstart=1): open straight into a Quick game, no league needed.
  GmGame: { quickStart?: boolean; gameId?: string } | undefined;
  // Fantasy Sim friend lobbies: the public list, the create form and one lobby by its six letter code.
  SimLeagues: undefined;
  SimLeagueDetail: { id: string };
  SimLeaderboard: undefined;
  SimDailyBoard: undefined;
  SimGauntlet: undefined;
  SimGauntletNight: { night: number };
  SimProfile: { publicId: string };
  SimLeagueLineup: { id: string };
  SimLeagueCommissioner: { id: string };
  SimLeagueTrades: { id: string; partner?: string; get?: string; give?: string };
  SimLeagueChat: { id: string };
  SimLeagueDraft: { id: string };
  SimLeaguePlayers: { id: string };
  SimLeagueFeed: { id: string };
  SimLeagueSeason: { id: string };
  SimLobby: undefined;
  SimLobbyCreate: undefined;
  SimLobbyDetail: { code: string };
  SimLobbyCommissioner: { code: string };
  // Friends leagues (the beginner path), only reachable when the server says the feature is on. `FriendInvite` is also in the signed-out stack.
  FriendLeagueHome: { code: string };
  FriendInvite: { code: string };
  Friends: { tab?: 'friends' | 'chats' | 'community'; leagueId?: string; leagueName?: string; sim?: string } | undefined;
  FriendAdd: { token: string };
  Lesson: { lessonKey: string; code?: string };
  // Founder-only (server enforces founder_ops; the screen also bounces non-founders).
  FounderAnalytics: undefined;
  // Sleeper-only (gated like the other league screens) — read-only draft room.
  LiveDraft: { leagueId: string; leagueName: string };
  GuessThePlayerLeaderboard: { leagueId: string; leagueName: string };
};

// The floating chrome takes no props: memoised so a navigation (which re-renders RootNavigator) does not re-render it.
const MemoGmOrb = React.memo(GmOrb);
const MemoTradeOutcomePrompt = React.memo(TradeOutcomePrompt);
const MemoPushKeepPrompt = React.memo(PushKeepPrompt);
const MemoPurchaseSyncWatcher = React.memo(PurchaseSyncWatcher);
const MemoGuessThePlayerPrompt = React.memo(GuessThePlayerPrompt);
const MemoGuessThePlayerNameMatchPrompt = React.memo(GuessThePlayerNameMatchPrompt);

const AppStack = createNativeStackNavigator<RootStackParamList>();
const AuthStack = createNativeStackNavigator();

const PRELOAD_GAP_MS = 150;

/** Every page the root stack registers besides the Tabs host (the Design reference page only in development). */
const ROOT_PAGES: RootRouteName[] = [...TAB_STACK_PAGES, ...ROOT_ONLY_PAGES].filter((name) => __DEV__ || name !== 'Design');
const TABS_OPTIONS = { headerShown: false };

/**
 * The root stack, memoised. RootNavigator re-renders on every navigation (it tracks the current route for the footer), and the
 * stack's ~55 screen elements and option objects must not be rebuilt each time: their inputs change only with the theme,
 * the reduce-motion setting or the signed-in session.
 */
const AppStackTree = React.memo(function AppStackTree({
  showOnboardingFirst,
  launchRoute,
  stackOptions,
  perPageOptions,
}: {
  showOnboardingFirst: boolean;
  launchRoute: LaunchRoute | null;
  stackOptions: NativeStackNavigationOptions;
  perPageOptions: Record<string, NativeStackNavigationOptions | undefined>;
}) {
  return (
    <AppStack.Navigator
      // Remounts the stack (with a fresh initialRouteName) the moment onboardingComplete flips from false to true,
      // so completing/skipping the tutorial lands on Home without any manual navigation.reset call.
      key={showOnboardingFirst ? 'onboarding-first' : 'app'}
      initialRouteName={showOnboardingFirst ? 'Onboarding' : launchRoute?.name === 'Dashboard' ? TABS_ROUTE : 'Home'}
      screenOptions={stackOptions}
      // Pages that are the roots of the bottom tabs (Dashboard, MyTeam, Players, Waivers, Trades) are reached through
      // the Tabs host; this rewrites any navigate / popTo / replace that names one (navigation/tabsRouter.ts).
      UNSTABLE_router={rootTabsRouter}
    >
      <AppStack.Screen
        name={TABS_ROUTE}
        component={TabsNavigator}
        options={TABS_OPTIONS}
        initialParams={launchRoute?.name === 'Dashboard' ? (tabsRouteParams('Dashboard', launchRoute.params as Record<string, unknown>) as never) : undefined}
      />
      {ROOT_PAGES.map((name) => (
        <AppStack.Screen key={name} name={name} component={SCREEN_COMPONENTS[name]} options={perPageOptions[name]} />
      ))}
    </AppStack.Navigator>
  );
});

export default function RootNavigator() {
  const { session, loading, signInAsGuest } = useAuth();
  const { onboardingComplete } = useOnboarding();
  // Ad / share deep link fantasygmlab://gm-game?quickstart=1: remembered until a session exists (a brand-new
  // visitor gets a disposable guest session, like Connect), then opens Fantasy Sim straight into a Quick game.
  const [pendingSimQuickStart, setPendingSimQuickStart] = useState(false);
  useEffect(() => {
    const take = (url: string | null) => {
      if (isSimQuickStartUrl(url)) setPendingSimQuickStart(true);
    };
    Linking.getInitialURL().then(take).catch(() => {});
    const sub = Linking.addEventListener('url', (event) => take(event.url));
    return () => sub.remove();
  }, []);
  // Ad deep link fantasygmlab://try/<topic> (web twin /try/<topic>): opens the no-account Sample league on the matching
  // tab. The sample league is registered in BOTH stacks, so this works signed out and signed in.
  const [pendingTryTab, setPendingTryTab] = useState<SampleTab | null>(null);
  useEffect(() => {
    const take = (url: string | null) => {
      const tab = tryTabFromUrl(url);
      if (tab) setPendingTryTab(tab);
    };
    Linking.getInitialURL().then(take).catch(() => {});
    const sub = Linking.addEventListener('url', (event) => take(event.url));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!pendingTryTab || loading || (session && onboardingComplete !== true)) return;
    const id = setInterval(() => {
      if (!navigationRef.isReady()) return;
      clearInterval(id);
      setPendingTryTab(null);
      navigationRef.navigate('SampleLeague', { tab: pendingTryTab });
    }, 100);
    return () => clearInterval(id);
  }, [pendingTryTab, loading, session, onboardingComplete]);
  // Friends leagues: fantasygmlab://join/CODE (or the https link) opens the invite view, fantasygmlab://friends/new (an old link) opens the real make-a-league screen, SimLobbyCreate.
  // The invite screen is in both stacks, so a signed-out friend sees the league first. A guest sign-in mid-join resumes it here.
  const [pendingFriend, setPendingFriend] = useState<{ kind: 'create' } | { kind: 'join'; code: string } | { kind: 'add'; token: string } | null>(null);
  useEffect(() => {
    const take = (url: string | null) => {
      const code = joinCodeFromUrl(url);
      const addToken = friendTokenFromUrl(url);
      if (addToken) setPendingFriend({ kind: 'add', token: addToken });
      else if (code) setPendingFriend({ kind: 'join', code });
      else if (isFriendCreateUrl(url)) setPendingFriend({ kind: 'create' });
    };
    Linking.getInitialURL().then(take).catch(() => {});
    const sub = Linking.addEventListener('url', (event) => take(event.url));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!session) return;
    let cancelled = false;
    let addResumed = false;
    // A lobby ask made before the app was ended (the confirmation mail) is read back from the device first, once, if it is under an hour old.
    void restorePendingJoin().then(() => {
      if (cancelled || addResumed) return;
      const resumed = peekPendingJoin();
      if (resumed) setPendingFriend({ kind: 'join', code: resumed.code });
    });
    // A friend link opened while signed out resumes after sign-in (memory only, taken once).
    const resumedAdd = peekPendingFriendAdd();
    if (resumedAdd) {
      takePendingFriendAdd();
      addResumed = true; // the friend link wins, as before
      setPendingFriend({ kind: 'add', token: resumedAdd });
    }
    return () => {
      cancelled = true;
    };
  }, [session]);
  useEffect(() => {
    if (!pendingFriend || loading) return;
    if (pendingFriend.kind === 'create' && !session) return;
    const id = setInterval(() => {
      if (!navigationRef.isReady()) return;
      clearInterval(id);
      setPendingFriend(null);
      if (pendingFriend.kind === 'join') navigationRef.navigate('FriendInvite', { code: pendingFriend.code });
      else if (pendingFriend.kind === 'add') navigationRef.navigate('FriendAdd', { token: pendingFriend.token });
      else navigationRef.navigate('SimLobbyCreate');
    }, 100);
    return () => clearInterval(id);
  }, [pendingFriend, loading, session]);
  const guestTried = useRef(false);
  useEffect(() => {
    if (!pendingSimQuickStart || loading || session || guestTried.current) return;
    guestTried.current = true;
    void signInAsGuest();
  }, [pendingSimQuickStart, loading, session, signInAsGuest]);
  useEffect(() => {
    if (!pendingSimQuickStart || !session || onboardingComplete === null) return;
    const id = setInterval(() => {
      if (!navigationRef.isReady()) return;
      clearInterval(id);
      setPendingSimQuickStart(false);
      navigationRef.navigate('GmGame', { quickStart: true });
    }, 100);
    return () => clearInterval(id);
  }, [pendingSimQuickStart, session, onboardingComplete]);
  const { colors, isDark } = useThemeMode();
  const reducedMotion = useReducedMotion();
  const stackOptions = useMemo(() => stackScreenOptions(colors, reducedMotion), [colors, reducedMotion]);
  const perPageOptions = useMemo(() => Object.fromEntries(ROOT_PAGES.map((n) => [n, pageOptions(n, colors)])), [colors]);
  // Tracked purely so the GM orb / trade-outcome prompt can hide themselves
  // while the first-launch tutorial is the active screen — slide 3 already
  // explains the orb as a static stand-in, and letting the real (tappable,
  // stateful) orb float over the other four slides would be a distracting
  // duplicate of what the screen is teaching. Neither GmOrb nor
  // TradeOutcomePrompt is otherwise touched.
  const [currentRouteName, setCurrentRouteName] = useState<string | undefined>(undefined);
  // Params too (never tracked): the app footer reads the league out of them to pick its tabs.
  const [currentRouteParams, setCurrentRouteParams] = useState<object | undefined>(undefined);
  const lastTrackedRoute = useRef<string | undefined>(undefined);
  const shownRouteKey = useRef<string | undefined>(undefined);
  const updateCurrentRoute = () => {
    const current = navigationRef.getCurrentRoute();
    const name = current?.name;
    // A new page (not a page setting its own params): what it opens with is not read out as news (lib/useAnnounce.ts).
    if (current && current.key !== shownRouteKey.current) {
      shownRouteKey.current = current.key;
      noteSurfaceOpened();
    }
    setCurrentRouteName(name);
    setCurrentRouteParams(current?.params as object | undefined);
    // Screen NAME only (never params, which carry league ids).
    // Redirect-only legacy routes are not real views; the destination is tracked.
    if (name && name !== lastTrackedRoute.current && !isLegacyRedirectRoute(name)) {
      lastTrackedRoute.current = name;
      // The fictional sample league is never tracked (no analytics pollution).
      if (name !== 'SampleLeague') trackScreen(name);
    }
  };

  const signedIn = Boolean(session);
  // A tapped push is routed only once signed in with onboarding finished (and the navigator is ready).
  const pushGateOpen = signedIn && onboardingComplete === true;
  useEffect(() => {
    pushTapQueue.setGateOpen(pushGateOpen);
  }, [pushGateOpen]);
  useEffect(() => {
    if (!signedIn) return;
    const task = InteractionManager.runAfterInteractions(() => {
      preloadInSequence(TOP_SCREEN_LOADERS, (run) => setTimeout(run, PRELOAD_GAP_MS));
    });
    return () => task.cancel();
  }, [signedIn]);

  const navigationTheme: Theme = {
    ...(isDark ? DarkTheme : DefaultTheme),
    colors: {
      ...(isDark ? DarkTheme.colors : DefaultTheme.colors),
      primary: colors.accent,
      // Solid: every screen is opaque and draws the stadium picture itself (navigation/screens.tsx).
      background: colors.background,
      card: 'transparent',
      text: colors.textPrimary,
      border: colors.hairline,
      notification: colors.danger,
    },
  };

  // Cold-start route, decided once per signed-in session after the onboarding flag is known (lib/launchRoute.ts). Reads
  // only device storage + the already-restored purchase state, never Home's network requests. Anything unreadable
  // resolves to Home. The trial-lapse page and a tapped push keep precedence (Home / the push queue own those).
  const [launchRoute, setLaunchRoute] = useState<LaunchRoute | null>(null);
  const launchSessionUser = session?.user?.id ?? null;
  // Signing out (or in as someone else) drops the parked tabs of "All leagues": nothing of one account may come back for another.
  useEffect(() => clearParkedTabs(), [launchSessionUser]);
  useEffect(() => {
    if (!session) {
      setLaunchRoute(null);
      return;
    }
    if (onboardingComplete === null) return;
    let cancelled = false;
    (async () => {
      let last: unknown = null;
      let trialLapseUnseen = false;
      if (onboardingComplete === true) {
        try {
          // Device-storage reads, each with a deadline: a stuck read opens Home instead of holding the loading screen.
          const lastRead = await withinDeadline(getLastLeague(), LAUNCH_READ_MS);
          last = lastRead === 'timeout' ? null : lastRead;
          if (last) {
            // Purchase state is normally local, but if it is slow to answer we cannot rule a lapse out: go via Home,
            // which runs the trial-lapse redirect itself, rather than risk skipping it.
            const lapse = await Promise.race([
              lapsedTrialExpiration(),
              new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 1500)),
            ]);
            trialLapseUnseen = lapse === 'timeout' || (Boolean(lapse) && (await withinDeadline(getShownTrialLapseExpiration(), LAUNCH_READ_MS)) !== lapse);
          }
        } catch {
          last = null;
        }
      }
      if (cancelled) return;
      setLaunchRoute(
        decideLaunchRoute({
          signedIn: true,
          onboardingComplete,
          lastLeague: last,
          trialLapseUnseen,
          pendingPushTap: pushTapQueue.isHoldingScreen(),
          showcaseMode: isShowcaseModeEnabled(),
        }),
      );
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per user + onboarding flag, not per session refresh
  }, [launchSessionUser, onboardingComplete]);

  // While signed in, also hold on LoadingScreen until the onboarding flag
  // has been read from storage (see OnboardingContext) — otherwise the very
  // first frame after sign-in would briefly assume "not completed" and
  // flash the tutorial before the AsyncStorage read resolves.
  if (loading || (session && (onboardingComplete === null || launchRoute === null))) {
    return (
      <LoadingScreen />
    );
  }

  // Drives the AppStack's initial screen only (see below) — a returning
  // user with the flag already true is unaffected even while this is
  // computed on every render.
  const showOnboardingFirst = Boolean(session) && onboardingComplete === false;
  // The whole first-run flow (carousel + its trial-offer Paywall step) hides
  // the orb, not just the Onboarding route itself.
  const hideFloatingChrome = currentRouteName === 'Onboarding' || showOnboardingFirst;
  // League chat fills the screen like a messages app: the typing bar sits where the footer would be.
  const hideFooter = hideFloatingChrome || currentRouteName === 'SimLeagueChat';

  return (
    <PlayerQuickViewProvider>
    <UsernameGateProvider>
    <View style={{ flex: 1, backgroundColor: colors.background }}>
    {/* Signed-in screens draw their own background (navigation/screens.tsx); the sign-in stack is transparent over this one. */}
    {session ? null : <AppBackground />}
    <NavigationContainer
      ref={navigationRef}
      theme={navigationTheme}
      onReady={() => {
        updateCurrentRoute();
        pushTapQueue.flush();
      }}
      onStateChange={updateCurrentRoute}
    >
      {session ? (
        <View style={{ flex: 1 }}>
        <AppStackTree
          showOnboardingFirst={showOnboardingFirst}
          launchRoute={launchRoute}
          stackOptions={stackOptions}
          perPageOptions={perPageOptions}
        />
        {hideFooter ? null : <MemoGmOrb />}
        {/* The smart footer pill (the orb lives inside it on phones); it hides itself on the Sim, modals and tablets. */}
        <AppFooter routeName={currentRouteName} routeParams={currentRouteParams} hideChrome={hideFooter} />
        {hideFloatingChrome ? null : <MemoTradeOutcomePrompt />}
        {hideFloatingChrome ? null : <MemoPushKeepPrompt />}
        {/* Store says Pro, server says Free: ask the server to re-read this account's purchases (renders nothing). */}
        <MemoPurchaseSyncWatcher />
        {hideFloatingChrome || onboardingComplete !== true ? null : <MemoGuessThePlayerPrompt />}
        {hideFloatingChrome || onboardingComplete !== true ? null : <MemoGuessThePlayerNameMatchPrompt />}
        </View>
      ) : (
        <AuthStack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }}>
          <AuthStack.Screen name="Login" component={LoginScreen} />
          {/* The sample league needs no account: reachable from the sign-in screen (first-time-user audit F2). */}
          <AuthStack.Screen
            name="SampleLeague"
            component={SCREEN_COMPONENTS.SampleLeague}
            options={{
              headerShown: true,
              title: 'Sample league',
              headerBackButtonDisplayMode: 'minimal',
              headerTransparent: true,
              headerStyle: { backgroundColor: 'transparent' },
              headerBackground: () => <HeaderBackdrop />,
              headerTintColor: colors.textPrimary,
              headerShadowVisible: false,
              headerTitleAlign: 'center',
            }}
          />
          {/* A friend opens an invite link before they have an account: they see the league first (logged-out preview). */}
          <AuthStack.Screen
            name="FriendInvite"
            component={SCREEN_COMPONENTS.FriendInvite}
            options={{
              headerShown: true,
              title: 'League invite',
              headerBackButtonDisplayMode: 'minimal',
              headerTransparent: true,
              headerStyle: { backgroundColor: 'transparent' },
              headerBackground: () => <HeaderBackdrop />,
              headerTintColor: colors.textPrimary,
              headerShadowVisible: false,
              headerTitleAlign: 'center',
            }}
          />
          {/* The same for a friend link: they see who it is first, then sign in and the add resumes. */}
          <AuthStack.Screen
            name="FriendAdd"
            component={SCREEN_COMPONENTS.FriendAdd}
            options={{
              headerShown: true,
              title: 'Add a friend',
              headerBackButtonDisplayMode: 'minimal',
              headerTransparent: true,
              headerStyle: { backgroundColor: 'transparent' },
              headerBackground: () => <HeaderBackdrop />,
              headerTintColor: colors.textPrimary,
              headerShadowVisible: false,
              headerTitleAlign: 'center',
            }}
          />
        </AuthStack.Navigator>
      )}
    </NavigationContainer>
    </View>
    </UsernameGateProvider>
    </PlayerQuickViewProvider>
  );
}
