import React, { useEffect, useRef, useState } from 'react';
import { InteractionManager, Linking, View } from 'react-native';
import { isSimQuickStartUrl } from '../lib/simDeepLink';
import { tryTabFromUrl } from '../lib/tryDeepLink';
import type { SampleTab } from '../lib/sampleLeague';
import PressableScale from '../components/PressableScale';
import AppBackground from '../components/AppBackground';
import { DarkTheme, DefaultTheme, NavigationContainer, type Theme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';

import type { DraftPickAsset, RankedPlayer } from '../lib/api';
import HeaderBackdrop from '../components/HeaderBackdrop';
import BrandMark from '../components/BrandMark';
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
import { peekPendingJoin } from '../lib/pendingJoin';

import { useAuth } from '../context/AuthContext';
import { useOnboarding } from '../context/OnboardingContext';
import { useThemeMode } from '../context/ThemeModeContext';
import LoginScreen from '../screens/LoginScreen';
import HomeScreen from '../screens/HomeScreen';
import type { DeskGame } from '../lib/deskTypes';
import { DeskRedirectScreen } from './openToday';
import MenuHeaderButton from '../components/MenuHeaderButton';
import { createLegacyRedirectScreen } from '../components/LegacyRouteRedirect';
import { PlayerQuickViewProvider } from '../context/PlayerQuickViewContext';
import type { OfferPrefill } from '../lib/tradeOffer';
import type { MultiTransfer } from '../lib/multiTeamTrade';
import LoadingScreen from '../screens/LoadingScreen';
import EspnUnavailableScreen from '../components/EspnUnavailableScreen';
import { isEspnLeagueId } from '../lib/leaguePlatform';
import { trackScreen } from '../lib/analytics';
import { isLegacyRedirectRoute } from '../lib/homeRedirects';
import { createLazyLoader, preloadInSequence, type LazyLoader } from '../lib/lazyModule';
import { getLastLeague } from '../lib/lastLeague';
import { decideLaunchRoute, type LaunchRoute } from '../lib/launchRoute';
import { lapsedTrialExpiration } from '../lib/revenuecat';
import { getShownTrialLapseExpiration } from '../lib/trialLapsedSeen';
import { isShowcaseModeEnabled } from '../lib/showcaseMode';
import { TRANSITION_MS } from '../lib/motion';


// Screens are required on first render instead of at launch: every static
// `import` of a screen used to evaluate that screen and everything only it
// imports before the first frame (Metro's inlineRequires is off), although a
// session opens one or two of them. Home, Login and Loading stay eager (first
// frame); the top destinations are warmed at idle time below (see
// `preloadTopScreens`). See docs/performance-audit-client-2026-11.md.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- screens take different param lists
function lazyScreen(load: () => { default: React.ComponentType<any> }): React.ComponentType<any> & { loader: LazyLoader<React.ComponentType<any>> } {
  const loader = createLazyLoader(() => load().default);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function LazyScreen(props: any) {
    const Screen = loader.get();
    return <Screen {...props} />;
  }
  LazyScreen.loader = loader;
  return LazyScreen;
}

/* eslint-disable @typescript-eslint/no-require-imports */
const MovesScreen = lazyScreen(() => require('../screens/MovesScreen'));
const PlayScreen = lazyScreen(() => require('../screens/PlayScreen'));
const YourPlayersScreen = lazyScreen(() => require('../screens/YourPlayersScreen'));
const GameDetailScreen = lazyScreen(() => require('../screens/GameDetailScreen'));
const OnboardingScreen = lazyScreen(() => require('../screens/OnboardingScreen'));
const TeamRosterScreen = lazyScreen(() => require('../screens/TeamRosterScreen'));
const PaywallScreen = lazyScreen(() => require('../screens/PaywallScreen'));
const TrialLapsedScreen = lazyScreen(() => require('../screens/TrialLapsedScreen'));
const NewsScreen = lazyScreen(() => require('../screens/NewsScreen'));
const DesignScreen = lazyScreen(() => require('../screens/DesignScreen'));
const SampleLeagueScreen = lazyScreen(() => require('../screens/SampleLeagueScreen'));
const MoreScreen = lazyScreen(() => require('../screens/MoreScreen'));
const LegalPageScreen = lazyScreen(() => require('../screens/LegalPageScreen'));
const BasketballScreen = lazyScreen(() => require('../screens/BasketballScreen'));
const BasketballRecapScreen = lazyScreen(() => require('../screens/BasketballRecapScreen'));
const FirstLeagueGuideScreen = lazyScreen(() => require('../screens/FirstLeagueGuideScreen'));
const HowWeEvaluateScreen = lazyScreen(() => require('../screens/HowWeEvaluateScreen'));
const PlayersScreen = lazyScreen(() => require('../screens/PlayersScreen'));
const PlayerDetailScreen = lazyScreen(() => require('../screens/PlayerDetailScreen'));
const PlayerCompareScreen = lazyScreen(() => require('../screens/PlayerCompareScreen'));
const WaiversScreen = lazyScreen(() => require('../screens/WaiversScreen'));
const GmPlanScreen = lazyScreen(() => require('../screens/GmPlanScreen'));
const TradeHistoryScreen = lazyScreen(() => require('../screens/TradeHistoryScreen'));
const CommunityScreen = lazyScreen(() => require('../screens/CommunityScreen'));
const FeaturesScreen = lazyScreen(() => require('../screens/FeaturesScreen'));
const DashboardScreen = lazyScreen(() => require('../screens/DashboardScreen'));
const TradesScreen = lazyScreen(() => require('../screens/TradesScreen'));
const TradeOfferScreen = lazyScreen(() => require('../screens/TradeOfferScreen'));
const TeamsScreen = lazyScreen(() => require('../screens/TeamsScreen'));
const GamesScreen = lazyScreen(() => require('../screens/GamesScreen'));
const CommissionerScreen = lazyScreen(() => require('../screens/CommissionerScreen'));
const DraftCenterScreen = lazyScreen(() => require('../screens/DraftCenterScreen'));
const FantasySimScreen = lazyScreen(() => require('../screens/FantasySimScreen'));
const PickDetailScreen = lazyScreen(() => require('../screens/PickDetailScreen'));
const MyTeamScreen = lazyScreen(() => require('../screens/MyTeamScreen'));
const MatchupScreen = lazyScreen(() => require('../screens/MatchupScreen'));
const CollegeProspectsScreen = lazyScreen(() => require('../screens/CollegeProspectsScreen'));
const GmGameScreen = lazyScreen(() => require('../screens/GmGameScreen'));
const SimLobbyScreen = lazyScreen(() => require('../screens/SimLobbyScreen'));
const SimLobbyCreateScreen = lazyScreen(() => require('../screens/SimLobbyCreateScreen'));
const SimLobbyDetailScreen = lazyScreen(() => require('../screens/SimLobbyDetailScreen'));
const FriendLeagueCreateScreen = lazyScreen(() => require('../screens/FriendLeagueCreateScreen'));
const FriendLeagueInviteScreen = lazyScreen(() => require('../screens/FriendLeagueInviteScreen'));
const FriendLeagueHomeScreen = lazyScreen(() => require('../screens/FriendLeagueHomeScreen'));
const FriendInviteScreen = lazyScreen(() => require('../screens/FriendInviteScreen'));
const LessonScreen = lazyScreen(() => require('../screens/LessonScreen'));
const FounderAnalyticsScreen = lazyScreen(() => require('../screens/FounderAnalyticsScreen'));
const GuessThePlayerLeaderboardScreen = lazyScreen(() => require('../screens/GuessThePlayerLeaderboardScreen'));
/* eslint-enable @typescript-eslint/no-require-imports */

export type RootStackParamList = {
  /** `openAddLeague`: opens Home's Add League sheet on arrival (the header
   * league switcher's "Add a league" row). */
  /** `focus: 'standing'` scrolls to the cross-league standing section (the retired Portfolio page). */
  Home: { openAddLeague?: boolean; focus?: 'standing' } | undefined;
  /** The retired Desk: a deep link or old saved state that names it is sent to the league dashboard (navigation/openToday.tsx). */
  Desk: undefined;
  /** Moves across every league (Today's "See all") and Play (from the menu). */
  Moves: undefined;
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
    initialTab?: 'stats' | 'trends' | 'schedule' | 'career' | 'model' | 'news';
  };
  PlayerCompare: { player: RankedPlayer; leagueId: string; leagueName: string };
  GmTargets: { leagueId: string; leagueName: string };
  TeamStance: { leagueId: string; leagueName: string };
  GmPlan: { leagueId: string; leagueName: string; initialTab?: 'overview' | 'trades' | 'core' | 'watching' };
  TradeHistory: undefined;
  Community: undefined;
  /** "What FantasyDesk can do". League params only when a link carries one (else the last league). */
  Features: { leagueId?: string; leagueName?: string } | undefined;
  Waivers: { leagueId: string; leagueName: string; playerId?: string; tab?: 'recommended' | 'explore' | 'watchlist' };
  // Retired: redirects to News > My League (lib/homeRedirects.ts).
  Recap: { leagueId: string; leagueName: string; initialTab?: 'recap' | 'roundup'; week?: number };
  // `focus: 'alerts'` expands and scrolls to the Alerts section.
  Dashboard: { leagueId: string; leagueName: string; focus?: 'alerts'; fromLaunch?: boolean };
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
  MyTeam: { leagueId: string; leagueName: string };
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
  SimLobby: undefined;
  SimLobbyCreate: undefined;
  SimLobbyDetail: { code: string };
  // Friends leagues (the beginner path), only reachable when the server says the feature is on. `FriendInvite` is also in the signed-out stack.
  FriendLeagueCreate: undefined;
  FriendLeagueInvite: { code: string };
  FriendLeagueHome: { code: string };
  FriendInvite: { code: string };
  Lesson: { lessonKey: string; code?: string };
  // Founder-only (server enforces founder_ops; the screen also bounces non-founders).
  FounderAnalytics: undefined;
  // Sleeper-only (gated like the other league screens) — read-only draft room.
  LiveDraft: { leagueId: string; leagueName: string };
  GuessThePlayerLeaderboard: { leagueId: string; leagueName: string };
};

