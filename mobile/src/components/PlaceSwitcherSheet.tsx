import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, TextInput, useWindowDimensions, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { StackActions } from '@react-navigation/routers';
import { useQuery } from '@tanstack/react-query';

import AppText from './AppText';
import ErrorState from './ErrorState';
import GlassCard from './GlassCard';
import { ICON_BY_PAGE, SIM_ROW_ICON, TAB_BY_PAGE } from './GmOrb';
import IconCircle from './IconCircle';
import ListRow from './ListRow';
import PlaceCrest from './PlaceCrest';
import PressableScale from './PressableScale';
import ProductCards from './ProductCards';
import SegmentedControl from './SegmentedControl';
import { Sheet } from './Sheet';
import ToneBadge from './ToneBadge';
import { LENS_LABELS } from './EvaluationLensHeaderButton';
import Icon from './Icon';
import { useAuth } from '../context/AuthContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { useValuationLens } from '../context/ValuationLensContext';
import { api } from '../lib/api';
import { closeOverlaysThen } from '../lib/afterOverlays';
import { pageTopicColor } from '../lib/destinationAccent';
import { isFounderSession } from '../lib/founderAnalytics';
import { MENU_COPY, acrossCells, buildDeskMenu, buildSimMenu, footProLabel, leagueCells, menuInHeading, menuShowAll, menuSideOf, playItems, productCards, simGridLeague, simLeagueCells, startCells, type MenuCell, type MenuSide } from '../lib/headerMenu.ts';
import { placeButton, socialPlaceParams, type Place } from '../lib/headerPlace.ts';
import { glanceCache } from '../lib/glanceStore';
import { standingsFromGlance } from '../lib/glanceStandings.ts';
import { newsRouteParams } from '../lib/newsLinks';
import { requestOrbSearch } from '../lib/orbEvents';
import { ROUTE_BY_PAGE } from '../lib/orbTabs';
import { isProOrNull, showProMarkers } from '../lib/plan';
import { type SavedLeagueLite, type SwitcherRow } from '../lib/placeSwitcher.ts';
import { placeMenuTarget } from '../lib/placeRoutes';
import { queryKeys } from '../lib/queryKeys';
import { PRO, getEntitlementTier, isAtLeast } from '../lib/revenuecat';
import { openStoreSubscriptionSettings } from '../lib/storeSubscriptions';
import { useSavedLeagues } from '../lib/useSavedLeagues';
import { useSimSwitches } from '../lib/useSimSwitches';
import { useSwitcherSources } from '../lib/useSwitcherSources';
import { KIT_MIN_TARGET } from '../lib/uiPrimitives';
import { navigationRef } from '../navigation/navigationRef';
import { goToPlace } from '../navigation/placeNavigation';
import { FS, radii, spacing, type ThemeColors } from '../theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Under this width a grid is four across, so a label never gets cut off. */
const NARROW_WIDTH = 360;

/**
 * THE header menu: the one menu the header button opens (rules and lists in lib/headerMenu.ts, web twin: components/PlaceSwitcher.tsx). A switch at
 * the top picks FantasyDesk or Fantasy Sim and opens on the side you are in.
 *   FantasyDesk: Your leagues (with Add a league), then All your leagues; inside a real league a grid of that league's pages; the grid of pages
 *   across your leagues; Getting started; the value view. Fantasy Sim: Play, Your Sim leagues (with Start or join a league), and inside a Sim league a
 *   grid of its pages. Both end with Account and Pro.
 * A check marks where you are, a dot marks a league that needs you. Search shows from 6 leagues; with more than 5 leagues the list shows the
 * current one and the next four behind "Show all". Each side says when its own read failed and offers Try again.
 *
 * It closes first and the page changes only once the sheet's native dismissal is over (closeOverlaysThen): doing both in the same tick is what
 * froze touches on iOS before. Closing it never changes the page; choosing a place is one navigation, one step back. The body is mounted only
 * while the sheet is open, so nothing is read before it opens.
 */
export default function PlaceSwitcherSheet({ open, onClose, place, onSearch }: { open: boolean; onClose: () => void; place: Place; /** A solo game searches its own players; every other page opens the one search. */ onSearch?: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title={MENU_COPY.title}>
      <MenuBody place={place} onClose={onClose} onSearch={onSearch} />
    </Sheet>
  );
}

