import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedProps, useAnimatedReaction, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { StackActions } from '@react-navigation/routers';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from './AppText';
import BottomPill from './BottomPill';
import PressableScale from './PressableScale';
import TabIcon from './TabIcon';
import { useThemeMode } from '../context/ThemeModeContext';
import { navigationRef } from '../navigation/navigationRef';
import { goToFooterTab } from '../navigation/footerNavigation';
import { tabsLeague } from '../navigation/tabsHandle';
import { appFooterChrome } from '../lib/appFooterChrome';
import { footerActiveTab, footerEnabled, footerLeagueOf, footerTabs, footerTabTarget, type FooterLeague } from '../lib/appFooter';
import { bottomTabAriaLabel } from '../lib/bottomNav';
import { BAR_METRICS, BAR_PILL_HEIGHT, barPillBottomOffset } from '../lib/bottomBarMetrics';
import { setPillBarPresent } from '../lib/bottomPillStore';
import { footerScrollStore, setFooterMirror } from '../lib/footerScrollStore';
import { footerHiddenSV, resetFooterScrollUI, setFooterHiddenFromJS } from '../lib/footerScrollUI';
import { haptic } from '../lib/haptic';
import { requestOrbMenu } from '../lib/orbEvents';
import { EASE, MOTION_MS } from '../lib/motion';
import { useSimGameOwnsOrb } from '../lib/simGameChrome';
import { usePresence } from '../lib/usePresence';
import { getLastLeague } from '../lib/lastLeague';
import { useShowProTags } from '../lib/useShowProTags';
import { FS, radii, spacing, type ThemeColors } from '../theme';

/**
 * The app's one bottom bar (twin of web's AppShellBar), mounted ONCE at the root and driven by the current route. The same five
 * items on every page, as on the website: Today, Team, Trades, League, More, each with its icon and label, the lit one in an accent capsule.
 * Drawn as the approved floating rounded pill: side margins of BAR_METRICS.sideInset, lifted by the safe-area offset (footerClearance keeps the content clear of it).
 * They go to the league the page shows, else the last league opened; with no league at all there is no bar. Everything else
 * (switch league, all leagues, Moves, Play, news, account...) is in the header's one menu button, never down here.
 * It slides and fades with the motion tokens (a crossfade only under Reduce Motion), hides while scrolling down and returns
 * scrolling up (lib/footerScrollStore.ts, instant under Reduce Motion), and hides while the keyboard is open.
 * Not drawn on the Fantasy Sim (it owns its bar), the first-run flow, modals, or tablets.
 */
/** Taps closer together than this count as one (a double tap, or a tap during the tab switch). */
const TAP_GUARD_MS = 250;

