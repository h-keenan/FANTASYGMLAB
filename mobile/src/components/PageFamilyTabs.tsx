import React, { useCallback, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';

import SegmentedTabBar from './SegmentedTabBar';
import { pageTabFamily, activePageTab, type PageTabFamilyKey } from '../lib/pageFamilies';
import { familyRoute, familyTabOptions } from '../lib/pageFamilyRoutes';
import { useAppFooterOwnsOrb } from '../lib/appFooterChrome';
import { familyTabKeysAfterFooter, footerTabTarget, teamStripTabKey } from '../lib/appFooter';
import { goToFooterTab } from '../navigation/footerNavigation';
import { haptic } from '../lib/haptic';
import { useShowProTags } from '../lib/useShowProTags';
import { PAGE_TOP_GAP, spacing } from '../theme';

/**
 * The app's twin of web's PageTabBar: the ONE tab row of a page family (Trades / Team / League), the same tabs, labels
 * and glyphs from lib/pageFamilies.ts. A screen renders it at the top; picking a sibling opens that screen in place
 * (`replace`, so the back stack does not grow one entry per tab), except tabs the host handles itself (`onLocalSelect`
 * returns true), e.g. the Trades host's Hub / Finder / Analyzer panes.
 *
 * The bottom bar is always the same five items (Today, Team, Players, Waivers, Trades). While it is shown, the Team family's tabs it already
 * offers (Roster, Players, Waivers) are not repeated here (lib/appFooter.ts familyTabKeysAfterFooter); a strip with one tab left draws nothing.
 */
export default function PageFamilyTabs({
  family,
  active,
  leagueId,
  leagueName,
  onLocalSelect,
  padded = true,
}: {
  family: PageTabFamilyKey;
  /** A tab key from lib/pageFamilies.ts (e.g. "waivers", "trade_finder"). */
  active: string;
  leagueId: string;
  leagueName: string;
  onLocalSelect?: (key: string) => boolean;
  /** Horizontal gutter for screens whose content is not already padded. */
  padded?: boolean;
}) {
  const navigation = useNavigation<any>();
  const def = pageTabFamily(family);
  const footerShown = useAppFooterOwnsOrb();
  const options = useMemo(() => familyTabKeysAfterFooter(family, familyTabOptions(family, leagueId), footerShown), [family, leagueId, footerShown]);
  const showPro = useShowProTags();
  const select = useCallback(
    (key: string) => {
      if (key === active) return;
      if (onLocalSelect?.(key)) return;
      // Roster / Players / Waivers are kept-alive tabs: switch to them like the bar does (no slide, places kept).
      const tabKey = family === 'team' ? teamStripTabKey(key) : null;
      const tabTarget = tabKey ? footerTabTarget(tabKey, { leagueId, leagueName }) : null;
      if (tabKey && tabTarget) {
        haptic('select');
        goToFooterTab(tabKey, tabTarget);
        return;
      }
      const tab = def.tabs.find((t) => t.key === key);
      if (!tab) return;
      const route = familyRoute(tab, leagueId, leagueName);
      navigation.replace(route.name, route.params);
    },
    [active, onLocalSelect, def, family, leagueId, leagueName, navigation],
  );
  if (options.length < 2) return null;
  return (
    <View style={padded ? styles.wrap : styles.inline} accessibilityLabel={def.label}>
      <SegmentedTabBar<string>
        options={options}
        active={activePageTab(def, active)}
        scrollable
        showPro={showPro}
        onChange={select}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  inline: { paddingBottom: PAGE_TOP_GAP },
  wrap: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: PAGE_TOP_GAP },
});
