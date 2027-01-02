import { newsRouteParams } from '../lib/newsLinks';
import { useValuationLens } from '../context/ValuationLensContext';
import { useKeyboardHeight } from '../lib/useKeyboardHeight';
import { closeOverlaysThen } from '../lib/afterOverlays';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import PressableScale from './PressableScale';
import {
  DeviceEventEmitter,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import AppText from './AppText';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureDetector } from 'react-native-gesture-handler';
import { Ionicons } from '@expo/vector-icons';
import Icon from './Icon';
import type { TabIconName } from '../lib/tabIcons';
import { haptic } from '../lib/haptic';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { StackActions } from '@react-navigation/routers';
import { useIsRestoring, useQuery, useQueryClient } from '@tanstack/react-query';

import AnimatedCard from './AnimatedCard';
import IconCircle from './IconCircle';
import ToneBadge from './ToneBadge';
import PlayerIdentityRow from './PlayerIdentityRow';
import { SheetModal, SheetScrollProvider, SheetScrollView, useSheetDismissGesture } from './SwipeDismissSheet';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import { currentLeagueContext, navigationRef, switchLeagueKeepingScreen } from '../navigation/navigationRef';
import { useUnreadAlerts } from '../lib/useUnreadAlerts';
import { api, type DashboardResponse, type RankedPlayer } from '../lib/api';
import { getLastLeague, setLastLeague } from '../lib/lastLeague';
import { isEspnLeagueId, leagueRecapAvailable } from '../lib/leaguePlatform';
import { pageTopicColor } from '../lib/destinationAccent';
import { queryKeys } from '../lib/queryKeys';
import { TERMS } from '../lib/terms';
import { navSheetNoLeagueNote, NAV_SHEET_SEARCH_FAILED, NAV_SHEET_TITLE, navSheetGroups, navSheetNoMatch, navSheetSearchCopy } from '../lib/navSheet';
import { HOME_SUBTITLE, navPage, navPagesIn, type NavCatalogPage } from '../lib/navCatalog';
import { ROUTE_BY_PAGE, searchOrbDestinations, type OrbSearchHit } from '../lib/orbTabs';
import { getSeenTradeIdeaCount } from '../lib/tradeHubSeen';
import { dashboardTradeIdeaCount, tradeIdeaDot } from '../lib/tradeIdeaDot';
import { useSavedLeagues, type SavedLeagueRow } from '../lib/useSavedLeagues';
import { decideOrbOpen } from '../lib/orbOpen';
import { useNoLeaguePrompt } from '../lib/noLeaguePrompt';
import { showProMarkers } from '../lib/plan';
import { PRO, getEntitlementTier, isAtLeast } from '../lib/revenuecat';
import { openStoreSubscriptionSettings } from '../lib/storeSubscriptions';

import { PLAYER_SEARCH_MAX_RESULTS, PLAYER_SEARCH_MIN_CHARS, useLeaguePlayerSearchState } from '../lib/leaguePlayerSearch';
import { OPEN_ORB_MENU_EVENT, OPEN_ORB_SEARCH_EVENT, type OrbMenuRow } from '../lib/orbEvents';
import { useAuth } from '../context/AuthContext';
import { placeForRoute, placeMenuRows, type RouteTarget } from '../lib/placeRoutes';
import { useSimSwitches } from '../lib/useSimSwitches';
import { isFounderSession } from '../lib/founderAnalytics';
import { useThemeMode } from '../context/ThemeModeContext';
import { motion, radii, shadows, spacing, type ThemeColors, FS } from '../theme';
import { SkeletonText } from './Skeleton';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

interface Destination {
  label: string;
  route: string;
  icon: IconName;
  /** Custom registry glyph (lib/tabIcons.ts) that wins over icon. */
  tab?: TabIconName;
  needsLeague?: boolean;
  // The destination's semantic accent, from the one map shared with web's nav,
  // sidebar and feature catalog (lib/destinationAccent.ts -> modules/
  // destination_accents.py), never hand-picked per row. Drives both the
  // icon-circle tint AND the row's left rail (see NavRow) — one value, two
  // places it shows up.
  color: string;
  // One-line "what's here" — real interface copy describing the actual
  // screen, not a data claim. "Matchup" deliberately says "comparison," not
  // "projections": this app has no weekly points-projection data source.
  subtitle: string;
  /** Paid destination: shows a gold PRO tag to anyone not on Pro, so the lock
   * is visible before the tap (UX audit 2026-11-03, 4.2). */
  pro?: boolean;
  /** The nav-catalog page key (lib/navCatalog.ts) when the row is a catalog page. */
  pageKey?: string;
  /** Route params of a Fantasy Sim row (the league's id); a catalog row has none. */
  params?: Record<string, unknown>;
}

/** The Fantasy Sim group's icons (the same ones a real league uses for the same page where there is one). */
export const SIM_ROW_ICON: Record<string, IconName> = {
  sim: 'game-controller-outline',
  home: 'home-outline',
  leagues: 'trophy-outline',
  daily: 'calendar-outline',
  gauntlet: 'ribbon-outline',
  team: 'people-outline',
  players: 'people-outline',
  trades: 'shuffle-outline',
  league: 'list-outline',
  chat: 'chatbubbles-outline',
};

function simDestinations(colors: ThemeColors, rows: { key: string; label: string; target: RouteTarget }[]): Destination[] {
  return rows.map((row) => ({
    label: row.label,
    route: row.target.name,
    params: row.target.params,
    icon: SIM_ROW_ICON[row.key] ?? 'game-controller-outline',
    color: colors.accent,
    subtitle: '',
  }));
}

