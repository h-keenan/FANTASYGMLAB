/**
 * The Trades host screen's tab labels. One name per workflow across surfaces:
 * the web TradesTabBar pills (Ideas / Finder / Grade a trade / History), the GM orb
 * search labels in lib/orbTabs.ts ("Trade Hub > Finder") and the feature
 * catalog all use these, and tradesTabs.test.ts pins app and orb together.
 * (History is its own screen here, reached from the header button.)
 *
 * Pure data, no react-native imports, so it runs under node:test.
 */
import { importedTradesTabNotice, pageTabFamily } from './pageFamilies.ts';
import type { TabIconName } from './tabIcons';

export type TradesTab = 'block' | 'search' | 'make';

/** `key` is the TradesScreen route param (`initialTab`) the orb tabs also use. */
/** The label comes from the shared family data (lib/pageFamilies.ts), so the Trades strip and the web pill can never differ. */
function familyLabel(tabKey: string): string {
  return pageTabFamily('trades').tabs.find((t) => t.key === tabKey)?.label ?? tabKey;
}

export const TRADES_TAB_OPTIONS: Array<{ key: TradesTab; label: string; glyph: TabIconName; /** Paid tab: wears the Pro marker for anyone not on Pro. */ pro?: boolean }> = [
  { key: 'block', label: familyLabel('trade_hub'), glyph: 'hub' },
  { key: 'search', label: familyLabel('trade_finder'), glyph: 'finder', pro: true },
  { key: 'make', label: familyLabel('trade_analyzer'), glyph: 'analyzer' },
];

/**
 * The tab one navigation to Trades asks for. A highlighted player alone means the Hub board. Pure, so the
 * "every navigation is a new request" rule is testable: the host re-runs it whenever the params object is new.
 */
export function tabForNavigation(params: { initialTab?: TradesTab; highlightPlayerId?: string } | null | undefined): TradesTab | null {
  if (params?.initialTab) return params.initialTab;
  if (params?.highlightPlayerId) return 'block';
  return null;
}

/** A hand-off (quick add, offer) already applied for this navigation and content: same token and same id means skip. */
export function handoffApplied(prev: { token: unknown; id: string }, next: { token: unknown; id: string }): boolean {
  return prev.token === next.token && prev.id === next.id;
}

/**
 * The note shown above Grade a trade when an imported league is opened on Ideas or Finder (a deep link, a
 * highlighted player): those tabs are not offered for it, so say why instead of silently showing another tab. Null for
 * Sleeper, and null when nothing was asked for (simply opening Trades is not a request for a missing tab).
 */
export function importedTradesNotice(platformLabel: string, requested: TradesTab | null | undefined): string | null {
  if (!platformLabel || !requested) return null;
  return requested === 'make' ? null : importedTradesTabNotice(platformLabel);
}
