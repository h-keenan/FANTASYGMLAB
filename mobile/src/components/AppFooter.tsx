import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Keyboard, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StackActions } from '@react-navigation/routers';

import AppText from './AppText';
import BottomPill from './BottomPill';
import GmOrbDisc from './GmOrbDisc';
import PressableScale from './PressableScale';
import TabIcon from './TabIcon';
import { useThemeMode } from '../context/ThemeModeContext';
import { navigationRef } from '../navigation/navigationRef';
import { appFooterChrome } from '../lib/appFooterChrome';
import { footerActiveTab, footerEnabled, footerLeagueOf, footerTabs, footerTabTarget } from '../lib/appFooter';
import { bottomTabAriaLabel } from '../lib/bottomNav';
import { BAR_METRICS, BAR_PILL_HEIGHT, barPillBottomOffset } from '../lib/bottomBarMetrics';
import { setPillBarPresent } from '../lib/bottomPillStore';
import { footerScrollStore } from '../lib/footerScrollStore';
import { haptic } from '../lib/haptic';
import { EASE, MOTION_MS } from '../lib/motion';
import { requestOrbMenu } from '../lib/orbEvents';
import { useSimGameOwnsOrb } from '../lib/simGameChrome';
import { usePresence } from '../lib/usePresence';
import { usePillState } from '../lib/useBottomPillContext';
import { useShowProTags } from '../lib/useShowProTags';
import { FS, radii, spacing, type ThemeColors } from '../theme';

/**
 * The app's smart footer (twin of web's AppShellBar), mounted ONCE at the root next to the GM orb and driven by the current
 * route. It is the existing BottomPill with the GM orb inside it:
 *   State A, global row: the orb (it is More, the where-to-go sheet) then icon tabs, the lit one wearing icon + label in a
 *   cyan capsule. In a league: Today, Team, Trades, League. Outside: the Desk's Desk, Moves, Play, Leagues (labels always shown).
 *   State B, page context: the orb stays and the page's own tabs (PageFamilyTabs registers them through
 *   useBottomPillContext) replace the global tabs.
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
  const pill = usePillState();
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
    setPillBarPresent(enabled);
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

  const league = footerLeagueOf(routeParams);
  const tabs = footerTabs(Boolean(league));
  const lit = footerActiveTab(routeName, Boolean(league));
  const go = (key: string) => {
    if (key === lit) return;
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
      <BottomPill
        segment={pill.ctx}
        showPro={showPro}
        style={[styles.bar, { paddingBottom: BAR_METRICS.pillPadding + bottomOffset }]}
        orb={<GmOrbDisc size={BAR_METRICS.buttonMinHeight} onPress={requestOrbMenu} accessibilityLabel="Open GM menu" accessibilityHint="Double tap to open the menu." />}
      >
        <View style={styles.row} accessibilityRole="tablist" accessibilityLabel="Sections">
          {tabs.map((tab) => {
            const on = tab.key === lit;
            // The Desk's own bar (outside a league): every tab wears its label under the icon. Inside a league the lit tab keeps the capsule.
            if (!league) {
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
            }
            return (
              <PressableScale
                key={tab.key}
                accessibilityRole="tab"
                accessibilityLabel={bottomTabAriaLabel(tab)}
                accessibilityState={{ selected: on }}
                onPress={() => go(tab.key)}
                style={[styles.tab, on && styles.tabOn]}
              >
                <TabIcon name={tab.glyph} color={on ? colors.accentOnTint : colors.textTertiary} size={20} />
                {on ? (
                  <AppText style={styles.tabText} numberOfLines={1} maxFontSizeMultiplier={1.25}>
                    {tab.label}
                  </AppText>
                ) : null}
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
    // Edge to edge like Apple's tab bar: a flat bar with a top hairline; the safe-area gap lives inside it so the orb and content clearance are unchanged.
    bar: { borderRadius: 0, borderWidth: 0, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: BAR_METRICS.sideInset },
    row: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 2 },
    tab: { flex: 1, minHeight: BAR_METRICS.buttonMinHeight, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: radii.sm },
    tabOn: { flex: 2 },
    tabText: { fontSize: FS.caption, fontWeight: '800', color: colors.accentOnTint },
    tabStacked: { flex: 1, minHeight: BAR_METRICS.buttonMinHeight, alignItems: 'center', justifyContent: 'center', gap: 1, borderRadius: radii.sm },
    tabOnStacked: { backgroundColor: colors.accentMuted },
    tabLabel: { fontSize: FS.caption, lineHeight: 14, fontWeight: '600', color: colors.textSecondary },
  });
}
