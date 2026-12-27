import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Keyboard, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StackActions } from '@react-navigation/routers';

import AppText from './AppText';
import PressableScale from './PressableScale';
import TabIcon from './TabIcon';
import { useThemeMode } from '../context/ThemeModeContext';
import { navigationRef } from '../navigation/navigationRef';
import { appFooterChrome } from '../lib/appFooterChrome';
import { footerActiveTab, footerEnabled, footerLeagueOf, footerTabs, footerTabTarget } from '../lib/appFooter';
import { bottomTabAriaLabel } from '../lib/bottomNav';
import { isBeginnerMode } from '../lib/desk';
import { useExperienceLevel } from '../context/ExperienceLevelContext';
import { useLastLeague } from '../lib/useLastLeague';
import { BAR_METRICS, BAR_PILL_HEIGHT, barPillBottomOffset } from '../lib/bottomBarMetrics';
import { setPillBarPresent } from '../lib/bottomPillStore';
import { footerScrollStore } from '../lib/footerScrollStore';
import { haptic } from '../lib/haptic';
import { EASE, MOTION_MS } from '../lib/motion';
import { useSimGameOwnsOrb } from '../lib/simGameChrome';
import { usePresence } from '../lib/usePresence';
import { useShowProTags } from '../lib/useShowProTags';
import { FS, radii, spacing, type ThemeColors } from '../theme';

/**
 * The app's bottom bar (twin of web's AppShellBar), mounted ONCE at the root and driven by the current route. One bar on every
 * screen: Desk, Team, Trades, Players, More (Beginner: Desk, My team, Learn, More), each an icon with its label, the lit one in
 * the accent. The GM orb is not in it (its menu and search are rows on The Desk and in More) and pages keep their own segmented
 * control (lib/appFooter.ts holds the rules).
 * It slides and fades with the motion tokens (a crossfade only under Reduce Motion), hides while scrolling down and
 * returns scrolling up (lib/footerScrollStore.ts, instant under Reduce Motion), and hides while the keyboard is open.
 * Not drawn on the Fantasy Sim (it owns its bar and orb), the first-run flow, modals, or tablets.
 */
export default function AppFooter({ routeName, routeParams, hideChrome }: { routeName: string | undefined; routeParams: object | undefined; hideChrome: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const simOwns = useSimGameOwnsOrb();
  const showPro = useShowProTags();
  const scrollHidden = useSyncExternalStore(footerScrollStore.subscribe, footerScrollStore.get, footerScrollStore.get);

  const enabled = footerEnabled({ routeName, windowWidth: width, simOwnsChrome: simOwns, hideChrome });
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
    // Pages keep their own segmented control (one tab row per page): no page tabs are ever folded into the bar.
    setPillBarPresent(false);
    return () => {
      appFooterChrome.set(false);
      setPillBarPresent(false);
    };
  }, [enabled]);
  useEffect(() => footerScrollStore.reset(), [routeName]);

  const visible = enabled && !keyboardOpen;
  const presence = usePresence(visible, { exitMs: MOTION_MS.fast });
  const gone = useSharedValue(visible ? 0 : 1);
  const scrolled = useSharedValue(0);
  useEffect(() => {
    gone.value = withTiming(visible ? 0 : 1, { duration: reduced ? MOTION_MS.fast : MOTION_MS.base, easing: Easing.bezier(...EASE.out) });
  }, [visible, reduced, gone]);
  useEffect(() => {
    // Hide / return on scroll: instant under Reduce Motion.
    scrolled.value = withTiming(scrollHidden ? 1 : 0, { duration: reduced ? 0 : MOTION_MS.base, easing: Easing.bezier(...EASE.out) });
  }, [scrollHidden, reduced, scrolled]);
  const bottomOffset = barPillBottomOffset(insets.bottom);
  const shift = reduced ? 0 : BAR_PILL_HEIGHT + bottomOffset + spacing.xl;
  const dockStyle = useAnimatedStyle(() => {
    const away = Math.min(1, gone.value + scrolled.value);
    return { opacity: 1 - away, transform: [{ translateY: shift * away }] };
  });

  const { level } = useExperienceLevel();
  const beginner = isBeginnerMode(level);
  const lastLeague = useLastLeague(routeName);
  const league = footerLeagueOf(routeParams) ?? lastLeague;
  const tabs = footerTabs(beginner);
  const lit = footerActiveTab(routeName, beginner);
  const go = (key: string) => {
    if (key === lit && key !== 'more') return;
    const target = footerTabTarget(key, league);
    if (!target || !navigationRef.isReady()) return;
    haptic('select');
    // popTo reuses an existing screen instance, so hopping between tabs never grows the back stack (same rule as the orb sheet).
    navigationRef.dispatch(StackActions.popTo(target.name, target.params));
  };

  if (!presence.mounted) return null;
  return (
    <Animated.View
      style={[styles.dock, { left: 0, right: 0, bottom: 0 }, dockStyle]}
      pointerEvents={scrollHidden || !visible ? 'none' : 'box-none'}
      testID="app-footer"
    >
      <View style={[styles.bar, { paddingBottom: BAR_METRICS.pillPadding + bottomOffset }]}>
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
                style={styles.tab}
                testID={`footer-tab-${tab.key}`}
              >
                <TabIcon name={tab.glyph} color={on ? colors.accent : colors.textSecondary} size={20} />
                <AppText style={[styles.tabText, on && styles.tabTextOn]} numberOfLines={1} maxFontSizeMultiplier={1.25}>
                  {tab.label}
                </AppText>
              </PressableScale>
            );
          })}
        </View>
      </View>
    </Animated.View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    dock: { position: 'absolute', zIndex: 6 },
    // Edge to edge like Apple's tab bar: a flat bar with a top hairline; the safe-area gap lives inside it so content clearance is unchanged.
    bar: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, backgroundColor: colors.surface, paddingTop: BAR_METRICS.pillPadding + BAR_METRICS.pillBorder, paddingHorizontal: BAR_METRICS.sideInset },
    row: { flexDirection: 'row', alignItems: 'center' },
    tab: { flex: 1, minHeight: BAR_METRICS.buttonMinHeight, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: radii.sm },
    tabText: { fontSize: FS.caption, fontWeight: '600', color: colors.textSecondary },
    tabTextOn: { color: colors.accent },
  });
}
