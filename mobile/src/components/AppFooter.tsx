import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { BackHandler, Keyboard, Platform, Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedProps, useAnimatedReaction, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CommonActions } from '@react-navigation/native';

import AppText from './AppText';
import BottomPill from './BottomPill';
import FooterOrb from './FooterOrb';
import PressableScale from './PressableScale';
import TabIcon from './TabIcon';
import { useThemeMode } from '../context/ThemeModeContext';
import { navigationRef } from '../navigation/navigationRef';
import { goToFooterTab, goToOutsideTab } from '../navigation/footerNavigation';
import { focusedTabKey, tabsLeague } from '../navigation/tabsHandle';
import { appFooterChrome } from '../lib/appFooterChrome';
import { footerActiveTab, FOOTER_PILL_MAX_WIDTH, footerEnabled, footerFamilyTarget, footerLeagueOf, footerPageContext, footerTabs, footerTabTarget, teamStripTabKey, type FooterLeague } from '../lib/appFooter';
import { bottomTabAriaLabel } from '../lib/bottomNav';
import { BAR_METRICS, BAR_PILL_HEIGHT, barPillBottomOffset } from '../lib/bottomBarMetrics';
import { setPillBarPresent } from '../lib/bottomPillStore';
import { usePillState } from '../lib/useBottomPillContext';
import { footerScrollStore, setFooterMirror } from '../lib/footerScrollStore';
import { footerHiddenSV, resetFooterScrollUI, setFooterHiddenFromJS } from '../lib/footerScrollUI';
import { haptic } from '../lib/haptic';
import { requestOrbMenu } from '../lib/orbEvents';
import { pageMenuRows } from '../lib/pageMenuRows';
import type { PageTabFamilyKey } from '../lib/pageFamilies';
import { getShowingTradesPane, selectTradesPane, subscribeTradesPane } from '../lib/tradeShortcuts';
import { EASE, MOTION_MS } from '../lib/motion';
import { useSimGameOwnsOrb } from '../lib/simGameChrome';
import { usePresence } from '../lib/usePresence';
import { getLastLeague, lastLeagueVersion, subscribeLastLeague } from '../lib/lastLeague';
import { useShowProTags } from '../lib/useShowProTags';
import { placeBarActive, placeBarTabs, type Place } from '../lib/headerPlace.ts';
import { placeForRoute, placeTabTarget } from '../lib/placeRoutes.ts';
import { trackPlacePage } from '../navigation/placeNavigation';
import { FS, radii, spacing, type ThemeColors } from '../theme';

/**
 * The app's one bottom bar (twin of web's AppShellBar), mounted ONCE at the root and driven by the current route. The five sections are
 * the website's: Today, Team, Trades, League, More, each with its icon and label, the lit one in an accent capsule. On a page that belongs
 * to a family (Team, Trades, League) the bar shows that family's own tabs instead, led by the round button that brings the sections back
 * (lib/appFooter.ts footerPageContext), so a page needs no tab row of its own at the top.
 * Drawn as the approved floating rounded pill: side margins of BAR_METRICS.sideInset, lifted by the safe-area offset (footerClearance keeps the content clear of it).
 * They go to the league the page shows, else the last league opened; with no league at all the bar is "All your leagues": Your leagues, News, More. Everything else
 * (switch league, all leagues, Moves, Play, news, account...) is in the header's one menu button, never down here.
 * It slides and fades with the motion tokens (a crossfade only under Reduce Motion), hides while scrolling down and returns
 * scrolling up (lib/footerScrollStore.ts, instant under Reduce Motion), and hides while the keyboard is open.
 * Not drawn on the Fantasy Sim (it owns its bar), the first-run flow or modals. Same bar on an iPad (centred, FOOTER_PILL_MAX_WIDTH).
 */
/** Taps closer together than this count as one (a double tap, or a tap during the tab switch). */
const TAP_GUARD_MS = 250;

/** A solo game opened by link (GmGame with a game id) draws its own bar and orb. */
function routePlaceIsSolo(routeName: string | undefined, routeParams: object | undefined): boolean {
  return placeForRoute(routeName, routeParams)?.kind === 'solo';
}

