import React from 'react';
import type { NativeStackNavigationOptions } from '@react-navigation/native-stack';

import { renderAppHeader } from '../components/AppHeader';
import BrandMark from '../components/BrandMark';
import HeaderBackdrop from '../components/HeaderBackdrop';
import MenuHeaderButton from '../components/MenuHeaderButton';
import type { ThemeColors } from '../theme';
import type { RootRouteName } from './routeTable';

const renderMenuButton = () => <MenuHeaderButton />;
const renderBrandMark = () => <BrandMark width={48} />;
const renderHeaderBackdrop = () => <HeaderBackdrop />;

/**
 * Options every native stack in the app shares (the root stack and the tab stacks).
 *
 * The header is transparent so each screen's own wash extends up behind it (every screen adds top padding from
 * useHeaderHeight), and AppHeader draws its own HeaderBackdrop so scrolling content never shows through the title and chips.
 * Never set `headerBackground` here: the stack gives it an elevation, so on Android it would cover the custom header and take its taps.
 * The screen itself is OPAQUE (contentStyle = the solid app colour; each screen draws the stadium picture itself, see
 * screens.tsx), so a push is the platform's own slide with the interactive swipe-back on iOS, and a page never shows
 * the one under it through itself. `reduceMotion` swaps the slide for a plain fade.
 */
export function stackScreenOptions(colors: ThemeColors, reduceMotion: boolean): NativeStackNavigationOptions {
  return {
    // "minimal" keeps just the chevron (the default repeats the previous page's title as a redundant pill).
    headerBackButtonDisplayMode: 'minimal',
    // One header for every page, the website's (components/AppHeader.tsx); modals keep the platform's own.
    header: renderAppHeader,
    headerTransparent: true,
    headerStyle: { backgroundColor: 'transparent' },
    headerTintColor: colors.textPrimary,
    headerShadowVisible: false,
    headerTitleAlign: 'center',
    contentStyle: { backgroundColor: colors.background },
    animation: reduceMotion ? 'fade' : 'default',
  };
}

/** Per-page options (title, menu button, modal presentation). Pages not listed use the shared defaults. */
export function pageOptions(name: RootRouteName, colors: ThemeColors): NativeStackNavigationOptions | undefined {
  switch (name) {
    case 'Onboarding':
      return { headerShown: false, gestureEnabled: false };
    case 'Moves':
      return { title: '', headerRight: renderMenuButton };
    case 'NflGames':
      return { title: '', headerRight: renderMenuButton };
    case 'YourPlayers':
      return { title: '', headerRight: renderMenuButton };
    case 'GameDetail':
      return { title: 'Game', headerRight: renderMenuButton };
    case 'Play':
      return { title: '', headerRight: renderMenuButton };
    case 'Home':
      return { title: 'Leagues', headerTitle: renderBrandMark, headerRight: renderMenuButton };
    case 'News':
      return { title: '', headerRight: renderMenuButton };
    case 'More':
      return { title: 'Account' };
    case 'Design':
      return { title: 'Design' };
    case 'SampleLeague':
      return { title: 'Sample league' };
    case 'Basketball':
      return { title: '', headerRight: renderMenuButton };
    case 'BasketballRecap':
      return { title: '', headerRight: renderMenuButton };
    case 'FirstLeagueGuide':
      return { title: 'Start your first league' };
    case 'HowWeEvaluate':
      return { title: 'How We Evaluate' };
    case 'Community':
      return { title: 'Social' };
    case 'Features':
      return { title: 'What FantasyDesk can do' };
    case 'GmGame':
      return { title: 'Fantasy Sim' };
    case 'SimLeagues':
      return { title: 'Leagues' };
    case 'SimLeagueDetail':
      return { title: 'League' };
    case 'SimDailyBoard':
      return { title: 'Daily leaderboard' };
    case 'SimGauntlet':
      return { title: 'The Gauntlet' };
    case 'SimGauntletNight':
      return { title: 'Knockout night' };
    case 'SimLeaderboard':
      return { title: 'Leaderboard' };
    case 'SimProfile':
      return { title: 'Profile' };
    case 'SimLeagueLineup':
      return { title: 'Lineup' };
    case 'SimLeagueCommissioner':
      return { title: 'Commissioner tools' };
    case 'SimLeagueTrades':
      return { title: 'Trades' };
    case 'SimLeagueChat':
      return { title: 'League chat' };
    case 'SimLeagueDraft':
      return { title: 'Draft room' };
    case 'SimLeaguePlayers':
      return { title: 'Players' };
    case 'SimLeagueFeed':
      return { title: 'League' };
    case 'SimLeagueSeason':
      return { title: 'Season in review' };
    case 'SimLobby':
      return { title: 'Leagues' };
    case 'SimLobbyCreate':
      return { title: 'New sim league' };
    case 'SimLobbyCommissioner':
      return { title: 'Commissioner tools' };
    case 'SimLobbyDetail':
      return { title: 'Friend league' };
    case 'FriendLeagueHome':
      return { title: 'My league' };
    case 'FriendInvite':
      return { title: 'League invite' };
    case 'Friends':
      return { title: 'Social' };
    case 'FriendAdd':
      return { title: 'Add a friend' };
    case 'Lesson':
      return { title: 'Lesson' };
    case 'FounderAnalytics':
      return { title: 'Founder Analytics' };
    case 'Paywall':
      return { header: undefined, headerBackground: renderHeaderBackdrop, presentation: 'modal', title: 'Pro', animation: 'default', contentStyle: { backgroundColor: colors.background } };
    case 'TrialLapsed':
      return { presentation: 'modal', headerShown: false, animation: 'default', contentStyle: { backgroundColor: colors.background } };
    default:
      return undefined;
  }
}
