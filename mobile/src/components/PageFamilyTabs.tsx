import React, { useCallback, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';

import SegmentedTabBar from './SegmentedTabBar';
import { pageTabFamily, activePageTab, type PageTabFamilyKey } from '../lib/pageFamilies';
import { familyRoute, familyTabOptions } from '../lib/pageFamilyRoutes';
import { useShowProTags } from '../lib/useShowProTags';
import { useBottomPillContext } from '../lib/useBottomPillContext';
import type { PillContext } from '../lib/bottomNav';
import { PAGE_TOP_GAP, spacing } from '../theme';

/**
 * The app's twin of web's PageTabBar: the ONE tab row of a page family (Trades / Team / League), the same tabs, labels
 * and glyphs from lib/pageFamilies.ts. A screen renders it at the top; picking a sibling opens that screen in place
 * (`replace`, so the back stack does not grow one entry per tab), except tabs the host handles itself (`onLocalSelect`
 * returns true), e.g. the Trades host's Hub / Finder / Analyzer panes.
 *
 * On a phone the app footer (components/AppFooter.tsx) shows these same tabs in its pill (web's pillOwnsTabs rule): this
 * registers them as the pill's page context and draws no row of its own while the pill owns them. Consolidated, not removed:
 * with no footer (tablet, footer off for the route) the row below renders as before.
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
  const pillContext = useMemo<PillContext | null>(() => {
    if (options.length < 2) return null;
    return {
      id: `family:${family}`,
      label: def.label,
      tabs: options.map((o) => {
        const t = def.tabs.find((x) => x.key === o.key);
        return { key: o.key, label: o.label, short: t?.short, pro: o.pro, glyph: o.glyph };
      }),
      activeKey: activePageTab(def, active),
      onSelect: select,
    };
  }, [options, family, def, active, select]);
  const pillOwnsTabs = useBottomPillContext(pillContext);
  if (options.length < 2 || pillOwnsTabs) return null;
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
