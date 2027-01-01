import React from 'react';
import { View, StyleSheet } from 'react-native';

import AppBackground from '../components/AppBackground';
import EspnUnavailableScreen from '../components/EspnUnavailableScreen';
import { createLegacyRedirectScreen } from '../components/LegacyRouteRedirect';
import { PAGE_MAX_WIDTH, pageUsesColumn } from '../lib/pageColumn';
import { espnRouteSupported, isEspnLeagueId } from '../lib/leaguePlatform';
import { createLazyLoader, type LazyLoader } from '../lib/lazyModule';
import HomeScreen from '../screens/HomeScreen';
import { DeskRedirectScreen } from './openToday';
import type { RootRouteName } from './routeTable';

// Screens are required on first render instead of at launch: every static
// `import` of a screen used to evaluate that screen and everything only it
// imports before the first frame (Metro's inlineRequires is off), although a
// session opens one or two of them. Home, Login and Loading stay eager (first
// frame); the top destinations are warmed at idle time below (see
// `preloadTopScreens`). See docs/performance-audit-client-2026-11.md.

function lazyScreen(load: () => { default: React.ComponentType<any> }): React.ComponentType<any> & { loader: LazyLoader<React.ComponentType<any>> } {
  const loader = createLazyLoader(() => load().default);

  function LazyScreen(props: any) {
    const Screen = loader.get();
    return <Screen {...props} />;
  }
  LazyScreen.loader = loader;
  return LazyScreen;
}

/* eslint-disable @typescript-eslint/no-require-imports */
const MovesScreen = lazyScreen(() => require('../screens/MovesScreen'));
const NflGamesScreen = lazyScreen(() => require('../screens/NflGamesScreen'));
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
const SimLeaguesScreen = lazyScreen(() => require('../screens/SimLeaguesScreen'));
const SimLeagueDetailScreen = lazyScreen(() => require('../screens/SimLeagueDetailScreen'));
const SimLeaderboardScreen = lazyScreen(() => require('../screens/SimLeaderboardScreen'));
const SimDailyBoardScreen = lazyScreen(() => require('../screens/SimDailyBoardScreen'));
const SimGauntletScreen = lazyScreen(() => require('../screens/SimGauntletScreen'));
const SimGauntletNightScreen = lazyScreen(() => require('../screens/SimGauntletNightScreen'));
const SimProfileScreen = lazyScreen(() => require('../screens/SimProfileScreen'));
const SimLeagueLineupScreen = lazyScreen(() => require('../screens/SimLeagueLineupScreen'));
const SimLeagueCommissionerScreen = lazyScreen(() => require('../screens/SimLeagueCommissionerScreen'));
const SimLeagueTradesScreen = lazyScreen(() => require('../screens/SimLeagueTradesScreen'));
const SimLeagueChatScreen = lazyScreen(() => require('../screens/SimLeagueChatScreen'));
const SimLeagueDraftScreen = lazyScreen(() => require('../screens/SimLeagueDraftScreen'));
const SimLeaguePlayersScreen = lazyScreen(() => require('../screens/SimLeaguePlayersScreen'));
const SimLeagueFeedScreen = lazyScreen(() => require('../screens/SimLeagueFeedScreen'));
const SimLeagueSeasonScreen = lazyScreen(() => require('../screens/SimLeagueSeasonScreen'));
const SimLobbyScreen = lazyScreen(() => require('../screens/SimLobbyScreen'));
const SimLobbyCreateScreen = lazyScreen(() => require('../screens/SimLobbyCreateScreen'));
const SimLobbyDetailScreen = lazyScreen(() => require('../screens/SimLobbyDetailScreen'));
const SimLobbyCommissionerScreen = lazyScreen(() => require('../screens/SimLobbyCommissionerScreen'));
const FriendLeagueHomeScreen = lazyScreen(() => require('../screens/FriendLeagueHomeScreen'));
const FriendInviteScreen = lazyScreen(() => require('../screens/FriendInviteScreen'));
const FriendsScreen = lazyScreen(() => require('../screens/FriendsScreen'));
const FriendAddScreen = lazyScreen(() => require('../screens/FriendAddScreen'));
const LessonScreen = lazyScreen(() => require('../screens/LessonScreen'));
const FounderAnalyticsScreen = lazyScreen(() => require('../screens/FounderAnalyticsScreen'));
const GuessThePlayerLeaderboardScreen = lazyScreen(() => require('../screens/GuessThePlayerLeaderboardScreen'));
/* eslint-enable @typescript-eslint/no-require-imports */

