import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import { Ionicons } from '@expo/vector-icons';
import { usePullRefresh } from '../lib/usePullRefresh';
import { Linking, RefreshControl, ScrollView, SectionList, StyleSheet, View } from 'react-native';
import PressableScale from '../components/PressableScale';
import AppText from '../components/AppText';
import { Surface } from '../components/kit';
import { useHeaderHeight } from '@react-navigation/elements';

import AccentCard from '../components/AccentCard';
import CompactPlayerModule from '../components/CompactPlayerModule';
import EmptyState from '../components/EmptyState';
import { EventTypePill } from '../components/EventTypeGlyph';
import GridBackground from '../components/GridBackground';
import { SkeletonPage } from '../components/Skeleton';
import InfoMark from '../components/InfoMark';
import SectionHeading from '../components/SectionHeading';
import Button from '../components/Button';
import NewsDigest from '../components/NewsDigest';
import { NOT_READY_MESSAGES } from '../components/AlertsSection';
import LeagueRecapPanel from '../components/LeagueRecapPanel';
import FilterDropdownButton from '../components/FilterDropdownButton';
import { getLastLeague, type LastLeague } from '../lib/lastLeague';
import { leaguePlatformName, leagueRecapAvailable, notAvailableMessage, rosterNewsAvailable } from '../lib/leaguePlatform';
import { useNavigation } from '@react-navigation/native';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { api, type AlertsResponse, type NewsItem, type NewsResponse } from '../lib/api';
import { useLatestGate } from '../lib/useLatestGate';
import { toUserErrorMessage } from '../lib/errorMessages';
import { newsPlayerIdentities } from '../lib/newsIdentity';
import { alsoReportedLine } from '../lib/playerNews';
import { stubPlayer } from '../lib/playerQuickView';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import NextSteps from '../components/NextSteps';
import { useLastLeague } from '../lib/useLastLeague';
import { useOrbClearance } from '../lib/orbLayout';
import { useThemeMode } from '../context/ThemeModeContext';
import { PAGE_TOP_GAP, fontWeights, spacing, type ThemeColors, FS } from '../theme';
import { resolveNewsTab } from '../lib/newsLinks';
import { NEWS_FILTERS, type NewsFilterKey } from '../lib/newsDigest';
import { NEWS_COPY, newsEventLabel } from '../lib/newsFeedView';
import SegmentedControl from '../components/SegmentedControl';
import { LargeTitle } from '../components/TitleKit';
import LeagueHeaderMenu from '../components/LeagueHeaderMenu';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import ErrorState from '../components/ErrorState';
import { RowEnter } from '../components/Enter';
import { eventBadgeColors } from '../lib/eventBadgeColors';
import { FOOTER_SCROLL } from '../lib/footerScroll';

/** Sentence-case event label ("Injury", "Roster move"); shared with the web feed through lib/newsFeedView.ts. */
export function eventTypeLabel(eventType: string | null): string {
  return newsEventLabel(eventType);
}

function relativeTime(publishedTs: number | null): string {
  if (!publishedTs) return '';
  const seconds = Date.now() / 1000 - publishedTs;
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

const DATE_BUCKET_ORDER = ['Today', 'Yesterday', 'Earlier'];

function dateBucket(publishedTs: number | null): string {
  if (!publishedTs) return 'Earlier';
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);
  const published = new Date(publishedTs * 1000);
  if (published >= startOfToday) return 'Today';
  if (published >= startOfYesterday) return 'Yesterday';
  return 'Earlier';
}

interface NewsGroup {
  eventType: string | null;
  items: NewsItem[];
}

/**
 * Clusters consecutive items that share the same event_type into one group,
 * same pattern AlertsScreen uses for its roster-tied feed (Magna Carta §12):
 * a burst of same-type news shares one surface with row dividers instead of
 * repeating an identical bordered card per item. Chronological order within
 * a date bucket is preserved — only adjacent runs merge.
 */
