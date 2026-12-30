import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';

import LeagueHeaderMenu from '../components/LeagueHeaderMenu';
import PageFamilyTabs from '../components/PageFamilyTabs';
import TradeAnalyzerScreen from './TradeAnalyzerScreen';
import TradeFinderScreen from './TradeFinderScreen';
import TradeHubScreen from './TradeHubScreen';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import { importedTradesNotice, tabForNavigation, type TradesTab } from '../lib/tradesTabs';
import { setShowingTradesPane, setTradesPaneSelect } from '../lib/tradeShortcuts';
import { importedPlatformLabel, isEspnLeagueId } from '../lib/leaguePlatform';
import AppText from '../components/AppText';
import { useThemeMode } from '../context/ThemeModeContext';
import { useAppFooterOwnsOrb } from '../lib/appFooterChrome';
import { FS, PAGE_TOP_GAP, spacing, type ThemeColors } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'Trades'>;

/** The host's panes as keys of the shared Trades family strip (lib/pageFamilies.ts). */
const TRADES_FAMILY_KEY: Record<TradesTab, string> = { block: 'trade_hub', search: 'trade_finder', make: 'trade_analyzer' };

/**
 * Single host screen for FantasyDesk's three trade workflows — Trade Hub
 * ("Hub"), Trade Finder ("Finder"), and Trade Analyzer ("Analyzer") —
 * consolidated behind one Madden-style trade menu per coridian_'s request, replacing three standalone screens that each duplicated the same
 * header chrome (League Switcher / Evaluation Lens / GM Stance / Trade
 * History buttons, BrandHeaderBar). This screen owns that header exactly
 * once; the three screens below are otherwise unchanged — same state,
 * same API calls, same rendering — only how they receive
 * leagueId/leagueName/navigation (props instead of route params) and who
 * sets the header (this screen, not them) changed. Trade Calculator is a
 * separate, not-yet-folded-in screen (PR 2) and isn't part of this host.
 *
 * Each tab is lazy-mounted on first visit and then kept mounted (see
 * `visitedTabs`), so opening Trades doesn't fire all three screens' network
 * calls up front, but switching tabs back and forth doesn't re-fetch either.
 */