/**
 * Imported leagues (league id "espn:{id}:{season}", lib/leaguePlatform.ts) can
 * feed only some league screens, the ones in ESPN_SUPPORTED_ROUTES (derived from the one supported-route list).
 * Every other league screen is registered through this wrapper, which shows EspnUnavailableScreen for an ESPN
 * league instead of loading a Sleeper-only screen. One check here instead
 * of a copy per screen; Sleeper leagues render the screen unchanged.
 */

function withEspnGate(routeName: string, Screen: React.ComponentType<any>): React.ComponentType<any> {
  // The gate follows the one supported list (lib/leaguePlatform.ts): a screen whose league route an imported league serves is not wrapped.
  if (espnRouteSupported(routeName)) return Screen;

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
const EspnWaiversScreen = withEspnGate('Waivers', WaiversScreen);
const EspnDashboardScreen = withEspnGate('Dashboard', DashboardScreen);
const EspnGamesScreen = withEspnGate('Games', GamesScreen);
const EspnCommissionerScreen = withEspnGate('Commissioner', CommissionerScreen);
const EspnDraftCenterScreen = withEspnGate('DraftCenter', DraftCenterScreen);
const EspnFantasySimScreen = withEspnGate('FantasySim', FantasySimScreen);
const EspnPickDetailScreen = withEspnGate('PickDetail', PickDetailScreen);
const EspnMatchupScreen = withEspnGate('Matchup', MatchupScreen);
const EspnGmPlanScreen = withEspnGate('GmPlan', GmPlanScreen);
const AlertsRedirect = createLegacyRedirectScreen('Alerts');
const LiveDraftRedirect = createLegacyRedirectScreen('LiveDraft');
const PortfolioRedirect = createLegacyRedirectScreen('Portfolio');
const RecapRedirect = createLegacyRedirectScreen('Recap');
const PlayRedirect = createLegacyRedirectScreen('Play');
const EspnGuessLeaderboardScreen = withEspnGate('GuessThePlayerLeaderboard', GuessThePlayerLeaderboardScreen);

/**
 * Every screen paints its own background. The shared stadium picture used to sit once behind the whole navigator while
 * every screen was transparent, which forced a fade between pages (a sliding transparent page shows the one under it
 * through itself) and gave the iOS swipe-back nothing solid to drag. Now each screen is opaque (the navigator's
 * contentStyle is the solid colour) and draws the same picture itself, so a push slides a complete page in and the
 * look is unchanged. AppBackground is a still image shared through the image cache, so this costs one view per screen.
 */

function withScreenBackground(Screen: React.ComponentType<any>, routeName?: string): React.ComponentType<any> {
  const column = routeName === undefined || pageUsesColumn(routeName);

  function ScreenWithBackground(props: any) {
    return (
      <View style={styles.fill}>
        <MemoBackground />
        {/* One content column for wide screens (lib/pageColumn.ts): the picture stays full width, the page is centred. */}
        {column ? (
          <View style={styles.column}>
            <Screen {...props} />
          </View>
        ) : (
          <Screen {...props} />
        )}
      </View>
    );
  }
  ScreenWithBackground.displayName = `WithBackground(${Screen.displayName || Screen.name || 'Screen'})`;
  return React.memo(ScreenWithBackground);
}
const MemoBackground = React.memo(AppBackground);
const styles = StyleSheet.create({ fill: { flex: 1 }, column: { flex: 1, width: '100%', maxWidth: PAGE_MAX_WIDTH, alignSelf: 'center' } });

/** The component behind every route name. A route with no entry here fails the type check (and routeTable.test.ts). */

export const SCREEN_COMPONENTS: Record<RootRouteName, React.ComponentType<any>> = {
  Onboarding: withScreenBackground(OnboardingScreen, 'Onboarding'),
  Home: withScreenBackground(HomeScreen, 'Home'),
  Desk: withScreenBackground(DeskRedirectScreen, 'Desk'),
  Moves: withScreenBackground(MovesScreen, 'Moves'),
  NflGames: withScreenBackground(NflGamesScreen, 'NflGames'),
  Play: withScreenBackground(PlayRedirect, 'Play'),
  YourPlayers: withScreenBackground(YourPlayersScreen, 'YourPlayers'),
  GameDetail: withScreenBackground(GameDetailScreen, 'GameDetail'),
  LeagueDetail: withScreenBackground(LeagueDetailRedirect, 'LeagueDetail'),
  TeamRoster: withScreenBackground(TeamRosterScreen, 'TeamRoster'),
  // The paywall and the lapsed-trial page are modals with their own solid colour.
  Paywall: PaywallScreen,
  TrialLapsed: TrialLapsedScreen,
  News: withScreenBackground(NewsScreen, 'News'),
  More: withScreenBackground(MoreScreen, 'More'),
  Design: withScreenBackground(DesignScreen, 'Design'),
  SampleLeague: withScreenBackground(SampleLeagueScreen, 'SampleLeague'),
  LegalPage: withScreenBackground(LegalPageScreen, 'LegalPage'),
  HowWeEvaluate: withScreenBackground(HowWeEvaluateScreen, 'HowWeEvaluate'),
  FirstLeagueGuide: withScreenBackground(FirstLeagueGuideScreen, 'FirstLeagueGuide'),
  Basketball: withScreenBackground(BasketballScreen, 'Basketball'),
  BasketballRecap: withScreenBackground(BasketballRecapScreen, 'BasketballRecap'),
  Players: withScreenBackground(PlayersScreen, 'Players'),
  PlayerDetail: withScreenBackground(PlayerDetailScreen, 'PlayerDetail'),
  PlayerCompare: withScreenBackground(PlayerCompareScreen, 'PlayerCompare'),
  GmTargets: withScreenBackground(GmTargetsRedirect, 'GmTargets'),
  TeamStance: withScreenBackground(TeamStanceRedirect, 'TeamStance'),
  GmPlan: withScreenBackground(EspnGmPlanScreen, 'GmPlan'),
  TradeHistory: withScreenBackground(TradeHistoryScreen, 'TradeHistory'),
  Community: withScreenBackground(CommunityScreen, 'Community'),
  Features: withScreenBackground(FeaturesScreen, 'Features'),
  Waivers: withScreenBackground(EspnWaiversScreen, 'Waivers'),
  Recap: withScreenBackground(RecapRedirect, 'Recap'),
  Dashboard: withScreenBackground(EspnDashboardScreen, 'Dashboard'),
  Trades: withScreenBackground(TradesScreen, 'Trades'),
  TradeOffer: withScreenBackground(TradeOfferScreen, 'TradeOffer'),
  Teams: withScreenBackground(TeamsScreen, 'Teams'),
  PlayoffOdds: withScreenBackground(PlayoffOddsRedirect, 'PlayoffOdds'),
  Games: withScreenBackground(EspnGamesScreen, 'Games'),
  Commissioner: withScreenBackground(EspnCommissionerScreen, 'Commissioner'),
  DraftCenter: withScreenBackground(EspnDraftCenterScreen, 'DraftCenter'),
  FantasySim: withScreenBackground(EspnFantasySimScreen, 'FantasySim'),
  PickDetail: withScreenBackground(EspnPickDetailScreen, 'PickDetail'),
  MyTeam: withScreenBackground(MyTeamScreen, 'MyTeam'),
  Matchup: withScreenBackground(EspnMatchupScreen, 'Matchup'),
  Alerts: withScreenBackground(AlertsRedirect, 'Alerts'),
  CollegeProspects: withScreenBackground(CollegeProspectsScreen, 'CollegeProspects'),
  Portfolio: withScreenBackground(PortfolioRedirect, 'Portfolio'),
  GmGame: withScreenBackground(GmGameScreen, 'GmGame'),
  SimLeagues: withScreenBackground(SimLeaguesScreen, 'SimLeagues'),
  SimLeagueDetail: withScreenBackground(SimLeagueDetailScreen, 'SimLeagueDetail'),
  SimLeaderboard: withScreenBackground(SimLeaderboardScreen, 'SimLeaderboard'),
  SimDailyBoard: withScreenBackground(SimDailyBoardScreen, 'SimDailyBoard'),
  SimGauntlet: withScreenBackground(SimGauntletScreen, 'SimGauntlet'),
  SimGauntletNight: withScreenBackground(SimGauntletNightScreen, 'SimGauntletNight'),
  SimProfile: withScreenBackground(SimProfileScreen, 'SimProfile'),
  SimLeagueLineup: withScreenBackground(SimLeagueLineupScreen, 'SimLeagueLineup'),
  SimLeagueCommissioner: withScreenBackground(SimLeagueCommissionerScreen, 'SimLeagueCommissioner'),
  SimLeagueTrades: withScreenBackground(SimLeagueTradesScreen, 'SimLeagueTrades'),
  SimLeagueChat: withScreenBackground(SimLeagueChatScreen, 'SimLeagueChat'),
  SimLeagueDraft: withScreenBackground(SimLeagueDraftScreen, 'SimLeagueDraft'),
  SimLeaguePlayers: withScreenBackground(SimLeaguePlayersScreen, 'SimLeaguePlayers'),
  SimLeagueFeed: withScreenBackground(SimLeagueFeedScreen, 'SimLeagueFeed'),
  SimLeagueSeason: withScreenBackground(SimLeagueSeasonScreen, 'SimLeagueSeason'),
  SimLobby: withScreenBackground(SimLobbyScreen, 'SimLobby'),
  SimLobbyCreate: withScreenBackground(SimLobbyCreateScreen, 'SimLobbyCreate'),
  SimLobbyDetail: withScreenBackground(SimLobbyDetailScreen, 'SimLobbyDetail'),
  SimLobbyCommissioner: withScreenBackground(SimLobbyCommissionerScreen, 'SimLobbyCommissioner'),
  FriendLeagueHome: withScreenBackground(FriendLeagueHomeScreen, 'FriendLeagueHome'),
  FriendInvite: withScreenBackground(FriendInviteScreen, 'FriendInvite'),
  Friends: withScreenBackground(FriendsScreen, 'Friends'),
  FriendAdd: withScreenBackground(FriendAddScreen, 'FriendAdd'),
  Lesson: withScreenBackground(LessonScreen, 'Lesson'),
  FounderAnalytics: withScreenBackground(FounderAnalyticsScreen, 'FounderAnalytics'),
  LiveDraft: withScreenBackground(LiveDraftRedirect, 'LiveDraft'),
  GuessThePlayerLeaderboard: withScreenBackground(EspnGuessLeaderboardScreen, 'GuessThePlayerLeaderboard'),
};

/** The destinations most sessions open first, warmed one per turn once the first screen has settled (see RootNavigator). */
export const TOP_SCREEN_LOADERS = [DashboardScreen, TradesScreen, PlayersScreen, GmPlanScreen, WaiversScreen].map(
  (screen) => screen.loader,
);