export default function AppFooter({ routeName, routeParams, hideChrome }: { routeName: string | undefined; routeParams: object | undefined; hideChrome: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const simOwns = useSimGameOwnsOrb();
  const showPro = useShowProTags();

  // Pages with no league of their own (Leagues, Moves, News, Account...) keep the bar for the last league opened.
  const routeLeague = footerLeagueOf(routeParams);
  const routePlace = placeForRoute(routeName, routeParams);
  // undefined until the first read answers: the bar waits for it instead of flashing the no-league tabs at someone who has a league.
  const [storedLeague, setStoredLeague] = useState<FooterLeague | null | undefined>(undefined);
  // Set, cleared or synced anywhere (a league archived or removed, an account switch): read it again, not only on the next route change.
  const lastVersion = useSyncExternalStore(subscribeLastLeague, lastLeagueVersion, lastLeagueVersion);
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
  }, [routeLeague?.leagueId, routeLeague?.leagueName, routeName, lastVersion]); // eslint-disable-line react-hooks/exhaustive-deps -- the league object is rebuilt each render
  // The league the open tabs show comes before the remembered one: the footer must never send you to a league the pages are not on.
  const knownLeague = routeLeague ?? tabsLeague() ?? storedLeague;
  const league = knownLeague ?? null;

  const enabled = footerEnabled({ routeName, simOwnsChrome: simOwns || routePlaceIsSolo(routeName, routeParams), hideChrome, leagueKnown: routePlace !== null || knownLeague !== undefined });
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

  // The bar follows the place (lib/headerPlace.ts): the route names it; a page that belongs to no place (More, Account) keeps the last league
  // opened, or "All your leagues" with none. A real league keeps Today / Team / Trades / League; the Fantasy Sim home and a shared Sim league have
  // their own bars. An open solo game draws its own bar (the footer is off then).
  const place: Place = routePlace ?? (league ? { kind: 'league', leagueId: league.leagueId, leagueName: league.leagueName } : { kind: 'all' });
  const inLeague = place.kind === 'league';
  useEffect(() => trackPlacePage(routeName, routeParams), [routeName, routeParams]);
  const tabs = inLeague ? footerTabs(true) : placeBarTabs(place);
  // A page the table does not know keeps lit the tab it was opened from: the focused tab of the Tabs host under it.
  const lit = inLeague ? footerActiveTab(routeName, true, focusedTabKey()) : placeBarActive(place, routeName === 'Moves' ? 'moves' : routeName === 'News' ? 'news' : undefined);
  const lastTap = useRef(0);
  const go = (key: string) => {
    const target = key === 'more' ? { name: 'More' } : inLeague && league ? footerTabTarget(key, league) : placeTabTarget(place, key);
    if (!target || !navigationRef.isReady()) return;
    // One tap, one move: a second tap inside a transition is dropped instead of queueing a second navigation.
    const at = Date.now();
    if (at - lastTap.current < TAP_GUARD_MS) return;
    lastTap.current = at;
    haptic('select');
    // More is the app's one menu (web opens its nav sheet); every other item is a page.
    setSectionsFor(null);
    if (key === 'more') requestOrbMenu(pageMenuRows());
    else if (!inLeague || !league) goToOutsideTab(target);
    else goToFooterTab(key, target);
  };

  // The page's own tabs. `sectionsFor` is the page the sections were unfolded on, so moving to another page folds them again.
  const tradesPane = useSyncExternalStore(subscribeTradesPane, getShowingTradesPane, getShowingTradesPane);
  const [sectionsFor, setSectionsFor] = useState<string | null>(null);
  const selectPageTab = (family: PageTabFamilyKey, key: string) => {
    if (!league || !navigationRef.isReady()) return;
    // The lit tab again goes to its top, like a section does.
    if (key === pageTabs?.activeKey) {
      const own = family === 'team' ? teamStripTabKey(key) : lit;
      const target = own ? footerTabTarget(own, league) : null;
      if (own && target && (family === 'team' || routeName === 'Trades' || routeName === 'Teams')) goToFooterTab(own, target);
      return;
    }
    // Roster, Players, Waivers and Matchup are kept-alive tabs; the open Trades page switches its own panes.
    const kept = family === 'team' ? teamStripTabKey(key) : null;
    const keptTarget = kept ? footerTabTarget(kept, league) : null;
    if (kept && keptTarget) return goToFooterTab(kept, keptTarget);
    if (routeName === 'Trades' && selectTradesPane(key)) return;
    const target = footerFamilyTarget(family, key, league);
    if (!target) return;
    // A section's own page (Trades, Rankings) is switched to like its bar item, keeping its place; its other pages (History, Games) open above it.
    const section = target.name === 'Trades' ? 'trades' : target.name === 'Teams' ? 'league' : null;
    if (!section) navigationRef.dispatch(CommonActions.navigate(target.name, target.params));
    else {
      goToFooterTab(section, target);
      selectTradesPane(key);
    }
  };
  // A page that handed the bar its own tabs and action (Social, a friends league's draft room) comes first, as on the web (AppShellBar).
  const registered = usePillState().ctx;
  const pageTabs = registered ?? footerPageContext(routeName, routeParams, league, tradesPane, selectPageTab);
  const pageKey = pageTabs ? `${routeName}:${pageTabs.id}` : null;
  const sectionsOpen = pageKey !== null && sectionsFor === pageKey;
  useEffect(() => {
    if (!sectionsOpen) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setSectionsFor(null);
      return true;
    });
    return () => sub.remove();
  }, [sectionsOpen]);

  if (!presence.mounted) return null;
  return (
    <>
    {sectionsOpen ? <Pressable style={styles.away} onPress={() => setSectionsFor(null)} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" /> : null}
    <Animated.View
      style={[styles.dock, { paddingHorizontal: BAR_METRICS.sideInset, bottom: bottomOffset }, dockStyle]}
      animatedProps={dockProps}
      testID="app-footer"
    >
      <View style={styles.dockColumn} pointerEvents="box-none">
      <BottomPill
        showPro={showPro}
        segment={sectionsOpen ? null : pageTabs}
        orb={
          pageKey ? (
            <FooterOrb
              open={sectionsOpen}
              onPress={() => {
                haptic('select');
                setSectionsFor(sectionsOpen ? null : pageKey);
              }}
            />
          ) : null
        }
      >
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
      </View>
    </Animated.View>
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    away: { ...StyleSheet.absoluteFillObject, zIndex: 5 },
    // Full width, the pill centred inside it with a maximum width: a phone gets the screen minus the side margins, an iPad the same pill centred.
    dock: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 6 },
    dockColumn: { width: '100%', maxWidth: FOOTER_PILL_MAX_WIDTH },
    row: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 2 },
    tabText: { fontSize: FS.caption, fontWeight: '800', color: colors.accentOnTint },
    tabStacked: { flex: 1, minHeight: BAR_METRICS.buttonMinHeight, alignItems: 'center', justifyContent: 'center', gap: 1, borderRadius: radii.pill },
    tabOnStacked: { backgroundColor: colors.accentMuted },
    tabLabel: { fontSize: FS.caption, lineHeight: 14, fontWeight: '600', color: colors.textSecondary },
  });
}