function groupByEventType(items: NewsItem[]): NewsGroup[] {
  const groups: NewsGroup[] = [];
  for (const item of items) {
    const last = groups[groups.length - 1];
    if (last && last.eventType === item.event_type) {
      last.items.push(item);
    } else {
      groups.push({ eventType: item.event_type, items: [item] });
    }
  }
  return groups;
}

function groupByDate(items: NewsItem[]): Array<{ title: string; data: NewsGroup[] }> {
  const buckets = new Map<string, NewsItem[]>();
  for (const item of items) {
    const bucket = dateBucket(item.published_ts);
    const existing = buckets.get(bucket);
    if (existing) existing.push(item);
    else buckets.set(bucket, [item]);
  }
  return DATE_BUCKET_ORDER.filter((bucket) => buckets.has(bucket)).map((bucket) => ({
    title: bucket,
    data: groupByEventType(buckets.get(bucket) ?? []),
  }));
}

type NewsTab = 'nfl' | 'league';
type NewsParams = RootStackParamList['News'];

/**
 * News: two tabs. NFL is the league-independent feed; My League is the weekly recap / roundup of one league (it was
 * its own League Recaps page): the route's league, else the league last opened, else a prompt to pick one. A player
 * filter (quick view's "See all news") is NFL news only and shows no tabs.
 */
export default function NewsScreen({ route }: { route?: { params?: NewsParams } }) {
  const params = route?.params;
  // The page's name is the body's large title, so the header shows the league only (or nothing) and carries the same menu button as
  // every league page: the league's own menu when a league is open, the plain app menu otherwise (pageOptions).
  const navigation = useNavigation<NativeStackNavigationProp<Record<string, object | undefined>>>();
  useScreenHeaderTitle(navigation, 'News', params?.leagueName);
  useEffect(() => {
    if (!params?.leagueId) return;
    const { leagueId, leagueName } = params;
    navigation.setOptions({ headerRight: () => <LeagueHeaderMenu leagueId={leagueId} leagueName={leagueName ?? ''} /> });
  }, [navigation, params?.leagueId, params?.leagueName]);
  const playerId = params?.playerId;
  const requestedTab = params?.initialTab;
  const [tab, setTab] = useState<NewsTab>(resolveNewsTab(requestedTab, playerId ? null : params?.leagueId));
  // Picked from the GM orb, a roundup push or an old Recaps link while News is already open.
  // Every navigation to News is a new request, even with an equal tab (the orb's "My League" while News already sits on it after a local switch): the effect keys on the params object,
  // which each navigate replaces; a re-render keeps the same object, so a local tab switch is never overridden (same rule as TradesScreen).
  useEffect(() => {
    if (requestedTab) setTab(requestedTab);
  }, [params]);
  // Both panes stay mounted once opened and the other is hidden, so switching back keeps the NFL list, its scroll and its filter.
  const [leagueVisited, setLeagueVisited] = useState(tab === 'league');
  useEffect(() => {
    if (tab === 'league') setLeagueVisited(true);
  }, [tab]);
  if (playerId) return <NflNews route={route} tab={tab} onTab={setTab} />;
  return (
    <View style={{ flex: 1 }}>
      <View style={tab === 'nfl' ? { flex: 1 } : { display: 'none' }}>
        <NflNews route={route} tab={tab} onTab={setTab} />
      </View>
      {leagueVisited ? (
        <View style={tab === 'league' ? { flex: 1 } : { display: 'none' }}>
          <NewsShell>
            <MyLeagueNews params={params} section={<SectionSelect tab={tab} onTab={setTab} />} />
          </NewsShell>
        </View>
      ) : null}
    </View>
  );
}

/** The News section switch (NFL / My league): a shared SegmentedControl under the title row. */
function SectionSelect({ tab, onTab }: { tab: NewsTab; onTab: (tab: NewsTab) => void }) {
  return (
    <View style={{ flexBasis: 212, flexShrink: 1, minWidth: 150 }}>
    <SegmentedControl<NewsTab>
      testID="news-section-select"
      options={[
        { key: 'nfl', label: NEWS_COPY.sectionNfl },
        { key: 'league', label: NEWS_COPY.sectionLeague },
      ]}
      active={tab}
      onChange={onTab}
    />
    </View>
  );
}