function MenuBody({ place, onClose, onSearch }: { place: Place; onClose: () => void; onSearch?: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const narrow = useWindowDimensions().width < NARROW_WIDTH;
  const founder = isFounderSession(useAuth().session);
  const { leagues: savedLeagues, failed, refetch } = useSavedLeagues();
  const { sources, reload: reloadSim } = useSwitcherSources(true);
  const [side, setSide] = useState<MenuSide>(() => menuSideOf(place));
  // The Sim switches are read for the Sim side and for the Fantasy Sim card's line (Daily is named only when the server has it on).
  const simPlace: Place = menuSideOf(place) === 'sim' ? place : { kind: 'simHome', page: 'home' };
  const simSwitches = useSimSwitches(simPlace, true);
  const leagueId = place.kind === 'league' ? place.leagueId : '';
  const { lens, setLens } = useValuationLens(leagueId);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [sport, setSport] = useState<string | null>(null);
  const [storeSubscriber, setStoreSubscriber] = useState(false);
  const lensLabel = LENS_LABELS.find((o) => o.value === lens)?.label ?? 'Dynasty';
  // The plan for the gold Pro markers and the foot: a confirmed Free plan shows them, an unreadable one shows nothing.
  const planQuery = useQuery({ queryKey: queryKeys.mePlan(), queryFn: () => api.getMe(), staleTime: 5 * 60 * 1000 });
  useEffect(() => {
    let cancelled = false;
    getEntitlementTier()
      .then((tier) => {
        if (!cancelled) setStoreSubscriber(isAtLeast(tier, PRO));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  const showPro = showProMarkers(planQuery.data?.user, storeSubscriber);
  const isPro = storeSubscriber ? true : isProOrNull(planQuery.data?.user);
  const proLabel = footProLabel(isPro);

  const leaveThen = (task: () => void) => {
    onClose();
    closeOverlaysThen(task);
  };
  const to = (name: string, params?: Record<string, unknown>) => leaveThen(() => navigationRef.isReady() && navigationRef.dispatch(StackActions.popTo(name as never, params as never)));
  const lite: SavedLeagueLite[] = savedLeagues.map((r) => ({ league_id: r.league_id, league_name: r.league_name }));
  const currentLine = place.kind === 'league' ? placeButton(place, { lensLabel }).detail : null;
  // Record and place from the leagues glance already in memory (peek: no read of its own); without it the rows keep their old lines.
  const standings = useMemo(() => standingsFromGlance(glanceCache.peek()?.data), []);
  const input = { place, leagues: lite, sources, query, sport, currentLine, standings };
  const desk = buildDeskMenu({ ...input, expanded });
  const sim = buildSimMenu(input);
  const currentRoute = navigationRef.isReady() ? navigationRef.getCurrentRoute()?.name : undefined;

  const row = (r: SwitcherRow) => (
    <ListRow
      key={r.key}
      testID="place-row"
      avatar={<PlaceCrest crest={r.crest} name={r.title} />}
      title={r.title}
      subtitle={r.line ?? undefined}
      trailing={r.current ? <Icon name="check" size="md" color={colors.accent} /> : r.dot ? <View testID="place-dot" style={styles.dot} /> : undefined}
      chevron={false}
      accessibilityLabel={`${r.title}${r.line ? `, ${r.line}` : ''}${r.current ? ', you are here' : ''}${r.dot ? ', needs you' : ''}`}
      onPress={() => (r.current ? onClose() : leaveThen(() => goToPlace(r.place)))}
    />
  );

  /** One page cell: icon, short name, full spoken name, the gold Pro marker on Free. */
  const cellView = (c: MenuCell, icon: IconName, color: string, onPress: () => void, here = false, tab?: React.ComponentProps<typeof IconCircle>['tab']) => (
    <PressableScale
      key={c.key}
      testID="menu-grid-cell"
      style={[styles.cell, narrow ? styles.cellNarrow : null, here ? styles.cellHere : null]}
      onPress={here ? onClose : onPress}
      accessibilityRole="button"
      accessibilityLabel={`${c.name}${showPro && c.pro ? ', Pro' : ''}${here ? ', you are here' : ''}`}
      accessibilityState={{ selected: here }}
    >
      <IconCircle name={icon} tab={tab} color={here ? colors.accent : color} size={spacing.xxl} iconSize={spacing.xl} />
      <AppText style={[styles.cellLabel, here ? styles.cellLabelHere : null]}>{c.label}</AppText>
      {showPro && c.pro ? (
        <ToneBadge label="Pro" color={colors.premium} size="xs" />
      ) : null}
    </PressableScale>
  );
  const grid = (cells: React.ReactNode[], label: string) => (
    <View style={styles.grid} accessibilityLabel={label}>
      {cells}
    </View>
  );
  const heading = (text: string, action?: { label: string; onPress: () => void }) => (
    <View style={styles.headingRow}>
      <AppText style={styles.groupCaption} accessibilityRole="header">{text}</AppText>
      {action ? (
        <PressableScale style={styles.quietLink} onPress={action.onPress} accessibilityRole="link" accessibilityLabel={action.label}>
          <AppText style={styles.quietLinkText}>{action.label}</AppText>
        </PressableScale>
      ) : null}
    </View>
  );

  const leagueParams = place.kind === 'league' ? { leagueId: place.leagueId, leagueName: place.leagueName || 'League' } : null;
  const pageColor = (key: string) => pageTopicColor(colors, key);
  const leagueGrid = leagueParams
    ? leagueCells().map((c) => cellView(c, ICON_BY_PAGE[c.key] as IconName, pageColor(c.key), () => to(ROUTE_BY_PAGE[c.key] as string, leagueParams), currentRoute === ROUTE_BY_PAGE[c.key], TAB_BY_PAGE[c.key]))
    : [];
  const acrossGrid = acrossCells('app').map((c) => {
    switch (c.key) {
      case 'moves':
        return cellView(c, 'list-outline', colors.accent, () => to('Moves'), false, 'moves');
      case 'news':
        return cellView(c, ICON_BY_PAGE.news as IconName, pageColor('news'), () => to('News', leagueParams ? newsRouteParams(leagueParams) : undefined), currentRoute === 'News');
      case 'nfl-games':
        return cellView(c, 'american-football-outline', colors.accent, () => to('NflGames'), currentRoute === 'NflGames', 'nflGames');
      case 'standing':
        return cellView(c, 'stats-chart-outline', colors.accent, () => to('Home'));
      case 'community':
        return cellView(c, ICON_BY_PAGE.community as IconName, pageColor('community'), () => to('Friends', socialPlaceParams(place)), currentRoute === 'Friends');
      default:
        return cellView(c, 'people-outline', colors.accent, () => to('YourPlayers'), currentRoute === 'YourPlayers');
    }
  });
  const startGrid = startCells().map((c) =>
    c.key === 'features'
      ? cellView(c, 'information-circle-outline', colors.accent, () => to('Features'))
      : c.key === 'guide'
        ? cellView(c, 'book-outline', colors.accent, () => to('FirstLeagueGuide'))
        : cellView(c, 'star-outline', colors.textSecondary, () => leaveThen(() => navigationRef.isReady() && navigationRef.dispatch(StackActions.push('SampleLeague')))),
  );
  const simGridId = simGridLeague(place);
  const simGrid = simGridId
    ? simLeagueCells(simSwitches).map((c) => {
        const target = placeMenuTarget({ kind: 'simLeague', id: simGridId, section: 'home' }, c.key);
        return cellView(c, (SIM_ROW_ICON[c.key] ?? 'game-controller-outline') as IconName, colors.accent, () => target && to(target.name, target.params), target?.name === currentRoute);
      })
    : [];
  const currentLeagueName = desk.leagues.find((r) => r.current)?.title || (place.kind === 'league' ? place.leagueName : '') || 'this league';
  const currentSimName = sim.rows.find((r) => r.current)?.title || 'this league';
  const simLoading = sources.leagues.status === 'pending' && sources.games.status === 'pending';
  const account = () => to('More');
  const pro = () => (storeSubscriber ? leaveThen(() => openStoreSubscriptionSettings()) : to('Paywall'));

  return (
    <>
      <PressableScale
        style={styles.searchRow}
        onPress={() => leaveThen(onSearch ?? requestOrbSearch)}
        accessibilityRole="button"
        accessibilityLabel={onSearch ? MENU_COPY.searchGame : MENU_COPY.search}
        testID="menu-search"
      >
        <Icon name="search" size="sm" color={colors.textSecondary} />
        <AppText style={styles.searchText}>{onSearch ? MENU_COPY.searchGame : MENU_COPY.search}</AppText>
      </PressableScale>
      <ProductCards
        cards={productCards(simSwitches)}
        activeKey={side === 'sim' ? 'sim' : sport ?? 'football'}
        onChoose={(card) => {
          setSide(card.side);
          if (card.side === 'desk') setSport(card.key);
        }}
      />
      {side === 'desk' ? (
        <>
          {desk.sports ? <SegmentedControl options={desk.sports.map((s) => ({ key: s.id, label: s.label }))} active={desk.sports.find((s) => s.active)?.id ?? ''} onChange={(k) => setSport(k)} testID="place-sport-row" /> : null}
          <View style={styles.group}>
            {heading(MENU_COPY.yourLeagues, { label: MENU_COPY.addLeague, onPress: () => leaveThen(() => navigationRef.isReady() && navigationRef.dispatch(StackActions.popTo('Home', { openAddLeague: true }))) })}
            {desk.showSearch ? (
              <TextInput style={styles.search} placeholder={`Search ${desk.leagueCount} leagues`} placeholderTextColor={colors.textTertiary} value={query} onChangeText={setQuery} accessibilityLabel="Search leagues" autoCorrect={false} />
            ) : null}
            {failed ? <ErrorState compact title={MENU_COPY.desksFailed} onRetry={() => void refetch()} /> : null}
            <GlassCard padding="none">
              {desk.shown.map(row)}
              {desk.hidden > 0 ? <ListRow title={menuShowAll(desk.leagueCount)} avatar={<IconCircle name="chevron-down" color={colors.textSecondary} size={spacing.xxl} iconSize={spacing.xl} />} chevron={false} accessibilityLabel={menuShowAll(desk.leagueCount)} onPress={() => setExpanded(true)} /> : null}
              {row(desk.all)}
            </GlassCard>
            {desk.noMatch ? (
              <AppText style={styles.noMatch} accessibilityLiveRegion="polite" announce="Nothing matches your search.">{`Nothing matches “${query.trim()}”.`}</AppText>
            ) : null}
          </View>
          {leagueParams && leagueGrid.length ? (
            <View style={styles.group}>
              {heading(menuInHeading(currentLeagueName))}
              {grid(leagueGrid, menuInHeading(currentLeagueName))}
            </View>
          ) : null}
          <View style={styles.group}>
            {heading(MENU_COPY.acrossLeagues)}
            {grid(acrossGrid, MENU_COPY.acrossLeagues)}
          </View>
          <View style={styles.group}>
            {heading(MENU_COPY.gettingStarted)}
            {grid(startGrid, MENU_COPY.gettingStarted)}
          </View>
          {place.kind === 'league' ? (
            <View style={styles.group}>
              {heading(MENU_COPY.valueView)}
              <SegmentedControl options={LENS_LABELS.map((o) => ({ key: o.value, label: o.label }))} active={lens} onChange={(k) => setLens(k as typeof lens)} testID="place-lens-row" />
            </View>
          ) : null}
        </>
      ) : (
        <>
          <View style={styles.group}>
            {heading(MENU_COPY.play)}
            <GlassCard padding="none">
              {playItems(simSwitches).map((item) => {
                const home = item.key === 'home';
                const isCurrent = home ? sim.home?.current === true : place.kind === 'simHome' && place.page === item.key;
                const target = home ? null : placeMenuTarget({ kind: 'simHome', page: 'home' }, item.key);
                return (
                  <ListRow
                    key={item.key}
                    testID="place-row"
                    avatar={home ? <PlaceCrest crest={sim.home?.crest ?? { kind: 'simHome', seed: 'sim' }} name={item.label} /> : <IconCircle name={(SIM_ROW_ICON[item.key] ?? 'game-controller-outline')} color={colors.textSecondary} size={spacing.xxl} iconSize={spacing.xl} />}
                    title={item.label}
                    subtitle={item.line}
                    trailing={isCurrent ? <Icon name="check" size="md" color={colors.accent} /> : undefined}
                    chevron={false}
                    accessibilityLabel={`${item.label}, ${item.line}${isCurrent ? ', you are here' : ''}`}
                    onPress={() => (isCurrent ? onClose() : home ? leaveThen(() => goToPlace({ kind: 'simHome', page: 'home' })) : target && to(target.name, target.params))}
                  />
                );
              })}
            </GlassCard>
          </View>
          <View style={styles.group}>
            {heading(MENU_COPY.yourSimLeagues, { label: MENU_COPY.createOrJoin, onPress: () => to('SimLeagues') })}
            {sim.failed ? <ErrorState compact title={MENU_COPY.simFailed} onRetry={reloadSim} /> : null}
            {sim.rows.length ? <GlassCard padding="none">{sim.rows.map(row)}</GlassCard> : null}
            {!sim.rows.length && !simLoading && !sim.failed ? (
              <GlassCard padding="none">
                <ListRow avatar={<IconCircle name="add" color={colors.textSecondary} size={spacing.xxl} iconSize={spacing.xl} />} title={MENU_COPY.simEmpty} subtitle={MENU_COPY.simEmptyLine} onPress={() => to('SimLeagues')} />
              </GlassCard>
            ) : null}
          </View>
          {simGridId ? (
            <View style={styles.group}>
              {heading(menuInHeading(currentSimName))}
              {grid(simGrid, menuInHeading(currentSimName))}
            </View>
          ) : null}
        </>
      )}
      <View style={styles.foot} testID="menu-foot">
        <PressableScale style={styles.footLink} onPress={account} accessibilityRole="link" accessibilityLabel={MENU_COPY.account}>
          <AppText style={styles.footText}>{MENU_COPY.account}</AppText>
        </PressableScale>
        {proLabel ? (
          <PressableScale style={styles.footLink} onPress={pro} accessibilityRole="link" accessibilityLabel={proLabel}>
            <AppText style={[styles.footText, styles.footAccent]}>{proLabel}</AppText>
          </PressableScale>
        ) : null}
      </View>
      {founder ? (
        <PressableScale style={styles.quietLink} onPress={() => to('FounderAnalytics')} accessibilityRole="link" accessibilityLabel={MENU_COPY.founder}>
          <AppText style={styles.quietLinkText}>{MENU_COPY.founder}</AppText>
        </PressableScale>
      ) : null}
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    group: { marginTop: spacing.sm, gap: spacing.sm },
    groupCaption: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
    noMatch: { fontSize: FS.bodySm, color: colors.textSecondary, paddingHorizontal: spacing.lg, paddingVertical: spacing.md },
    dot: { width: 10, height: 10, borderRadius: radii.pill, backgroundColor: colors.accent },
    headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    quietLink: { minHeight: KIT_MIN_TARGET, justifyContent: 'center' },
    quietLinkText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    cell: { width: '20%', minHeight: KIT_MIN_TARGET, alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.sm, paddingHorizontal: spacing.xs, borderRadius: radii.md },
    cellNarrow: { width: '25%' },
    cellHere: { backgroundColor: colors.accentMuted },
    cellLabel: { fontSize: FS.caption, fontWeight: '700', color: colors.textPrimary, textAlign: 'center' },
    cellLabelHere: { color: colors.accent },
    foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, marginTop: spacing.sm },
    footLink: { minHeight: KIT_MIN_TARGET, justifyContent: 'center' },
    footText: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary },
    footAccent: { color: colors.accent },
    searchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, borderWidth: 1, borderColor: colors.glassInputBorder, backgroundColor: colors.glassInput, borderRadius: radii.input, paddingHorizontal: spacing.md },
    searchText: { flex: 1, fontSize: FS.body, color: colors.textSecondary },
    search: { minHeight: 44, borderWidth: 1, borderColor: colors.glassInputBorder, backgroundColor: colors.glassInput, borderRadius: radii.input, paddingHorizontal: spacing.md, fontSize: FS.bodyLg, color: colors.textPrimary },
  });
}
