import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { InteractionManager, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import Icon from './Icon';

import AppText from './AppText';
import IconCircle from './IconCircle';
import LeagueCrest from './LeagueCrest';
import PhotoRow from './PhotoRow';
import Tag from './Tag';
import GlassCard from './GlassCard';
import ListRow from './ListRow';
import { SectionTitle } from './TitleKit';
import PremiumLock from './PremiumLock';
import SkeletonBlock from './Skeleton';
import { api } from '../lib/api';
import { toUserErrorMessage } from '../lib/errorMessages';
import { usePlanVersion } from '../lib/planChange';
import { glanceAfterRefresh, glanceSkeletonCount } from '../lib/glanceCache';
import RefreshFailedStrip from './RefreshFailedStrip';
import { glanceCache } from '../lib/glanceStore';
import { setLastLeague } from '../lib/lastLeague';
import {
  glanceDestination,
  glanceDraftingNote,
  glanceEspnNote,
  glanceFailedNote,
  glanceNewsBadge,
  glanceRecordParts,
  type GlanceModule,
  type GlanceSectionState,
  type LeagueGlance,
  type LeaguesGlanceResponse,
} from '../lib/leaguesGlance';
import { LEAGUE_ROW_COPY, leagueNewsRow, leagueRowSub, leagueStatusLabel, leagueStatusTone } from '../lib/leagueRowView';
import { shortPlayerName } from '../lib/playerNameDisplay';
import { joinSubParts } from '../lib/uiPrimitives';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import ErrorState from './ErrorState';

type Navigation = NativeStackNavigationProp<RootStackParamList>;

/**
 * "All leagues at a glance" on the My Leagues screen: one compact card per
 * saved league with exactly five modules (record, top waiver add, top trade
 * idea, news/injury badge, top team need), each tapping straight into that
 * league's own feature screen.
 *
 * Deliberate, scoped exception to UI_HIERARCHY_DIRECTIVE.md §6 ("one
 * dominant module per screen"): the question this section answers is "how
 * are all my leagues doing", which is inherently a side-by-side comparison.
 * The exception lives here only; do not generalize it to other screens.
 *
 * Built from shared primitives: PhotoRow (batch 1) for the waiver/trade/need
 * modules, PremiumLock for the Free teaser, SkeletonBlock for loading, and
 * the same surface/cardBorder/pill tokens HomeScreen's league rows use.
 */
export default function LeaguesGlanceSection({
  state,
  reloadToken,
  savedLeagueCount = 0,
  upsellFallback,
}: {
  state: GlanceSectionState;
  /** Bumped by the parent on focus/pull-to-refresh to re-read the (server
   * cached) cards. */
  reloadToken: number;
  /** Saved leagues on this screen: one skeleton card is drawn per league until real cards exist. */
  savedLeagueCount?: number;
  upsellFallback?: { title: string; body: string; cta?: string };
}) {
  const navigation = useNavigation<Navigation>();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // Last good response (memory, then device storage) paints at once; the fetch below only refreshes it in the
  // background, so after the first success the cards are never blank.
  const [data, setData] = useState<LeaguesGlanceResponse | null>(() => glanceCache.peek()?.data ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  // A purchase made anywhere re-reads the overview, so the Pro teaser clears without leaving the screen.
  const planVersion = usePlanVersion();

  useEffect(() => {
    if (state !== 'active') return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    void glanceCache.restore().then((cached) => {
      if (!cancelled && cached) setData((current) => current ?? cached.data);
    });
    // After first paint and animations settle (the launch warm-up in HomeScreen shares this request), so the
    // slow read never competes with Today's own first requests.
    const task = InteractionManager.runAfterInteractions(() => {
      if (cancelled) return;
      glanceCache
        .refresh()
        .then((result) => {
          if (cancelled) return;
          setData((current) => glanceAfterRefresh(current, result).data);
          if (glanceAfterRefresh(null, result).failed) setError("Couldn't load your league overview.");
        })
        .catch((err) => {
          if (!cancelled) setError(toUserErrorMessage(err, "Couldn't load your league overview."));
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    });
    return () => {
      cancelled = true;
      task.cancel();
    };
  }, [state, reloadToken, retryToken, planVersion]);

  const openModule = useCallback(
    (league: LeagueGlance, module: GlanceModule) => {
      const leagueName = league.league_name || 'League';
      void setLastLeague({ leagueId: league.league_id, leagueName });
      const destination = glanceDestination(module);
      const params = { leagueId: league.league_id, leagueName };
      switch (destination.screen) {
        case 'Trades':
          navigation.navigate('Trades', { ...params, initialTab: destination.initialTab });
          return;
        case 'Waivers':
          navigation.navigate('Waivers', params);
          return;
        case 'MyTeam':
          navigation.navigate('MyTeam', params);
          return;
        default:
          // Today; the news module opens its Alerts section.
          navigation.navigate('Dashboard', destination.focus ? { ...params, focus: destination.focus } : params);
      }
    },
    [navigation],
  );

  if (state === 'hidden') return null;

  if (state === 'locked') {
    const upsell = upsellFallback ?? {
      title: 'All your leagues at a glance',
      body: "Pro keeps every league you're in and shows each one's record, top add, trade idea, news, and biggest need side by side.",
    };
    return (
      <View style={styles.section}>
        <GlanceTitle styles={styles} />
        {/* Greyed structural preview only (no invented data): the real
            card layout with placeholder bars, under the shared lock. */}
        <View style={styles.teaser} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <View style={styles.grid}>
            <TeaserCard styles={styles} />
            <TeaserCard styles={styles} />
          </View>
        </View>
        <PremiumLock title={upsell.title} description={upsell.body} cta={upsell.cta} />
      </View>
    );
  }

  const skeletonCount = glanceSkeletonCount(savedLeagueCount);
  const cards = data?.leagues ?? [];
  const failedNote = glanceFailedNote(data?.failed_leagues ?? []);
  const draftingNote = glanceDraftingNote(data?.failed_leagues ?? []);
  const espnNote = glanceEspnNote(data?.failed_leagues ?? []);

  return (
    <View style={styles.section}>
      <GlanceTitle styles={styles} updating={loading && !!data} />
      {loading && !data ? (
        <View style={styles.stack} testID="leagues-glance-skeleton">
          {Array.from({ length: skeletonCount }, (_, i) => (
            <SkeletonCard key={i} styles={styles} />
          ))}
        </View>
      ) : error && !data ? (
        <ErrorState compact title="Couldn't load your league overview" message={error} onRetry={() => setRetryToken((n) => n + 1)} />
      ) : (
        <>
          {error ? <RefreshFailedStrip onRetry={() => setRetryToken((n) => n + 1)} testID="leagues-glance-failed" /> : null}
          <View style={styles.stack} testID="leagues-glance-stack">
            {cards.map((league) => (
              <GlanceCard
                key={league.league_id}
                league={league}
                colors={colors}
                styles={styles}
                onOpen={openModule}
              />
            ))}
          </View>
          {draftingNote ? (
            <View style={styles.failedNote}>
              <Ionicons name="time-outline" size={14} color={colors.textSecondary} />
              <AppText style={styles.failedNoteText}>{draftingNote}</AppText>
            </View>
          ) : null}
          {espnNote ? (
            <View style={styles.failedNote}>
              <Icon name="info" size="sm" color={colors.textSecondary} />
              <AppText style={styles.failedNoteText}>{espnNote}</AppText>
            </View>
          ) : null}
          {failedNote ? (
            <View style={styles.failedNote}>
              <Ionicons name="alert-circle-outline" size={14} color={colors.textSecondary} />
              <AppText style={styles.failedNoteText}>{failedNote}</AppText>
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

function GlanceTitle({ styles, updating }: { styles: ReturnType<typeof createStyles>; updating?: boolean }) {
  return (
    <View style={styles.titleRow}>
      <SectionTitle icon="leagues" topic="leagues" right={updating ? <AppText style={styles.updating}>Updating</AppText> : null}>{LEAGUE_ROW_COPY.allLeagues}</SectionTitle>
    </View>
  );
}

function GlanceCard({
  league,
  colors,
  styles,
  onOpen,
}: {
  league: LeagueGlance;
  colors: ThemeColors;
  styles: ReturnType<typeof createStyles>;
  onOpen: (league: LeagueGlance, module: GlanceModule) => void;
}) {
  const { record, rank } = glanceRecordParts(league.record);
  const news = leagueNewsRow({ newsCount: league.news?.news_count, injuryCount: league.news?.injury_count });
  const badge = glanceNewsBadge(league.news);
  const status = league.record?.playoff_status;
  // One ListRow per module, whole row tappable, stacked full width inside ONE surface (the 2-up grid is gone: a kit row
  // needs the width). The waiver row keeps PhotoRow because it carries the player photo, name and reason anatomy.
  return (
    <GlassCard padding="none">
      <ListRow
        avatar={<LeagueCrest leagueId={league.league_id} name={league.league_name} size={40} />}
        title={league.league_name}
        subtitle={leagueRowSub([league.team_name, record, rank]) || undefined}
        trailing={status ? <Tag label={leagueStatusLabel(status)} tone={leagueStatusTone(status)} /> : undefined}
        onPress={() => onOpen(league, 'record')}
        accessibilityLabel={`Open ${league.league_name} dashboard`}
      />
      {league.waiver ? (
        <View style={styles.photoWrap}>
          <PhotoRow
            last
            title={shortPlayerName(league.waiver.name)}
            sub={joinSubParts([league.waiver.position, league.waiver.team, league.waiver.reason])}
            photo={{ playerId: league.waiver.player_id, name: league.waiver.name, position: league.waiver.position, team: league.waiver.team }}
            trailingTag={{ label: LEAGUE_ROW_COPY.topAdd, tone: 'positive' }}
            onPress={() => onOpen(league, 'waiver')}
          />
        </View>
      ) : null}
      {league.trade ? (
        <ListRow
          avatar={<IconCircle name="swap-horizontal-outline" color={colors.accent} size={40} iconSize={20} />}
          title={LEAGUE_ROW_COPY.tradeIdea}
          subtitle={[league.trade.headline, league.trade.partner_team_name ? `With ${league.trade.partner_team_name}` : null].filter(Boolean).join(' · ') || undefined}
          onPress={() => onOpen(league, 'trade')}
        />
      ) : null}
      {league.need ? (
        <ListRow
          // Amber, never red: an injury-pressure need is a caution, not a verdict.
          avatar={<IconCircle name="construct-outline" color={colors.premium} size={40} iconSize={20} />}
          title={league.need.label || LEAGUE_ROW_COPY.teamNeed}
          subtitle={league.need.value || undefined}
          onPress={() => onOpen(league, 'need')}
        />
      ) : null}
      <ListRow
        divider={false}
        avatar={<IconCircle name={news.hasInjury ? 'medkit-outline' : 'newspaper-outline'} color={news.hasInjury ? colors.danger : colors.textSecondary} size={40} iconSize={20} />}
        title={news.title}
        subtitle={news.subtitle}
        trailing={<Tag label={news.value} tone="neutral" count />}
        onPress={() => onOpen(league, 'news')}
        accessibilityLabel={badge.accessibilityLabel}
      />
    </GlassCard>
  );
}

function SkeletonCard({ styles }: { styles: ReturnType<typeof createStyles> }) {
  return (
    <View style={[styles.card, styles.cardCompact]}>
      <SkeletonBlock width="70%" height={14} />
      <SkeletonBlock width="40%" height={12} style={styles.skeletonGap} />
      <SkeletonBlock width="90%" height={30} style={styles.skeletonGap} />
      <SkeletonBlock width="90%" height={30} style={styles.skeletonGap} />
    </View>
  );
}

function TeaserCard({ styles }: { styles: ReturnType<typeof createStyles> }) {
  return (
    <View style={[styles.card, styles.cardCompact]}>
      {['Record', 'Top add', 'Trade idea', 'Team need'].map((label) => (
        <View key={label} style={styles.teaserRow}>
          <AppText style={styles.teaserLabel}>{label}</AppText>
          <View style={styles.teaserBar} />
        </View>
      ))}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    section: { marginBottom: spacing.xl, gap: spacing.sm },
    titleRow: { paddingHorizontal: spacing.sm },
    identityRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    identityText: { flex: 1, minWidth: 0 },
    statusTag: { marginTop: spacing.xs },
    updating: { fontSize: FS.caption, color: colors.textTertiary },
    grid: { flexDirection: 'row', gap: spacing.sm, alignItems: 'stretch' },
    stack: { gap: spacing.sm },
    // Each league is a genuinely independent unit (Magna Carta §12), so it
    // gets its own surface — the same surface/cardBorder/radius tokens as
    // HomeScreen's league rows, no new card chrome.
    card: {
      backgroundColor: colors.glass,
      borderWidth: StyleSheet.hairlineWidth * 1.5,
      borderColor: colors.glassBorder,
      borderRadius: radii.md,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
    },
    photoWrap: { paddingHorizontal: spacing.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    cardCompact: { flex: 1, minWidth: 0, paddingBottom: spacing.xs },
    cardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingBottom: spacing.xs },
    identity: { flex: 1, minWidth: 0 },
    leagueName: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary },
    teamName: { fontSize: FS.label, color: colors.textSecondary, marginTop: 1 },
    recordRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.xs, marginTop: spacing.xs },
    recordValue: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary },
    recordMeta: { fontSize: FS.label, fontWeight: '600', color: colors.textSecondary },
        newsBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      paddingHorizontal: spacing.sm,
      paddingVertical: 3,
      borderRadius: radii.pill,
    },
    newsBadgeText: { fontSize: FS.label, fontWeight: '700' },
    emptyModules: { fontSize: FS.label, color: colors.textSecondary, paddingVertical: spacing.md },
    errorText: { fontSize: FS.label, color: colors.textSecondary, paddingHorizontal: spacing.sm },
    failedNote: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: spacing.xs,
      backgroundColor: colors.badgeBackground,
      borderRadius: radii.sm,
      padding: spacing.sm,
    },
    failedNoteText: { flex: 1, fontSize: FS.label, color: colors.textSecondary, lineHeight: 18 },
    skeletonGap: { marginTop: spacing.sm, marginBottom: spacing.xs },
    teaser: { opacity: 0.45 },
    teaserRow: { paddingVertical: spacing.sm, gap: spacing.xs },
    teaserLabel: { fontSize: FS.label, fontWeight: '600', color: colors.textTertiary },
    teaserBar: { height: 10, width: '80%', borderRadius: radii.sm, backgroundColor: colors.backgroundElevated },
  });
}