function NewsShell({ children }: { children: React.ReactNode }) {
  const headerHeight = useHeaderHeight();
  const styles = useMemo(() => createShellStyles(), []);
  return (
    <View style={[styles.container, { paddingTop: headerHeight + PAGE_TOP_GAP }]}>
      <GridBackground />
      {children}
    </View>
  );
}

function createShellStyles() {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: 'transparent' },
    controls: { paddingHorizontal: spacing.lg },
    header: { gap: spacing.sm, marginBottom: spacing.md },
    body: { flex: 1, paddingHorizontal: spacing.lg },
    prompt: { paddingHorizontal: spacing.lg },
  });
}

/** My League: the route's league, else the last-opened one, else a prompt to pick a league. */
function MyLeagueNews({ params, section }: { params: NewsParams; section: React.ReactNode }) {
  const navigation = useNavigation<{ navigate: (name: keyof RootStackParamList, params?: object) => void }>();
  const styles = useMemo(() => createShellStyles(), []);
  const [last, setLast] = useState<LastLeague | null | undefined>(undefined);
  useEffect(() => {
    if (params?.leagueId) return;
    let cancelled = false;
    void getLastLeague().then((value) => {
      if (!cancelled) setLast(value);
    });
    return () => {
      cancelled = true;
    };
  }, [params?.leagueId]);
  const league = params?.leagueId ? { leagueId: params.leagueId, leagueName: params.leagueName ?? 'League' } : last;
  const sectionRow = (
    <View style={[styles.header, { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }]}>
      <LargeTitle>{NEWS_COPY.title}</LargeTitle>
      {section}
    </View>
  );
  if (league === undefined) {
    return (
      <View style={styles.body}>
        {sectionRow}
        <SkeletonPage label="League recap" layout="detail" style={{ paddingHorizontal: 0 }} />
      </View>
    );
  }
  if (!league) {
    return (
      <View style={styles.prompt}>
        {sectionRow}
        <EmptyState
          icon="newspaper-outline"
          title="Pick a league"
          subtitle="Your league's weekly recap, stories and lineup roundup show up here once you open a league."
          actionLabel="Choose a league"
          onPressAction={() => navigation.navigate('Home')}
        />
      </View>
    );
  }
  // Imported leagues (ESPN, Yahoo, MFL, Fleaflicker) have no weekly recap: say so in the platform's own words, never an error.
  if (!leagueRecapAvailable(league.leagueId)) {
    return (
      <View style={styles.prompt}>
        {sectionRow}
        <EmptyState
          icon="newspaper-outline"
          title={notAvailableMessage(league.leagueId)}
          subtitle={`${league.leagueName} is a ${leaguePlatformName(league.leagueId)} league. The weekly recap, stories and roundup need data FantasyDesk can only read from Sleeper leagues so far.`}
          actionLabel="Choose a league"
          onPressAction={() => navigation.navigate('Home')}
        />
      </View>
    );
  }
  return (
    <View style={styles.body}>
      {sectionRow}
      {/* Keyed by league: the picked week, tab, crests and open sheets all belong to one league, so another league starts clean. */}
      <LeagueRecapPanel
        key={league.leagueId}
        leagueId={league.leagueId}
        leagueName={league.leagueName}
        initialTab={params?.recapsTab}
        week={params?.week}
      />
    </View>
  );
}