export default function TradesScreen({ route, navigation }: Props) {
  const { leagueId, leagueName, initialTab, tradePlayer, offerPrefill, multiPrefill, highlightPlayerId } = route.params;
  const headerHeight = useHeaderHeight();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);

  // Imported leagues (lib/leaguePlatform.ts) only have Trade Analyzer: Ideas and Finder need Sleeper-only league data, so
  // the strip does not offer them (the shared list in lib/pageFamilies.ts) and a request for one is explained below.
  const espn = isEspnLeagueId(leagueId);
  const hiddenTabNotice = importedTradesNotice(importedPlatformLabel(leagueId), tabForNavigation(route.params));
  const firstTab: TradesTab = espn ? 'make' : (initialTab ?? 'block');
  const [activeTab, setActiveTab] = useState<TradesTab>(firstTab);
  const [visitedTabs, setVisitedTabs] = useState<Set<TradesTab>>(() => new Set<TradesTab>([firstTab]));

  const onChangeTab = useCallback((tab: TradesTab) => {
    setActiveTab(tab);
    setVisitedTabs((prev) => (prev.has(tab) ? prev : new Set(prev).add(tab)));
  }, []);
  // The bottom bar and the strip switch panes in place, so every pane keeps its state.
  const selectFamilyTab = useCallback(
    (key: string) => {
      const tab = (Object.keys(TRADES_FAMILY_KEY) as TradesTab[]).find((t) => TRADES_FAMILY_KEY[t] === key);
      if (!tab) return false;
      onChangeTab(tab);
      return true;
    },
    [onChangeTab],
  );
  useEffect(() => {
    setTradesPaneSelect(selectFamilyTab);
    return () => setTradesPaneSelect(null);
  }, [selectFamilyTab]);
  // With the tabs in the bottom bar nothing sits between the header and the Ideas list, so the list scrolls under the header like every page.
  const barHasTabs = useAppFooterOwnsOrb();
  const hubInset = barHasTabs && !hiddenTabNotice ? headerHeight + PAGE_TOP_GAP : 0;
  const hubUnderHeader = hubInset > 0 && activeTab === 'block';
  // The quick view reads which pane is showing (not the one the route opened on) to decide whether "Add to Trade" is redundant.
  useEffect(() => {
    setShowingTradesPane(activeTab);
    return () => setShowingTradesPane(null);
  }, [activeTab]);
  // Every navigation to Trades is a new request, even with equal params (the GM orb, Today, a trade idea): the effect keys on the params object, which each navigate replaces, so a repeat tap re-opens its tab. A re-render keeps the same object, so a local tab switch is never overridden.
  const params = route.params;
  useEffect(() => {
    if (espn) return;
    const target = tabForNavigation(params);
    if (target) onChangeTab(target);
  }, [params, espn, onChangeTab]);

  useScreenHeaderTitle(navigation, 'Trade Hub', leagueName);

  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <LeagueHeaderMenu leagueId={leagueId} leagueName={leagueName}
          hideStance={espn}
          extras={[{ key: 'history', title: 'Trade History', iconName: 'time-outline', accessibilityLabel: 'Trade History', onPress: () => navigation.navigate('TradeHistory', { leagueId, leagueName }) }]}
         />
      ),
    });
  }, [navigation, leagueId, leagueName, colors.textSecondary, espn]);

  return (
    <View style={styles.root}>
      {hubUnderHeader ? null : <View style={[styles.topSection, { paddingTop: headerHeight }]}>
        <PageFamilyTabs
          family="trades"
          active={TRADES_FAMILY_KEY[activeTab]}
          leagueId={leagueId}
          leagueName={leagueName}
          onLocalSelect={(key) => {
            if (selectFamilyTab(key)) return true;
            if (key === 'trade_history') {
              navigation.navigate('TradeHistory', { leagueId, leagueName });
              return true;
            }
            return false;
          }}
        />
      </View>}
      {hiddenTabNotice ? (
        <View style={styles.noticeWrap} testID="trades-imported-notice">
          <AppText style={styles.noticeText}>{hiddenTabNotice}</AppText>
        </View>
      ) : null}
      <View style={styles.contentArea}>
        {visitedTabs.has('block') ? (
          <View style={[styles.tabPane, activeTab !== 'block' && styles.tabPaneHidden]}>
            <TradeHubScreen topInset={hubInset} leagueId={leagueId} leagueName={leagueName} navigation={navigation} highlightPlayerId={highlightPlayerId} presetToken={route.params} active={activeTab === 'block'} />
          </View>
        ) : null}
        {visitedTabs.has('search') ? (
          <View style={[styles.tabPane, activeTab !== 'search' && styles.tabPaneHidden]}>
            <TradeFinderScreen
              leagueId={leagueId}
              leagueName={leagueName}
              navigation={navigation}
              presetPlayerId={initialTab === 'search' ? tradePlayer?.player_id : undefined}
              presetToken={route.params}
              active={activeTab === 'search'}
            />
          </View>
        ) : null}
        {visitedTabs.has('make') ? (
          <View style={[styles.tabPane, activeTab !== 'make' && styles.tabPaneHidden]}>
            <TradeAnalyzerScreen
              leagueId={leagueId}
              leagueName={leagueName}
              navigation={navigation}
              active={activeTab === 'make'}
              presetToken={route.params}
              quickAddPlayer={initialTab === 'make' ? tradePlayer : undefined}
              offerPrefill={initialTab === 'make' ? offerPrefill : undefined}
              multiPrefill={initialTab === 'make' ? multiPrefill : undefined}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    headerButtonRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    root: { flex: 1, backgroundColor: 'transparent' },
    topSection: { backgroundColor: 'transparent' },
    tabBarWrap: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.md },
    noticeWrap: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
    noticeText: { fontSize: FS.bodySm, color: colors.textSecondary },
    contentArea: { flex: 1 },
    tabPane: { flex: 1 },
    // display: 'none' (not unmounting) is what keeps each tab's state/scroll
    // position/in-flight requests alive across switches — see the lazy-mount
    // note above.
    tabPaneHidden: { display: 'none' },
  });
}