// One icon per catalog page (the pages themselves, their order, labels,
// subtitles, Pro flags and group come from lib/navCatalog.ts, the list shared
// byte-for-byte with web; the route per page is in lib/orbTabs.ts).
export const ICON_BY_PAGE: Record<string, IconName> = {
  dashboard: 'home-outline',
  'my-team': 'shirt-outline',
  matchup: 'american-football-outline',
  waivers: 'swap-horizontal-outline',
  'league-rankings': 'podium-outline',
  players: 'people-outline',
  'trade-hub': 'shuffle-outline',
  'gm-plan': 'map-outline',
  'draft-center': 'albums-outline',
  games: 'game-controller-outline',
  commissioner: 'shield-checkmark-outline',
  'gm-game': 'game-controller-outline',
  news: 'globe-outline',
  community: 'people-circle-outline',
};

// Pages whose icon is a custom registry glyph rather than an Ionicons name.
export const TAB_BY_PAGE: Record<string, TabIconName | undefined> = { 'gm-game': 'fantasySim' };

function destinationFor(colors: ThemeColors, page: NavCatalogPage): Destination {
  return {
    label: page.label,
    route: ROUTE_BY_PAGE[page.key],
    icon: ICON_BY_PAGE[page.key],
    tab: TAB_BY_PAGE[page.key],
    needsLeague: page.leagueScoped,
    // One topic colour per page (lib/topicColors.ts), the same one the side menu and the page's own icons wear.
    color: pageTopicColor(colors, page.key),
    subtitle: page.subtitle,
    pro: page.pro,
    pageKey: page.key,
  };
}

function coreLeagueDestinations(colors: ThemeColors): Destination[] {
  return navPagesIn('core').map((page) => destinationFor(colors, page));
}

function gmToolsDestinations(colors: ThemeColors): Destination[] {
  return navPagesIn('tools').map((page) => destinationFor(colors, page));
}

// Not a stack route: the Premium row's subscriber variant opens the store's
// subscription settings instead (see `go`).
const MANAGE_SUBSCRIPTION_ROUTE = '__manage_subscription__';

function generalDestinations(colors: ThemeColors): Destination[] {
  return [
    // Moves, NFL games and your players across every league.
    { label: 'Moves', route: 'Moves', icon: 'list-outline', tab: 'moves', color: colors.accent, subtitle: 'The best moves across every league' },
    { label: 'NFL games', route: 'NflGames', icon: 'american-football-outline', tab: 'nflGames', color: colors.accent, subtitle: "This week's scores and key players" },
    { label: 'Your players', route: 'YourPlayers', icon: 'people-outline', color: colors.accent, subtitle: 'Your players across leagues' },
    // The league switcher; Account (below) owns settings.
    { label: TERMS.yourLeagues, route: 'Home', icon: 'layers-outline', color: colors.accent, subtitle: HOME_SUBTITLE },
    destinationFor(colors, navPage('gm-game')),
    destinationFor(colors, navPage('news')),
    destinationFor(colors, navPage('community')),
  ];
}

/** The Getting started group (lib/navSheet.ts): what FantasyDesk can do, and the short guide to a first league. Same words as the website. */
function startDestinations(colors: ThemeColors): Destination[] {
  return [
    { label: 'Features', route: 'Features', icon: 'information-circle-outline', color: colors.accent, subtitle: 'What FantasyDesk can do' },
    { label: 'First league guide', route: 'FirstLeagueGuide', icon: 'book-outline', color: colors.accent, subtitle: 'A short guide to your first league' },
  ];
}

/** The Account group (lib/navSheet.ts): Pro / Manage subscription, Account, and (founder sessions only) Founder Analytics. */
function accountDestinations(colors: ThemeColors, storeSubscriber = false, founder = false): Destination[] {
  return [
    storeSubscriber
      ? {
          label: 'Manage subscription',
          route: MANAGE_SUBSCRIPTION_ROUTE,
          icon: 'star-outline',
          color: colors.premium,
          subtitle: 'Change or cancel your plan',
        }
      : {
          label: 'Pro',
          route: 'Paywall',
          icon: 'star-outline',
          color: colors.premium,
          subtitle: 'Unlock the full FantasyDesk experience',
        },
    {
      label: 'Account',
      route: 'More',
      icon: 'person-circle-outline',
      color: colors.textSecondary,
      subtitle: 'Settings, legal, and support',
    },
    ...(founder
      ? [
          {
            label: 'Founder Analytics',
            route: 'FounderAnalytics',
            icon: 'stats-chart-outline' as IconName,
            color: colors.violet,
            subtitle: 'Internal product usage (founder accounts only)',
          },
        ]
      : []),
  ];
}

/** `storeSubscriber`: an active App Store / Play subscription per RevenueCat (tap-depth audit #10) gets "Manage subscription" -> the store settings instead of a Paywall they've already bought through. */
function navGroups(colors: ThemeColors, leagueName: string | null, storeSubscriber: boolean, founder: boolean, sim: { label: string; rows: Destination[] } | null = null) {
  return navSheetGroups<Destination>({
    leagueName,
    // Inside the Fantasy Sim the sheet leads with the Sim's own group and never lists a real league's pages.
    place: sim ? { title: sim.label, rows: sim.rows } : null,
    core: coreLeagueDestinations(colors),
    tools: gmToolsDestinations(colors),
    general: sim ? generalDestinations(colors).filter((d) => d.pageKey !== 'gm-game') : generalDestinations(colors),
    start: startDestinations(colors),
    account: accountDestinations(colors, storeSubscriber, founder),
  });
}