function NflNews({ route, tab, onTab }: { route?: { params?: NewsParams }; tab: NewsTab; onTab: (tab: NewsTab) => void }) {
  // Filtered to one player when opened from the quick view's "See all news".
  const playerId = route?.params?.playerId;
  const playerName = route?.params?.playerName;
  const navigation = useNavigation<{ setParams: (params: object) => void }>();
  const orbClearance = useOrbClearance();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [items, setItems] = useState<NewsItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedStatus, setFeedStatus] = useState<NewsResponse['status']>(undefined);
  const [newsFilter, setNewsFilter] = useState<NewsFilterKey>('all');

  // The player filter can change in place; an older player's answer must not replace the newer one.
  const newsGate = useLatestGate();
  const load = useCallback(async () => {
    const isCurrent = newsGate.begin();
    setError(null);
    try {
      const result = playerId ? await api.getPlayerNews(playerId, 10, { groupDuplicates: true }) : await api.getNews(30);
      if (!isCurrent()) return;
      setItems(result.items);
      setFeedStatus('status' in result ? result.status : undefined);
    } catch (err) {
      if (isCurrent()) setError(toUserErrorMessage(err, 'Failed to load news.'));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [newsGate, playerId]);

  useEffect(() => {
    void load();
  }, [load]);

  const sections = useMemo(() => groupByDate(items), [items]);
  const lastLeague = useLastLeague();
  // The roster-matched alerts of the league the person last opened: the digest's "your players" section.
  const [alerts, setAlerts] = useState<AlertsResponse | null>(null);
  const rosterLeagueId = lastLeague?.leagueId ?? null;
  // The digest is its own read: a failure says so with its own Try again, and never blocks the league-wide feed.
  const [alertsFailed, setAlertsFailed] = useState(false);
  const [alertsAttempt, setAlertsAttempt] = useState(0);
  const alertsRef = useRef<{ league: string | null; alive: boolean }>({ league: null, alive: true });
  const loadAlerts = useCallback(async () => {
    if (playerId || !rosterLeagueId || !rosterNewsAvailable(rosterLeagueId)) return;
    const forLeague = rosterLeagueId;
    try {
      const result = await api.getLeagueAlerts(forLeague, 30);
      if (alertsRef.current.league !== forLeague || !alertsRef.current.alive) return;
      setAlerts(result);
      setAlertsFailed(false);
    } catch {
      if (alertsRef.current.league === forLeague && alertsRef.current.alive) setAlertsFailed(true);
    }
  }, [playerId, rosterLeagueId]);
  useEffect(() => {
    alertsRef.current = { league: rosterLeagueId, alive: true };
    // Another league's roster alerts never stay under this one: a failed read leaves none, not the old league's.
    setAlerts(null);
    setAlertsFailed(false);
    void loadAlerts();
    return () => {
      alertsRef.current.alive = false;
    };
  }, [loadAlerts, alertsAttempt, rosterLeagueId]);
  // Pulling down shows the spinner until both reads settle (the page used to give no sign it had refreshed).
  const pull = usePullRefresh(() => Promise.all([load(), loadAlerts()]));
  const hasRosterNews = (alerts?.items.filter((item) => !item.sim_screen).length ?? 0) > 0;

  return (
    <NewsShell>
      {playerId ? (
        <>
          <SectionHeading
            title="Player news"
            info={<InfoMark label="player news" lines={[`Recent injury, role, transaction, and off-field items that mention ${playerName || 'this player'}.`]} />}
          />
          <Button label="All news" variant="ghost" onPress={() => navigation.setParams({ playerId: undefined, playerName: undefined, initialTab: undefined })} testID="news-all" />
        </>
      ) : (
        <View style={styles.controls} testID="news-controls">
          <View style={styles.titleRow}>
            <LargeTitle>{NEWS_COPY.title}</LargeTitle>
            <SectionSelect tab={tab} onTab={onTab} />
          </View>
          <View style={styles.filterRow}>
            <FilterDropdownButton<string>
              select
              label="News type"
              options={NEWS_FILTERS.map((f) => f.label)}
              value={NEWS_FILTERS.find((f) => f.key === newsFilter)?.label ?? 'Roster first'}
              onChange={(label) => setNewsFilter(NEWS_FILTERS.find((f) => f.label === label)?.key ?? 'all')}
              testID="news-type-select"
            />
          </View>
        </View>
      )}

      {error ? <ErrorState compact title="Couldn't load news" message={error} onRetry={() => void load()} /> : null}

      {playerId ? (
        <SectionList {...FOOTER_SCROLL}
          sections={sections}
          keyExtractor={(group, index) => `${group.eventType ?? 'other'}-${group.items[0]?.link ?? group.items[0]?.title ?? index}`}
          contentContainerStyle={[styles.listContent, { paddingBottom: orbClearance }]}
          refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}
          stickySectionHeadersEnabled={false}
          ListFooterComponent={
            !playerId && lastLeague ? (
              <NextSteps
                title="News on your players"
                steps={['alerts']}
                leagueId={lastLeague.leagueId}
                leagueName={lastLeague.leagueName}
              />
            ) : null
          }
          renderSectionHeader={({ section }) => (
            <View style={styles.sectionHeader}>
              <AppText style={styles.sectionHeaderText}>{section.title}</AppText>
            </View>
          )}
          ListEmptyComponent={
            !loading && !error ? (
              <EmptyState
                icon="newspaper-outline"
                title={feedStatus?.state === 'warming_up' ? 'News is warming up' : 'No news right now'}
                subtitle={feedStatus?.message || 'Check back later for injury, role, transaction, and off-field updates.'}
              />
            ) : null
          }
          renderItem={({ item: group, index }) => {
            const accentColor = eventBadgeColors(colors)[group.eventType ?? ''] ?? colors.textSecondary;
            // First story of the first cluster in each date bucket is the hero.
            const heroItem = index === 0 ? group.items[0] : null;
            const rest = heroItem ? group.items.slice(1) : group.items;
            return (
              <RowEnter index={index} scope="news">
              <View style={styles.group}>
                <View style={styles.groupHeaderRow}>
                  <EventTypePill
                    eventType={group.eventType}
                    label={eventTypeLabel(group.eventType)}
                    color={accentColor}
                  />
                </View>
                {heroItem ? (
                  <AccentCard accent={accentColor} compact style={rest.length > 0 ? styles.heroGap : undefined}>
                    <NewsRow item={heroItem} showDivider={false} hero />
                  </AccentCard>
                ) : null}
                {rest.length > 0 ? (
                  <Surface padding="none" style={styles.groupCard}>
                    {rest.map((item, itemIndex) => (
                      <NewsRow
                        key={item.link ?? `${item.title ?? 'item'}-${item.published_ts ?? 0}-${itemIndex}`}
                        item={item}
                        showDivider={itemIndex < rest.length - 1}
                      />
                    ))}
                  </Surface>
                ) : null}
              </View>
              </RowEnter>
            );
          }}
        />
      ) : (
        <ScrollView {...FOOTER_SCROLL}
          contentContainerStyle={[styles.listContent, { paddingBottom: orbClearance }]}
          refreshControl={<RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />}
        >
          {alertsFailed ? <RefreshFailedStrip text="Couldn't load news on your players." onRetry={() => setAlertsAttempt((n) => n + 1)} testID="news-roster-failed" /> : null}
          <NewsDigest
            filter={newsFilter}
            alerts={(alerts?.items ?? []).filter((item) => !item.sim_screen)}
            general={items}
            reasonNote={alerts && alerts.items.length === 0 && alerts.reason ? NOT_READY_MESSAGES[alerts.reason] ?? null : null}
          />
          {!loading && !error && items.length === 0 && !hasRosterNews ? (
            <EmptyState
              icon="newspaper-outline"
              title={feedStatus?.state === 'warming_up' ? 'News is warming up' : 'No news right now'}
              subtitle={feedStatus?.message || 'Check back later for injury, role, transaction, and off-field updates.'}
            />
          ) : null}
          {!hasRosterNews && lastLeague ? (
            <NextSteps title="News on your players" steps={['alerts']} leagueId={lastLeague.leagueId} leagueName={lastLeague.leagueName} />
          ) : null}
        </ScrollView>
      )}
    </NewsShell>
  );
}