const AppStack = createNativeStackNavigator<RootStackParamList>();

/**
 * ESPN leagues (league id "espn:{id}:{season}", lib/leaguePlatform.ts) can
 * feed only some league screens. Every other league screen is registered
 * through this wrapper, which shows EspnUnavailableScreen for an ESPN
 * league instead of loading a Sleeper-only screen. One check here instead
 * of a copy per screen; Sleeper leagues render the screen unchanged.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- wraps screens with different param lists
function withEspnGate(Screen: React.ComponentType<any>): React.ComponentType<any> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function EspnGatedScreen(props: any) {
    const params = (props.route?.params ?? {}) as { leagueId?: string; leagueName?: string };
    if (isEspnLeagueId(params.leagueId)) {
      return <EspnUnavailableScreen leagueId={params.leagueId as string} leagueName={params.leagueName || 'This league'} />;
    }
    return <Screen {...props} />;
  }
  return EspnGatedScreen;
}

// Retired routes kept as redirects (deep links, push taps, stale nav state):
// League Overview -> Dashboard, Watchlist / Team Situation -> GM Plan tabs.
const LeagueDetailRedirect = createLegacyRedirectScreen('LeagueDetail');
const GmTargetsRedirect = createLegacyRedirectScreen('GmTargets');
const TeamStanceRedirect = createLegacyRedirectScreen('TeamStance');
const PlayoffOddsRedirect = createLegacyRedirectScreen('PlayoffOdds');
const EspnWaiversScreen = withEspnGate(WaiversScreen);
const EspnDashboardScreen = withEspnGate(DashboardScreen);
const EspnGamesScreen = withEspnGate(GamesScreen);
const EspnCommissionerScreen = withEspnGate(CommissionerScreen);
const EspnDraftCenterScreen = withEspnGate(DraftCenterScreen);
const EspnFantasySimScreen = withEspnGate(FantasySimScreen);
const EspnPickDetailScreen = withEspnGate(PickDetailScreen);
const EspnMatchupScreen = withEspnGate(MatchupScreen);
const EspnGmPlanScreen = withEspnGate(GmPlanScreen);
const AlertsRedirect = createLegacyRedirectScreen('Alerts');
const LiveDraftRedirect = createLegacyRedirectScreen('LiveDraft');
const PortfolioRedirect = createLegacyRedirectScreen('Portfolio');
const RecapRedirect = createLegacyRedirectScreen('Recap');
const EspnGuessLeaderboardScreen = withEspnGate(GuessThePlayerLeaderboardScreen);
const AuthStack = createNativeStackNavigator();

// The destinations most sessions open first, warmed one per turn once the
// first screen has settled so tapping them does not pay their module
// evaluation. Everything else loads on first open.
const TOP_SCREEN_LOADERS = [DashboardScreen, TradesScreen, PlayersScreen, GmPlanScreen, WaiversScreen].map(
  (screen) => screen.loader,
);
const PRELOAD_GAP_MS = 150;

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
  // Friends leagues: fantasygmlab://join/CODE (or the https link) opens the invite view, fantasygmlab://friends/new opens make-a-league.
  // The invite screen is in both stacks, so a signed-out friend sees the league first. A guest sign-in mid-join resumes it here.
  const [pendingFriend, setPendingFriend] = useState<{ kind: 'create' } | { kind: 'join'; code: string } | null>(null);
  useEffect(() => {
    const take = (url: string | null) => {
      const code = joinCodeFromUrl(url);
      if (code) setPendingFriend({ kind: 'join', code });
      else if (isFriendCreateUrl(url)) setPendingFriend({ kind: 'create' });
    };
    Linking.getInitialURL().then(take).catch(() => {});
    const sub = Linking.addEventListener('url', (event) => take(event.url));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!session) return;
    const resumed = peekPendingJoin();
    if (resumed) setPendingFriend({ kind: 'join', code: resumed.code });
  }, [session]);
  useEffect(() => {
    if (!pendingFriend || loading) return;
    if (pendingFriend.kind === 'create' && !session) return;
    const id = setInterval(() => {
      if (!navigationRef.isReady()) return;
      clearInterval(id);
      setPendingFriend(null);
      if (pendingFriend.kind === 'join') navigationRef.navigate('FriendInvite', { code: pendingFriend.code });
      else navigationRef.navigate('FriendLeagueCreate');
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
  const updateCurrentRoute = () => {
    const current = navigationRef.getCurrentRoute();
    const name = current?.name;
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
      // Transparent so the root AppBackground shows through every screen.
      background: 'transparent',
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
          last = await getLastLeague();
          if (last) {
            // Purchase state is normally local, but if it is slow to answer we cannot rule a lapse out: go via Home,
            // which runs the trial-lapse redirect itself, rather than risk skipping it.
            const lapse = await Promise.race([
              lapsedTrialExpiration(),
              new Promise<'timeout'>((resolve) => setTimeout(() => resolve('timeout'), 1500)),
            ]);
            trialLapseUnseen = lapse === 'timeout' || (Boolean(lapse) && (await getShownTrialLapseExpiration()) !== lapse);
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

  return (
    <PlayerQuickViewProvider>
    <View style={{ flex: 1, backgroundColor: colors.background }}>
    {/* The single shared animated page background, behind every screen. */}
    <AppBackground />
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
        <AppStack.Navigator
          // Remounts the stack (with a fresh initialRouteName) the moment
          // onboardingComplete flips from false to true, so completing/
          // skipping the tutorial lands on Home without any manual
          // navigation.reset call from OnboardingScreen itself.
          key={showOnboardingFirst ? 'onboarding-first' : 'app'}
          initialRouteName={showOnboardingFirst ? 'Onboarding' : launchRoute?.name === 'Dashboard' ? 'Dashboard' : 'Home'}
          screenOptions={{
            // Default iOS behavior shows the previous screen's title next to
            // the back chevron — on a league-scoped stack that repeats the
            // league name as a redundant "pill" on every screen. "minimal"
            // keeps just the chevron.
            headerBackButtonDisplayMode: 'minimal',
            // Transparent (not a flat colors.background fill) so each
            // screen's own GridBackground gradient wash extends up behind
            // the header instead of stopping at a hard seam where the
            // header used to sit — coridian_'s "the background gradient
            // should start in the header and bleed into the main
            // background." Every screen must add its own top padding sized
            // to the (now-floating) header's height, via useHeaderHeight(),
            // since a transparent header no longer reserves layout space.
            headerTransparent: true,
            headerStyle: { backgroundColor: 'transparent' },
            // Blurred/opaque backdrop so scrolling content never shows
            // through the title and header chips (see HeaderBackdrop).
            headerBackground: () => <HeaderBackdrop />,
            headerTintColor: colors.textPrimary,
            headerShadowVisible: false,
            headerTitleAlign: 'center',
            // Transparent: the shared animated AppBackground sits behind the
            // whole navigator. 'fade' because a sliding transparent screen
            // would show the previous screen through itself mid-transition.
            contentStyle: { backgroundColor: 'transparent' },
            animation: 'fade',
            // Token scale (TRANSITION_MS.page, 240ms) instead of the platform default.
            animationDuration: TRANSITION_MS.page,
          }}
        >
          <AppStack.Screen
            name="Onboarding"
            component={OnboardingScreen}
            options={{ headerShown: false, gestureEnabled: false }}
          />
          <AppStack.Screen name="Desk" component={DeskRedirectScreen} />
          <AppStack.Screen name="Moves" component={MovesScreen} options={{ title: 'Moves', headerRight: () => <MenuHeaderButton /> }} />
          <AppStack.Screen name="YourPlayers" component={YourPlayersScreen} options={{ title: 'Your players', headerRight: () => <MenuHeaderButton /> }} />
          <AppStack.Screen name="GameDetail" component={GameDetailScreen} options={{ title: '', headerRight: () => <MenuHeaderButton /> }} />
          <AppStack.Screen name="Play" component={PlayScreen} options={{ title: 'Play', headerRight: () => <MenuHeaderButton /> }} />
          <AppStack.Screen
            name="Home"
            component={HomeScreen}
            options={({ navigation }) => ({
              title: 'Leagues',
              headerTitle: () => (
                <BrandMark width={48} />
              ),
              headerRight: () => <MenuHeaderButton />,
            })}
          />
          <AppStack.Screen name="LeagueDetail" component={LeagueDetailRedirect} />
          <AppStack.Screen name="TeamRoster" component={TeamRosterScreen} />
          <AppStack.Screen name="News" component={NewsScreen} options={{ title: 'News' }} />
          <AppStack.Screen name="More" component={MoreScreen} options={{ title: 'Account' }} />
          {__DEV__ ? <AppStack.Screen name="Design" component={DesignScreen} options={{ title: 'Design' }} /> : null}
          <AppStack.Screen name="SampleLeague" component={SampleLeagueScreen} options={{ title: 'Sample league' }} />
          <AppStack.Screen name="LegalPage" component={LegalPageScreen} />
          <AppStack.Screen name="Basketball" component={BasketballScreen} options={{ title: 'My week' }} />
          <AppStack.Screen name="BasketballRecap" component={BasketballRecapScreen} options={{ title: 'Week recap' }} />
          <AppStack.Screen name="FirstLeagueGuide" component={FirstLeagueGuideScreen} options={{ title: 'Start your first league' }} />
          <AppStack.Screen
            name="HowWeEvaluate"
            component={HowWeEvaluateScreen}
            options={{ title: 'How We Evaluate' }}
          />
          <AppStack.Screen name="Players" component={PlayersScreen} />
          <AppStack.Screen name="PlayerDetail" component={PlayerDetailScreen} />
          <AppStack.Screen name="PlayerCompare" component={PlayerCompareScreen} />
          <AppStack.Screen name="Waivers" component={EspnWaiversScreen} />
          <AppStack.Screen name="Recap" component={RecapRedirect} />
          <AppStack.Screen
            name="Dashboard"
            component={EspnDashboardScreen}
            initialParams={launchRoute?.name === 'Dashboard' ? launchRoute.params : undefined}
          />
          <AppStack.Screen name="Trades" component={TradesScreen} />
          <AppStack.Screen name="TradeOffer" component={TradeOfferScreen} />
          <AppStack.Screen name="Teams" component={TeamsScreen} />
          <AppStack.Screen name="PlayoffOdds" component={PlayoffOddsRedirect} />
          <AppStack.Screen name="Games" component={EspnGamesScreen} />
          <AppStack.Screen name="Commissioner" component={EspnCommissionerScreen} />
          <AppStack.Screen name="DraftCenter" component={EspnDraftCenterScreen} />
          <AppStack.Screen name="FantasySim" component={EspnFantasySimScreen} />
          <AppStack.Screen name="PickDetail" component={EspnPickDetailScreen} />
          <AppStack.Screen name="MyTeam" component={MyTeamScreen} />
          <AppStack.Screen name="Matchup" component={EspnMatchupScreen} />
          <AppStack.Screen name="Alerts" component={AlertsRedirect} />
          <AppStack.Screen name="GmTargets" component={GmTargetsRedirect} />
          <AppStack.Screen name="CollegeProspects" component={CollegeProspectsScreen} />
          <AppStack.Screen name="TeamStance" component={TeamStanceRedirect} />
          <AppStack.Screen name="GmPlan" component={EspnGmPlanScreen} />
          <AppStack.Screen name="TradeHistory" component={TradeHistoryScreen} options={{ title: 'Trade History' }} />
          <AppStack.Screen name="Community" component={CommunityScreen} options={{ title: 'Community' }} />
          <AppStack.Screen name="Features" component={FeaturesScreen} options={{ title: 'What FantasyDesk can do' }} />
          <AppStack.Screen name="Portfolio" component={PortfolioRedirect} />
          <AppStack.Screen name="GmGame" component={GmGameScreen} options={{ title: 'Fantasy Sim' }} />
          <AppStack.Screen name="SimLobby" component={SimLobbyScreen} options={{ title: 'Public leagues' }} />
          <AppStack.Screen name="SimLobbyCreate" component={SimLobbyCreateScreen} options={{ title: 'New sim league' }} />
          <AppStack.Screen name="SimLobbyDetail" component={SimLobbyDetailScreen} options={{ title: 'Friend league' }} />
          <AppStack.Screen name="FriendLeagueCreate" component={FriendLeagueCreateScreen} options={{ title: 'Make your league' }} />
          <AppStack.Screen name="FriendLeagueInvite" component={FriendLeagueInviteScreen} options={{ title: 'League made' }} />
          <AppStack.Screen name="FriendLeagueHome" component={FriendLeagueHomeScreen} options={{ title: 'My league' }} />
          <AppStack.Screen name="FriendInvite" component={FriendInviteScreen} options={{ title: 'League invite' }} />
          <AppStack.Screen name="Lesson" component={LessonScreen} options={{ title: 'Lesson' }} />
          <AppStack.Screen name="FounderAnalytics" component={FounderAnalyticsScreen} options={{ title: 'Founder Analytics' }} />
          <AppStack.Screen name="LiveDraft" component={LiveDraftRedirect} />
          <AppStack.Screen name="GuessThePlayerLeaderboard" component={EspnGuessLeaderboardScreen} />
          <AppStack.Screen
            name="Paywall"
            component={PaywallScreen}
            options={{ presentation: 'modal', title: 'Pro', animation: 'default', contentStyle: { backgroundColor: colors.background } }}
          />
          <AppStack.Screen
            name="TrialLapsed"
            component={TrialLapsedScreen}
            options={{ presentation: 'modal', headerShown: false, animation: 'default', contentStyle: { backgroundColor: colors.background } }}
          />
        </AppStack.Navigator>
        {hideFloatingChrome ? null : <GmOrb />}
        {/* The smart footer pill (the orb lives inside it on phones); it hides itself on the Sim, modals and tablets. */}
        <AppFooter routeName={currentRouteName} routeParams={currentRouteParams} hideChrome={hideFloatingChrome} />
        {hideFloatingChrome ? null : <TradeOutcomePrompt />}
        {hideFloatingChrome ? null : <PushKeepPrompt />}
        {/* Store says Pro, server says Free: ask the server to re-read this account's purchases (renders nothing). */}
        <PurchaseSyncWatcher />
        {hideFloatingChrome || onboardingComplete !== true ? null : <GuessThePlayerPrompt />}
        {hideFloatingChrome || onboardingComplete !== true ? null : <GuessThePlayerNameMatchPrompt />}
        </View>
      ) : (
        <AuthStack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: 'transparent' } }}>
          <AuthStack.Screen name="Login" component={LoginScreen} />
          {/* The sample league needs no account: reachable from the sign-in screen (first-time-user audit F2). */}
          <AuthStack.Screen
            name="SampleLeague"
            component={SampleLeagueScreen}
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
            component={FriendInviteScreen}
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
        </AuthStack.Navigator>
      )}
    </NavigationContainer>
    </View>
    </PlayerQuickViewProvider>
  );
}
