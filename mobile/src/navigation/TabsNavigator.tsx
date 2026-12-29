import React, { useEffect, useMemo } from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useReducedMotion } from 'react-native-reanimated';

import { useThemeMode } from '../context/ThemeModeContext';
import type { RootStackParamList } from './RootNavigator';
import { pageOptions, stackScreenOptions } from './screenOptions';
import { SCREEN_COMPONENTS } from './screens';
import { setTabsNavigation, tabsLeagueId } from './tabsHandle';
import { tabStackRouter } from './tabsRouter';
import { TAB_ROOTS, tabStackRoutes, type RootRouteName } from './routeTable';

/**
 * The five bottom tabs, kept alive.
 *
 * Each tab is its own native stack (own history, scroll position and sub-tab). A tab mounts the first time it is opened
 * (`lazy`) and, once another tab is open, is detached from the native view tree, so it costs no drawing.
 * It is NOT frozen (`freezeOnBlur` stays off): in the 200-random-operation stress run, react-freeze (react-native-screens 4.16 on React 19.1)
 * left the JS thread in an endless commit loop within 10-35 operations of rapid tab taps; with it off, 200 operations and league
 * switches ran clean. Revisit when screens/freeze are upgraded. Switching tabs is instant (no animation): the screens are already there.
 *
 * The visible bar is the app-wide footer (components/AppFooter), mounted once at the root so it also shows on pages
 * above the tabs; this navigator draws no bar of its own. Android's back button pops the open tab's stack, then goes
 * back through the tabs you visited, then leaves the tabs.
 */
const Tabs = createBottomTabNavigator();

function createTabStack(rootRoute: string) {
  const Stack = createNativeStackNavigator<RootStackParamList>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the router type is generic over the navigator
  const tabStackRouterFn = (original: any) => tabStackRouter(original, tabsLeagueId);
  const names = tabStackRoutes(rootRoute) as RootRouteName[];
  function TabStack() {
    const { colors } = useThemeMode();
    const reduced = useReducedMotion();
    const screenOptions = useMemo(() => stackScreenOptions(colors, reduced), [colors, reduced]);
    const perPage = useMemo(() => Object.fromEntries(names.map((n) => [n, pageOptions(n, colors)])), [colors]);
    return (
      <Stack.Navigator initialRouteName={rootRoute as keyof RootStackParamList} screenOptions={screenOptions} UNSTABLE_router={tabStackRouterFn}>
        {names.map((name) => (
          <Stack.Screen key={name} name={name as keyof RootStackParamList} component={SCREEN_COMPONENTS[name]} options={perPage[name]} />
        ))}
      </Stack.Navigator>
    );
  }
  TabStack.displayName = `TabStack(${rootRoute})`;
  return TabStack;
}

const TAB_STACKS = TAB_ROOTS.map((t) => ({ name: t.tab, component: createTabStack(t.route) }));

const renderNoBar = () => null;

export default function TabsNavigator() {
  const { colors } = useThemeMode();
  const screenOptions = useMemo(
    () => ({ headerShown: false, lazy: true, freezeOnBlur: false, // NOT frozen: react-freeze hung the JS thread under rapid tab taps (see below) animation: 'none' as const, sceneStyle: { backgroundColor: colors.background } }),
    [colors.background],
  );
  useEffect(() => () => setTabsNavigation(null), []);
  return (
    <Tabs.Navigator
      initialRouteName={TAB_ROOTS[0].tab}
      backBehavior="history"
      tabBar={renderNoBar}
      screenOptions={screenOptions}
      layout={({ navigation, children }) => {
        setTabsNavigation(navigation);
        return <>{children}</>;
      }}
    >
      {TAB_STACKS.map((t) => (
        <Tabs.Screen key={t.name} name={t.name} component={t.component} />
      ))}
    </Tabs.Navigator>
  );
}