const CLOSE_MS = 260;

/**
 * THE app menu: one destination sheet, opened by the header's one menu button (LeagueHeaderMenu on league pages,
 * MenuHeaderButton elsewhere) or the Today search icon. Rendered once, globally. There is no floating button any more.
 * The opening page may hand it its own rows ("This league": Value view, Team direction, Alerts), shown first.
 * Pages with no league of their own use the last league opened, so every league page is in the menu everywhere.
 */
/** Icon-in-colored-circle treatment (pulled from the FGL design reference
 * sheet) instead of a bare icon — in a 14-row destination list, a soft
 * colored backdrop per icon reads as a scannable landmark, not just a
 * decoration next to the label. */
function DestIcon({ name, tab, color, current }: { name: IconName; tab?: TabIconName; color: string; current: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return <IconCircle name={name} tab={tab} color={current ? colors.accent : color} iconSize={17} style={styles.destIconCircle} />;
}

/**
 * Canonical navigation-row component (coridian_'s "ONE canonical
 * navigation-row" ask) — every destination in every group renders through
 * this.
 *
 * Left rail: restored per coridian_'s "make it closer to the concept pics"
 * (2026-09-24), after an *earlier* pass had removed it entirely for
 * looking like "the rainbow" in the real 19-destination list. Rather than
 * re-litigate that by reintroducing a brand-new hue per row, the rail
 * reuses the exact same `destination.color` that already tints the icon
 * circle today — no new color is added to the sheet, the existing
 * category color (accent/success/premium/violet/danger/textSecondary,
 * five-ish hues shared across many rows, not nineteen distinct ones) just
 * now also shows up as a thin 3pt edge instead of only the icon backdrop.
 * Kept deliberately thin (not a thick block) so it reads as a scannable
 * category marker, not a loud stripe. `isCurrent` overrides to the single
 * accent color exactly like `DestIcon` already does for the icon itself —
 * the active-row treatment stays one consistent language, it just now
 * paints the rail too instead of only the background tint.
 */
function NavRow({
  destination,
  isCurrent,
  unreadCount,
  hasNew,
  showPro,
  onPress,
}: {
  destination: Destination;
  isCurrent: boolean;
  unreadCount?: number;
  /** A plain "something changed here" glyph next to the title — for a
   * destination with real new content but no natural count to show (a
   * ready recap, new trade ideas), as opposed to `unreadCount`'s numeric
   * badge (Alerts' actual unread article count). Optional prop on the
   * shared row, never hardcoded to a specific route inside NavRow itself. */
  hasNew?: boolean;
  /** Show the gold PRO tag on a paid destination (Free plan only). */
  showPro?: boolean;
  onPress: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <PressableScale
      style={[
        styles.destRow,
        { borderLeftColor: isCurrent ? colors.accent : destination.color },
        isCurrent && styles.destRowCurrent,
      ]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={destination.label}
      accessibilityHint={destination.subtitle}
      // Selected state is announced through this, not just the cyan tint —
      // the visible "CURRENT" text label below carries the same information
      // for sighted users too, so it's never color-only either way.
      accessibilityState={{ selected: isCurrent }}
    >
      <DestIcon name={destination.icon} tab={destination.tab} color={destination.color} current={isCurrent} />
      <View style={styles.destTextGroup}>
        <View style={styles.destTitleRow}>
          <AppText style={[styles.destText, isCurrent && styles.destTextCurrent]} numberOfLines={1}>
            {destination.label}
          </AppText>
          {hasNew ? <View style={[styles.newDot, { backgroundColor: destination.color }]} /> : null}
          {showPro && destination.pro ? <ToneBadge label="Pro" color={colors.premium} size="xs" /> : null}
        </View>
        <AppText style={styles.destSubtitle}>
          {destination.subtitle}
        </AppText>
      </View>
      {unreadCount && !isCurrent ? (
        <View style={styles.unreadCountBadge}>
          <AppText style={styles.unreadCountBadgeText}>{unreadCount > 9 ? '9+' : unreadCount}</AppText>
        </View>
      ) : null}
      {isCurrent ? (
        <AppText style={styles.destCurrentBadge}>Current</AppText>
      ) : (
        <Icon name="chevron-right" size="sm" color={colors.textTertiary} />
      )}
    </PressableScale>
  );
}

/**
 * Compact section-label group wrapper (coridian_'s "navigation-section
 * component" ask) — one implementation instead of the three copy-pasted
 * `<AppText style={styles.sectionLabel}>` blocks the sheet used to have for
 * League/Switch League/General. Deliberately not SectionHeading (the
 * Dashboard-promoted shared component): SectionHeading pairs an icon with a
 * larger Title Case label to introduce a group of *cards*, which is a
 * different visual job than this sheet's compact all-caps list-group label
 * — forcing SectionHeading in here would fight coridian_'s "compact
 * section-label groups... not large cards" instruction, not satisfy it.
 */
function NavSection({ label, children }: { label: string; children: React.ReactNode }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View>
      <AppText style={styles.sectionLabel} numberOfLines={1}>
        {label}
      </AppText>
      {children}
    </View>
  );
}

/**
 * League-context module (coridian_'s original "league-switcher module" ask).
 *
 * Restructured (2026-09-24) to match the concept mockup's "Switch League"
 * section: the mockup shows every saved league as a plain radio row
 * directly in the main list, under a normal all-caps section label — never
 * a separate collapsed card with its own expand/collapse chevron. That
 * collapse/expand mechanic was this component's own earlier invention, not
 * something either the original ask or the concept actually called for, so
 * dropping it in favor of the concept's always-visible list is a pure UI
 * simplification, not a logic change: `onSwitch` below is still exactly
 * GmOrb's `switchToLeague`, unchanged.
 *
 * When there's nothing to switch between (0 or 1 saved leagues), this still
 * renders the original non-interactive current-league card instead of a
 * radio list — the concept mockup never shows that case, so that path is
 * untouched rather than guessed at.
 */
function LeagueSwitcher({
  league,
  savedLeagues,
  onSwitch,
}: {
  league: { leagueId: string; leagueName: string } | null;
  savedLeagues: SavedLeagueRow[];
  onSwitch: (row: SavedLeagueRow) => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const hasAlternates = savedLeagues.length > 1;

  if (!hasAlternates) {
    const title = league?.leagueName || 'Select a league';
    return (
      <View style={styles.leagueModule}>
        <AnimatedCard style={styles.leagueBar} disabled accessibilityLabel={title}>
          <View style={styles.leagueBarRow}>
            <IconCircle name="trophy-outline" color={colors.accent} size={30} iconSize={15} />
            <View style={styles.leagueBarText}>
              <AppText style={styles.leagueBarTitle} numberOfLines={1}>
                {title}
              </AppText>
              <AppText style={styles.leagueBarCaption}>Current league</AppText>
            </View>
          </View>
        </AnimatedCard>
      </View>
    );
  }

  return (
    <NavSection label="Switch League">
      {savedLeagues.map((row) => {
        // Never collapsed by name — every real saved_leagues row (keyed
        // by its own `id`/`league_id`) gets its own entry here even when
        // two leagues share a display name; only `league_id` decides
        // which one is "current."
        const active = row.league_id === league?.leagueId;
        return (
          <PressableScale
            key={row.id}
            style={styles.leagueAltRow}
            onPress={() => onSwitch(row)}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
            accessibilityLabel={row.league_name || row.league_id}
          >
            <Ionicons
              name={active ? 'radio-button-on' : 'radio-button-off'}
              size={18}
              color={active ? colors.accent : colors.textTertiary}
              style={styles.leagueAltRowIcon}
            />
            <AppText style={[styles.leagueAltRowText, active && styles.leagueAltRowTextActive]} numberOfLines={1}>
              {row.league_name || row.league_id}
            </AppText>
          </PressableScale>
        );
      })}
    </NavSection>
  );
}

export default function GmOrb() {
  const { openPlayer: openQuickView } = usePlayerQuickView();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [visible, setVisible] = useState(false);
  const keyboardHeight = useKeyboardHeight(visible);
  const windowHeight = useWindowDimensions().height;
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [storeSubscriber, setStoreSubscriber] = useState(false);
  // UX gate only; GET /v1/founder/analytics enforces founder_ops server-side.
  const founder = isFounderSession(useAuth().session);
  // This used to clamp bottom to a 100pt ceiling, on the theory that a
  // reported "orb sits mid-screen" bug meant some device was inflating the
  // inset. Measured rawInsets.bottom on a real iPhone (34), an iOS simulator
  // (34), and an Android emulator (48) — never inflated. The actual bug was
  // content sliding underneath a correctly-positioned orb (see
  // useOrbClearance in lib/orbLayout.ts), and coridian_ confirmed that was
  // the same bug from the very first report, not a second one — so the
  // clamp was removed rather than kept "just in case." Left in place, it was
  // a latent bug of its own: the first device with a legitimately larger
  // inset than 100 would get its orb quietly pulled toward the edge.
  const rawInsets = useSafeAreaInsets();
  const insets = { ...rawInsets, bottom: Math.max(rawInsets.bottom, 0) };
  const [fallbackLeague, setFallbackLeague] = useState<{ leagueId: string; leagueName: string } | null>(null);
  const [pageRows, setPageRows] = useState<OrbMenuRow[]>([]);
  // One way to switch league: the page's own "Switch league or add one" row when it gave one, else the inline list (never both).
  const hasSwitchRow = pageRows.some((r) => r.key === 'switch');
  const currentRoute = open && navigationRef.isReady() ? navigationRef.getCurrentRoute() : undefined;
  const currentRouteName = currentRoute?.name;
  // Where you are (lib/headerPlace.ts): in the Fantasy Sim the sheet shows the Sim's group, not the last real league's pages.
  const place = currentRoute ? placeForRoute(currentRoute.name, currentRoute.params) : null;
  const inSim = place?.kind === 'simHome' || place?.kind === 'solo' || place?.kind === 'simLeague';
  const simSwitches = useSimSwitches(place, open);
  const simMenu = place && inSim ? placeMenuRows(place, simSwitches) : null;
  const simGroup = simMenu ? { label: simMenu.label, rows: simDestinations(colors, simMenu.rows) } : null;
  const league = open && !inSim ? currentLeagueContext() ?? fallbackLeague : null;
  // The page's own rows ("This league") wear the page's topic colour; a page with no topic keeps them neutral.
  const currentPageKey = currentRouteName ? Object.keys(ROUTE_BY_PAGE).find((key) => ROUTE_BY_PAGE[key] === currentRouteName) : undefined;
  const pageRowColor = currentPageKey ? pageTopicColor(colors, currentPageKey) : colors.textSecondary;
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isRestoring = useIsRestoring();
  // Shares its cache entry with Dashboard/Alerts/LeagueDetail/RecapScreen's
  // own recap fetches (queryKeys.recap) — opening the sheet for a league
  // those screens already visited this session reads the warm cache
  // instead of hitting the recap endpoint again.
  const recapQuery = useQuery({
    queryKey: queryKeys.recap(league?.leagueId ?? ''),
    queryFn: () => api.getLeagueRecap(league!.leagueId),
    // ESPN leagues have no recap/alerts/Trade Hub yet (lib/leaguePlatform.ts);
    // the API would refuse these, so don't ask.
    enabled: !isRestoring && open && Boolean(league?.leagueId) && leagueRecapAvailable(league?.leagueId),
  });
  const recapReady = Boolean(recapQuery.data?.recap && !recapQuery.data.recap.incomplete);
  // Plan for the gold PRO tags: only a confirmed Free plan shows them (an
  // unreadable plan shows none rather than a wrong one).
  const planQuery = useQuery({
    queryKey: queryKeys.mePlan(),
    queryFn: () => api.getMe(),
    enabled: !isRestoring && open,
    staleTime: 5 * 60 * 1000,
  });
  const showProTags =
    showProMarkers(planQuery.data?.user, storeSubscriber);

  // Lightweight destination search — substring match against label +
  // subtitle across the same three static destination lists the
  // categorized sections below already render through NavRow, nothing
  // computed server-side or fuzzy-matched. League/GM Tools destinations are
  // only searchable while a league is open, matching the categorized view
  // below (which hides those two groups entirely without one) — a league-
  // gated destination would otherwise appear in results but silently no-op
  // on tap (see `go()`).
  const searchableDestinations = useMemo(
    () => navGroups(colors, league ? league.leagueName || '' : null, storeSubscriber, founder, simGroup).flatMap((group) => group.rows),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- simGroup is rebuilt from `simMenu` each render; its rows only change with the place or the switches
    [colors, league, storeSubscriber, founder, simMenu],
  );
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const searchResults = useMemo(() => {
    if (!normalizedQuery) return [];
    // Page rows plus each page's tabs ("Draft > Scouting"); see lib/orbTabs.ts.
    return searchOrbDestinations(searchableDestinations, normalizedQuery);
  }, [searchableDestinations, normalizedQuery]);

  // Player names too (tap-depth audit #3): searched server-side over the WHOLE
  // league pool (not the top-300 window) once someone has typed a real query
  // with the sheet open and a league selected. Tapping a match opens that
  // player's detail screen.
  // The league's own valuation lens (never a guessed Dynasty): name search and the Trade Hub "new ideas" count read with it.
  const { lens: orbLens, lensReady: orbLensReady } = useValuationLens(league?.leagueId ?? '');
  const playerSearchEnabled =
    !isRestoring && open && orbLensReady && Boolean(league?.leagueId) && normalizedQuery.length >= PLAYER_SEARCH_MIN_CHARS;
  const playerSearch = useLeaguePlayerSearchState(playerSearchEnabled ? (league?.leagueId ?? '') : '', orbLens, searchQuery);
  const playerResults = useMemo(
    () => (playerSearchEnabled ? playerSearch.players.slice(0, PLAYER_SEARCH_MAX_RESULTS) : []),
    [playerSearchEnabled, playerSearch.players],
  );

  const sheetY = useSharedValue(400);
  const backdropOpacity = useSharedValue(0);

  // RevenueCat caches customer info, so this is cheap per open; any failure
  // just keeps the plain Premium row.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    getEntitlementTier()
      .then((tier) => {
        if (!cancelled) setStoreSubscriber(isAtLeast(tier, PRO));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open]);

  // The orb menu opens on what is already known: the saved leagues are one shared read (lib/useSavedLeagues.ts, re-read only when a
  // minute old), the unread count is a cached read of the newest alerts (same freshness), and the Trade Hub dot is worked out from
  // the Today read already in the cache, so opening the menu starts no heavy read (it used to fire the trade-idea read every time).
  const { leagues: savedLeagues } = useSavedLeagues({ enabled: open });
  const promptNoLeague = useNoLeaguePrompt();
  const alertsLeagueId = league?.leagueId ?? '';
  const unreadAlertCount = useUnreadAlerts(alertsLeagueId, open);

  // Trade Hub glyph: no server-side "new idea" concept exists (see lib/tradeHubSeen.ts), so this is "does the live idea count (the
  // Today read in the cache, lib/tradeIdeaDot.ts) exceed what this device last actually viewed on the Trade Hub screen". No cached
  // Today read means no glyph, never a read made just to light it.
  const queryClient = useQueryClient();
  const [tradeHubHasNew, setTradeHubHasNew] = useState(false);
  useEffect(() => {
    if (!open || !league || !orbLensReady || isEspnLeagueId(league.leagueId)) {
      setTradeHubHasNew(false);
      return;
    }
    let cancelled = false;
    const live = dashboardTradeIdeaCount(queryClient.getQueryData<DashboardResponse>(queryKeys.dashboard(league.leagueId, orbLens)));
    void getSeenTradeIdeaCount(league.leagueId).then((seen) => {
      if (!cancelled) setTradeHubHasNew(tradeIdeaDot(live, seen));
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `league` is a fresh object literal from currentLeagueContext()
    // every render (not memoized); only leagueId actually matters.
  }, [open, league?.leagueId, orbLens, orbLensReady]);

  const searchInputRef = useRef<TextInput>(null);
  const focusSearchOnOpen = useRef(false);
  const openSheetRef = useRef<() => void>(() => {});
  useEffect(() => {
    const subscription = DeviceEventEmitter.addListener(OPEN_ORB_SEARCH_EVENT, () => {
      focusSearchOnOpen.current = true;
      setPageRows([]);
      openSheetRef.current();
    });
    const menuSubscription = DeviceEventEmitter.addListener(OPEN_ORB_MENU_EVENT, (rows?: OrbMenuRow[]) => {
      setPageRows(Array.isArray(rows) ? rows : []);
      openSheetRef.current();
    });
    return () => {
      subscription.remove();
      menuSubscription.remove();
    };
  }, []);
  useEffect(() => {
    if (visible && focusSearchOnOpen.current) {
      focusSearchOnOpen.current = false;
      const timer = setTimeout(() => searchInputRef.current?.focus(), 350);
      return () => clearTimeout(timer);
    }
  }, [visible]);

  const openSheet = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    haptic('tap');
    void getLastLeague().then(setFallbackLeague);
    setSearchQuery('');
    setVisible(true);
    setOpen(true);
    sheetY.value = withSpring(0, motion.sheetSpring);
    backdropOpacity.value = withTiming(0.6, { duration: 220 });
  };

  openSheetRef.current = openSheet;

  const closeSheet = () => {
    setOpen(false);
    sheetY.value = withTiming(400, { duration: CLOSE_MS });
    backdropOpacity.value = withTiming(0, { duration: 200 });
    // A second close (swipe then tap, row then backdrop) must not leave the first timer to hide a sheet that was reopened.
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setVisible(false), CLOSE_MS);
  };

  const go = (destination: Destination, tabParams?: Record<string, string>) => {
    if (destination.route === MANAGE_SUBSCRIPTION_ROUTE) {
      closeSheet();
      openStoreSubscriptionSettings();
      return;
    }
    // Close the menu and navigate only once its native dismissal is over (closeOverlaysThen): closing and changing the page in the
    // same tick is what froze touches on iOS before. The guard in lib/afterOverlays.ts navigates anyway if it never reports.
    closeSheet();
    closeOverlaysThen(() => navigateTo(destination, tabParams));
  };

  const navigateTo = (destination: Destination, tabParams?: Record<string, string>) => {
    if (!navigationRef.isReady()) return;
    // The orb is the app's only cross-section navigation affordance, so a
    // session hops between the same hub screens repeatedly (Home -> Waivers
    // -> TradeHub -> MyTeam -> Waivers -> ...). Plain `navigate()` in
    // React Navigation 7 only reuses an existing screen instance when it's
    // already the current route; otherwise it pushes a new one, so the back
    // stack would grow without bound. `popTo` pops back to an existing
    // instance of the destination if one is already on the stack, or
    // replaces the current screen with it if not - the stack never grows
    // past one screen per orb hop.
    if (destination.params) {
      navigationRef.dispatch(StackActions.popTo(destination.route, destination.params));
      return;
    }
    if (!destination.needsLeague) {
      // News is account-wide but still keeps the league in context: it opens on My League (or the NFL tab, if picked) for that league.
      if (destination.route === 'News' && league) {
        const picked = tabParams?.initialTab === 'nfl' || tabParams?.initialTab === 'league' ? tabParams.initialTab : undefined;
        navigationRef.dispatch(StackActions.popTo('News', { ...tabParams, ...newsRouteParams(league, picked) }));
        return;
      }
      navigationRef.dispatch(StackActions.popTo(destination.route));
      return;
    }
    // No league in view: the last one used, else a saved one this page can open for; with none, say so and lead to Add league
    // (sending it to Home did nothing when Home was already open).
    const decision = decideOrbOpen({ route: destination.route, needsLeague: true, league, savedLeagues });
    if (decision.kind === 'prompt') {
      promptNoLeague(destination.label, decision.otherSitesOnly);
      return;
    }
    const target = decision.league;
    if (!target) return;
    navigationRef.dispatch(StackActions.popTo(destination.route, tabParams ? { ...target, ...tabParams } : target));
  };

  // A search hit is the page or one of its tabs; a tab hit is a row of its
  // own (own label/subtitle/Pro flag, maybe its own route) opening that tab.
  const goToHit = (hit: OrbSearchHit<Destination>) =>
    go({ ...hit.destination, route: hit.route, needsLeague: hit.needsLeague }, hit.params);

  // A page's own row opens a picker (a sheet of its own): iOS will not present it while this one is still closing, so it waits a beat.
  const runPageRow = (row: OrbMenuRow) => {
    closeSheet();
    closeOverlaysThen(row.onPress);
  };

  const openPlayer = (player: RankedPlayer) => {
    closeSheet();
    if (!league) return;
    const from = { leagueId: league.leagueId, leagueName: league.leagueName, sourceLabel: 'GM search' };
    // The player sheet is another overlay: it waits for this menu's dismissal instead of racing it.
    closeOverlaysThen(() => openQuickView(player, from));
  };

  const switchToLeague = (row: SavedLeagueRow) => {
    closeSheet();
    const target = { leagueId: row.league_id, leagueName: row.league_name || 'League' };
    const from = league?.leagueId;
    // Same as every other row: change the page only once the menu's native dismissal is over.
    closeOverlaysThen(() => {
      void setLastLeague(target);
      switchLeagueKeepingScreen(target, from);
    });
  };

  const backdropAnimatedStyle = useAnimatedStyle(() => ({ opacity: backdropOpacity.value }));
  const sheetAnimatedStyle = useAnimatedStyle(() => ({ transform: [{ translateY: sheetY.value }] }));
  // Swipe down to close (the shared pop-up gesture, SwipeDismissSheet.tsx).
  // It drives the sheet's own sheetY, and on release past the threshold
  // closeSheet's existing animation finishes the close from where the
  // finger let go. Tapping the handle or backdrop still closes it too.
  const sheetHeight = useSharedValue(400);
  const { gesture: sheetSwipeGesture, scrollContext: sheetScrollContext } = useSheetDismissGesture({
    translateY: sheetY,
    sheetHeight,
    onDismiss: closeSheet,
    enabled: open,
    slideOut: false,
  });

  return (
    <>
      <SheetModal visible={visible} transparent animationType="none" onRequestClose={closeSheet}>
        {/* Tap-outside only: the sheet has its own "Close menu" button, and an accessible wrapper would be a nameless element. */}
        <Pressable style={StyleSheet.absoluteFill} onPress={closeSheet} accessible={false}>
          <Animated.View style={[styles.backdrop, backdropAnimatedStyle]} />
        </Pressable>
        <SheetScrollProvider value={sheetScrollContext}>
        <GestureDetector gesture={sheetSwipeGesture}>
        <Animated.View
          style={[
            styles.sheet,
            keyboardHeight > 0 ? { bottom: keyboardHeight, paddingBottom: spacing.lg, maxHeight: windowHeight - keyboardHeight - insets.top - spacing.xl } : { paddingBottom: insets.bottom + spacing.lg },
            sheetAnimatedStyle,
          ]}
          onLayout={(event) => {
            sheetHeight.value = event.nativeEvent.layout.height;
          }}
        >
          <Pressable
            style={styles.sheetHandleRow}
            onPress={closeSheet}
            hitSlop={{ top: 12, bottom: 12 }}
            accessibilityRole="button"
            accessibilityLabel="Close menu"
          >
            <View style={styles.sheetHandle} />
          </Pressable>
          <AppText style={styles.sheetKicker}>FantasyDesk</AppText>
          <AppText style={styles.sheetTitle}>{NAV_SHEET_TITLE}</AppText>

          <TextInput
            ref={searchInputRef}
            style={styles.searchInput}
            placeholder={navSheetSearchCopy(Boolean(league)).placeholder}
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCapitalize="none"
            autoCorrect={false}
            placeholderTextColor={colors.textTertiary}
            accessibilityLabel={navSheetSearchCopy(Boolean(league)).label}
          />

          <SheetScrollView contentContainerStyle={styles.sheetContent} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {normalizedQuery ? (
              // A query flattens the categorized League/GM Tools/General
              // groups into one plain match list — same NavRow, same
              // unreadCount/hasNew badges, just no section labels since
              // results can span every group at once.
              searchResults.length > 0 || playerResults.length > 0 ? (
                <>
                {searchResults.map((hit) => (
                  <NavRow
                    key={hit.key}
                    destination={{ ...hit.destination, label: hit.label, subtitle: hit.subtitle, pro: hit.pro }}
                    isCurrent={!hit.tab && hit.route === currentRouteName}
                    showPro={showProTags}
                    unreadCount={hit.route === 'Dashboard' && (!hit.tab || hit.tab.label === 'Alerts') ? unreadAlertCount : undefined}
                    hasNew={
                      hit.tab
                        ? hit.route === 'News' && hit.tab.label === 'My League' && recapReady
                        : hit.route === 'Trades'
                          ? tradeHubHasNew
                          : hit.route === 'News'
                            ? recapReady
                            : false
                    }
                    onPress={() => goToHit(hit)}
                  />
                ))}
                {playerResults.length > 0 ? (
                  <NavSection label="Players">
                    {playerResults.map((player) => (
                      <PlayerIdentityRow
                        key={player.player_id}
                        playerId={player.player_id}
                        name={player.name}
                        position={player.position}
                        team={player.team}
                        tier={player.tier}
                        overallRating={player.overall_rating}
                        onPress={() => openPlayer(player)}
                      />
                    ))}
                  </NavSection>
                ) : null}
                </>
              ) : playerSearchEnabled && playerSearch.pending ? (
                <SkeletonText label="players" lines={2} />
              ) : playerSearchEnabled && playerSearch.failed ? (
                <AppText style={styles.sectionNote} accessibilityRole="alert">{NAV_SHEET_SEARCH_FAILED}</AppText>
              ) : (
                <AppText style={styles.sectionNote}>
                  {navSheetNoMatch(Boolean(league), searchQuery)}
                </AppText>
              )
            ) : (
              <>
                {navSheetNoLeagueNote(Boolean(league), inSim) ? <AppText style={styles.sectionNote}>{navSheetNoLeagueNote(Boolean(league), inSim)}</AppText> : null}
                {pageRows.length > 0 ? (
                  <NavSection label="This league">
                    {pageRows.map((row) => (
                      <NavRow
                        key={row.key}
                        destination={{ label: row.title, route: row.key, icon: row.iconName as IconName, color: pageRowColor, subtitle: row.value ?? '' }}
                        isCurrent={false}
                        onPress={() => runPageRow(row)}
                      />
                    ))}
                  </NavSection>
                ) : null}
                {navGroups(colors, league ? league.leagueName || '' : null, storeSubscriber, founder, simGroup).map((group) => (
                  <React.Fragment key={group.id}>
                    {/* Switch League trails GM Tools, ahead of General (concept sheet order). */}
                    {group.id === 'general' && !inSim && (league || savedLeagues.length > 1) && !hasSwitchRow ? (
                      <LeagueSwitcher league={league} savedLeagues={savedLeagues} onSwitch={switchToLeague} />
                    ) : null}
                    <NavSection label={group.title}>
                      {group.rows.map((destination) => (
                        <NavRow
                          key={destination.route}
                          destination={destination}
                          isCurrent={destination.route === currentRouteName && (!destination.params || destination.params.id === (currentRoute?.params as { id?: string } | undefined)?.id)}
                          unreadCount={destination.route === 'Dashboard' ? unreadAlertCount : undefined}
                          hasNew={destination.route === 'Trades' ? tradeHubHasNew : false}
                          showPro={showProTags}
                          onPress={() => go(destination)}
                        />
                      ))}
                    </NavSection>
                  </React.Fragment>
                ))}
              </>
            )}
          </SheetScrollView>
        </Animated.View>
        </GestureDetector>
        </SheetScrollProvider>
      </SheetModal>
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#000',
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.backgroundElevated,
    // radii.lg is 0 — a deliberate app-wide "hard edges" brand choice (see
    // theme.ts), not an oversight here. Every other sheet/modal in the app
    // (e.g. LeagueSwitcherHeaderButton's own switcher) shares this same
    // token, so keeping it — rather than giving this one sheet its own
    // rounded corners — is what actually reads as "premium and intentional"
    // instead of "pasted over": consistent with the rest of the app, not an
    // arbitrary one-off.
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    paddingTop: spacing.md,
    paddingHorizontal: spacing.xl,
    maxHeight: '78%',
    ...shadows.sheet,
  },
  sheetHandleRow: { alignItems: 'center', paddingTop: spacing.xs, paddingBottom: spacing.sm },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.borderStrong,
  },
  // flexShrink 0 on both: AppText shrinks by default, and inside this height-capped column that squashed the line boxes and cut the descenders ("go", "y").
  sheetKicker: {
    flexShrink: 0,
    lineHeight: FS.caption + 6,
    fontSize: FS.caption,
    fontWeight: '700',
    color: colors.accent,
    letterSpacing: 0.1,
  },
  sheetTitle: { flexShrink: 0, fontSize: FS.title, lineHeight: FS.title + 8, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.md },
  // Same searchInput treatment Players/Waivers already use (border + sm
  // radius + background-toned fill) — this sheet's background is
  // `backgroundElevated`, so the input itself still uses the app's base
  // `background` tone to read as a distinct field rather than disappearing
  // into the sheet.
  searchInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    fontSize: FS.body,
    backgroundColor: colors.background,
    color: colors.textPrimary,
    marginBottom: spacing.md,
  },
  sheetContent: { paddingBottom: spacing.md },
  sectionLabel: {
    fontSize: FS.caption,
    fontWeight: '700',
    color: colors.textSecondary,
    letterSpacing: 0.1,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  sectionNote: {
    fontSize: FS.label,
    color: colors.textSecondary,
    lineHeight: 18,
    marginTop: spacing.sm,
  },
  // Single-league context card (LeagueSwitcher's !hasAlternates branch) — a
  // distinct card-like surface, deliberately not styled like the plain
  // destRow/leagueAltRow rows. Unused (and no longer rendered) once there's
  // more than one saved league — see leagueAltRow below.
  // marginTop matches NavSection's sectionLabel spacing above it — this
  // card no longer sits first in the sheet (see the restructure note at its
  // call site), so it needs the same breathing room every other mid-list
  // group gets instead of relying on being first.
  leagueModule: { marginTop: spacing.md, marginBottom: spacing.md },
  leagueBar: { padding: spacing.md },
  leagueBarRow: { flexDirection: 'row', alignItems: 'center' },
  leagueBarText: { flex: 1, marginLeft: spacing.md, marginRight: spacing.sm },
  leagueBarTitle: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
  leagueBarCaption: { fontSize: FS.caption, color: colors.textTertiary, marginTop: 1 },
  // "Switch League" radio rows — styled as a plain NavSection list (per the
  // concept mockup: inline rows with a hairline divider, no surrounding
  // card/box) rather than the boxed dropdown list this used to sit inside.
  leagueAltRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  leagueAltRowIcon: { marginRight: spacing.md },
  leagueAltRowText: { fontSize: FS.body, fontWeight: '600', color: colors.textPrimary, flexShrink: 1 },
  leagueAltRowTextActive: { color: colors.accent },
  destRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    borderLeftWidth: 3, // the colour comes from the row (its destination, or the accent when current)
  },
  // The active-navigation treatment (coridian_'s "exactly one visual
  // language for active navigation") is still one thing — a background
  // tint — the rail is a second, independent signal (category, not
  // current-ness) that happens to also flip to accent when current so the
  // two never visually disagree.
  destRowCurrent: { backgroundColor: colors.accentMuted },
  destIconCircle: { marginRight: spacing.md },
  destTextGroup: { flex: 1 },
  destTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  newDot: { width: 6, height: 6, borderRadius: 3 },
  destText: { fontSize: FS.body, fontWeight: '600', color: colors.textPrimary },
  // accentOnTint: both of these render inside the `destRowCurrent` row,
  // whose background is accentMuted — plain `accent` falls under AA
  // contrast on light mode there (color-system audit, 2026-09-25).
  destTextCurrent: { color: colors.accentOnTint },
  destSubtitle: { fontSize: FS.caption, color: colors.textTertiary, marginTop: 1 },
  destCurrentBadge: { fontSize: FS.caption, fontWeight: '700', color: colors.accentOnTint },
  unreadCountBadge: {
    minWidth: 18,
    minHeight: 18,
    borderRadius: 9,
    paddingHorizontal: spacing.xs,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.xs,
  },
  unreadCountBadgeText: { fontSize: FS.caption, fontWeight: '700', color: colors.onAccent },
  });
}