/** One story row. Exported for the full player profile's News tab. */
export function NewsRow({
  item,
  showDivider,
  showEventTag = false,
  hero = false,
}: {
  item: NewsItem;
  showDivider: boolean;
  /** Prefix the row with its impact tag (Injury / Transaction / ...). */
  showEventTag?: boolean;
  /** First story of a bucket: rendered inside an AccentCard with a larger headline. */
  hero?: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createRowStyles(colors), [colors]);
  const footerBits = [
    item.speculative ? 'Unconfirmed' : null,
    item.source ? item.source : null,
  ].filter((bit): bit is string => Boolean(bit));
  // Backend-resolved identities only. Tapping opens the shared quick view
  // with no league (league-independent fields only).
  const { openPlayer } = usePlayerQuickView();
  const identities = newsPlayerIdentities(item);

  return (
    <PressableScale accessibilityRole="button"
      style={[styles.row, hero && styles.rowHero, showDivider && styles.rowDivider]}
      onPress={() => {
        if (item.link) void Linking.openURL(item.link);
      }}
      disabled={!item.link}
    >
      {showEventTag && item.event_type ? (
        <View style={styles.eventTag} testID="news-event-tag">
          <EventTypePill
            eventType={item.event_type}
            label={eventTypeLabel(item.event_type)}
            color={eventBadgeColors(colors)[item.event_type] ?? colors.textSecondary}
          />
        </View>
      ) : null}
      <AppText style={styles.time}>{relativeTime(item.published_ts)}</AppText>
      {identities.map((identity, index) => (
        <CompactPlayerModule
          key={identity.matched_player_id ?? `${identity.matched_player}-${index}`}
          playerId={identity.matched_player_id}
          name={identity.matched_player}
          position={identity.matched_player_position}
          team={identity.matched_player_team}
          style={styles.identity}
          onPress={
            identity.matched_player_id
              ? () =>
                  openPlayer(
                    stubPlayer({
                      player_id: identity.matched_player_id as string,
                      name: identity.matched_player,
                      position: identity.matched_player_position,
                      team: identity.matched_player_team,
                    }),
                    { sourceLabel: 'News' },
                  )
              : undefined
          }
        />
      ))}
      <AppText style={[styles.title, hero && styles.titleHero]}>
        {item.title}
      </AppText>
      {item.summary ? (
        <AppText style={styles.summary}>
          {item.summary}
        </AppText>
      ) : null}
      {alsoReportedLine(item) ? <AppText style={styles.footerMeta}>{alsoReportedLine(item)}</AppText> : null}
      {footerBits.length > 0 || item.link ? (
        <View style={styles.footerRow}>
          <AppText style={[styles.footerMeta, styles.footerGrow]}>{footerBits.join(' · ')}</AppText>
          {/* An arrow only when the row opens the article, like the website. */}
          {item.link ? <Ionicons name="arrow-forward" size={14} color={colors.textTertiary} /> : null}
        </View>
      ) : null}
    </PressableScale>
  );
}

function createRowStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { paddingVertical: spacing.sm + 2 },
    rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    eventTag: { marginBottom: spacing.xs, alignSelf: 'flex-start' },
    rowHero: { paddingVertical: 0 },
    time: { fontSize: FS.caption, color: colors.textTertiary, marginBottom: 3 },
    identity: { marginBottom: spacing.xs },
    title: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold, color: colors.textPrimary, marginBottom: 3 },
    titleHero: { fontSize: FS.titleSm, fontWeight: fontWeights.bold },
    summary: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20 },
    footerMeta: { fontSize: FS.caption, color: colors.textTertiary, marginTop: spacing.xs },
    footerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    footerGrow: { flex: 1 },
  });
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: 'transparent' },
    controls: { paddingHorizontal: spacing.lg, gap: spacing.sm, marginBottom: spacing.md },
    titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    filterRow: { flexDirection: 'row', marginTop: spacing.sm },
    listContent: { padding: spacing.lg, paddingTop: 0, paddingBottom: spacing.xl * 3 },
    sectionHeader: { paddingTop: spacing.sm, paddingBottom: spacing.xs },
    sectionHeaderText: {
      fontSize: FS.label,
      fontWeight: fontWeights.bold,
      color: colors.textTertiary,
      letterSpacing: 0.5,
    },
    group: { marginBottom: spacing.md },
    groupHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: spacing.sm },
    heroGap: { marginBottom: spacing.sm },
    groupCard: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
    error: {
      color: colors.danger,
      paddingHorizontal: spacing.lg,
      marginBottom: spacing.sm,
    },
  });
}
