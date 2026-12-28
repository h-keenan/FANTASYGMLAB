import React, { useCallback, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';

import SegmentedTabBar from './SegmentedTabBar';
import { pageTabFamily, activePageTab, type PageTabFamilyKey } from '../lib/pageFamilies';
import { familyRoute, familyTabOptions } from '../lib/pageFamilyRoutes';
import { useShowProTags } from '../lib/useShowProTags';
import { PAGE_TOP_GAP, spacing } from '../theme';

/**
 * The app's twin of web's PageTabBar: the ONE tab row of a page family (Trades / Team / League), the same tabs, labels
 * and glyphs from lib/pageFamilies.ts. A screen renders it at the top; picking a sibling opens that screen in place
 * (`replace`, so the back stack does not grow one entry per tab), except tabs the host handles itself (`onLocalSelect`
 * returns true), e.g. the Trades host's Hub / Finder / Analyzer panes.
 *
 * The tab row stays on the page: the app's bottom bar is always the same five items (Today, Team, Players, Waivers, Trades).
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
  const options = useMemo(() => familyTabOptions(family, leagueId), [family, leagueId]);
  const showPro = useShowProTags();
  const select = useCallback(
    (key: string) => {
      if (key === active) return;
      if (onLocalSelect?.(key)) return;
      const tab = def.tabs.find((t) => t.key === key);
      if (!tab) return;
      const route = familyRoute(tab, leagueId, leagueName);
      navigation.replace(route.name, route.params);
    },
    [active, onLocalSelect, def, leagueId, leagueName, navigation],
  );
  // The bottom bar is always the same five items, so a page's own tabs stay up here (they no longer move into the bar).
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