export default function AppFooter({ routeName, routeParams, hideChrome }: { routeName: string | undefined; routeParams: object | undefined; hideChrome: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const simOwns = useSimGameOwnsOrb();
  const showPro = useShowProTags();

  // Pages with no league of their own (Leagues, Moves, News, Account...) keep the bar for the last league opened.
  const routeLeague = footerLeagueOf(routeParams);
  const [storedLeague, setStoredLeague] = useState<FooterLeague | null>(null);
  useEffect(() => {
    if (routeLeague) {
      setStoredLeague((prev) => (prev?.leagueId === routeLeague.leagueId && prev.leagueName === routeLeague.leagueName ? prev : routeLeague));
      return;
    }
    let on = true;
    void getLastLeague().then((l) => on && setStoredLeague(l));
    return () => {
      on = false;
    };
  }, [routeLeague?.leagueId, routeLeague?.leagueName, routeName]); // eslint-disable-line react-hooks/exhaustive-deps -- the league object is rebuilt each render
  // The league the open tabs show comes before the remembered one: the footer must never send you to a league the pages are not on.
  const league = routeLeague ?? tabsLeague() ?? storedLeague;

  const enabled = footerEnabled({ routeName, windowWidth: width, simOwnsChrome: simOwns, hideChrome, hasLeague: Boolean(league) });
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  // The orb stops floating exactly while the footer is enabled for the route (a hidden-by-keyboard footer does not bring it back).
  useEffect(() => {
    appFooterChrome.set(enabled);
    setPillBarPresent(enabled);
    return () => {
      appFooterChrome.set(false);
      setPillBarPresent(false);
    };
  }, [enabled]);
  useEffect(() => {
    setFooterMirror({ set: setFooterHiddenFromJS, reset: resetFooterScrollUI });
    return () => setFooterMirror(null);
  }, []);
  useEffect(() => footerScrollStore.reset(), [routeName]);

  const visible = enabled && !keyboardOpen;
  const presence = usePresence(visible, { exitMs: MOTION_MS.fast });
  const gone = useSharedValue(visible ? 0 : 1);
  const scrolled = useSharedValue(0);
  useEffect(() => {
    gone.value = withTiming(visible ? 0 : 1, { duration: reduced ? MOTION_MS.fast : MOTION_MS.base, easing: Easing.bezier(...EASE.out) });
  }, [visible, reduced, gone]);
  // Hide / return on scroll, decided and animated on the UI thread (lib/footerScrollUI.ts); instant under Reduce Motion.
  useAnimatedReaction(
    () => footerHiddenSV.value,
    (hidden, prev) => {
      if (hidden === prev) return;
      scrolled.value = withTiming(hidden, { duration: reduced ? 0 : MOTION_MS.base, easing: Easing.bezier(...EASE.out) });
    },
    [reduced],
  );
  const bottomOffset = barPillBottomOffset(insets.bottom);
  const shift = reduced ? 0 : BAR_PILL_HEIGHT + bottomOffset + spacing.xl;
  const dockStyle = useAnimatedStyle(() => {
    const away = Math.min(1, gone.value + scrolled.value);
    return { opacity: 1 - away, transform: [{ translateY: shift * away }] };
  });

  // Taps pass through the footer while scrolling has hidden it (read on the UI thread, like the hide itself).
  const dockProps = useAnimatedProps(() => ({ pointerEvents: footerHiddenSV.value === 1 || gone.value > 0.5 ? ('none' as const) : ('box-none' as const) }));

  const tabs = footerTabs();
  const lit = footerActiveTab(routeName);
  const lastTap = useRef(0);
  const go = (key: string) => {
    const target = key === 'more' ? { name: 'More' } : footerTabTarget(key, league);
    if (!target || !navigationRef.isReady()) return;
    // One tap, one move: a second tap inside a transition is dropped instead of queueing a second navigation.
    const at = Date.now();
    if (at - lastTap.current < TAP_GUARD_MS) return;
    lastTap.current = at;
    haptic('select');
    // More is the app's one menu (web opens its nav sheet); every other item is a page.
    if (key === 'more') requestOrbMenu();
    else if (key === 'league') navigationRef.dispatch(StackActions.popTo(target.name, target.params));
    else goToFooterTab(key, target);
  };

  if (!presence.mounted) return null;
  return (
    <Animated.View
      style={[styles.dock, { left: BAR_METRICS.sideInset, right: BAR_METRICS.sideInset, bottom: bottomOffset }, dockStyle]}
      animatedProps={dockProps}
      testID="app-footer"
    >
      <BottomPill showPro={showPro}>
        <View style={styles.row} accessibilityRole="tablist" accessibilityLabel="Sections">
          {tabs.map((tab) => {
            const on = tab.key === lit;
            return (
              <PressableScale
                key={tab.key}
                accessibilityRole="tab"
                accessibilityLabel={bottomTabAriaLabel(tab)}
                accessibilityState={{ selected: on }}
                onPress={() => go(tab.key)}
                style={[styles.tabStacked, on && styles.tabOnStacked]}
                testID={`footer-tab-${tab.key}`}
              >
                <TabIcon name={tab.glyph} color={on ? colors.accentOnTint : colors.textSecondary} size={20} />
                <AppText style={[styles.tabLabel, on && styles.tabText]} numberOfLines={1} maxFontSizeMultiplier={1}>
                  {tab.label}
                </AppText>
              </PressableScale>
            );
          })}
        </View>
      </BottomPill>
    </Animated.View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    dock: { position: 'absolute', zIndex: 6 },
    row: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 2 },
    tabText: { fontSize: FS.caption, fontWeight: '800', color: colors.accentOnTint },
    tabStacked: { flex: 1, minHeight: BAR_METRICS.buttonMinHeight, alignItems: 'center', justifyContent: 'center', gap: 1, borderRadius: radii.pill },
    tabOnStacked: { backgroundColor: colors.accentMuted },
    tabLabel: { fontSize: FS.caption, lineHeight: 14, fontWeight: '600', color: colors.textSecondary },
  });
}
