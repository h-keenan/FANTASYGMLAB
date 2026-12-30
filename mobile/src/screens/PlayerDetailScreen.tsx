import { WATCHLIST_FULL_TITLE, watchlistFullText } from '../lib/watchlistFull';
import type { TabIconName } from '../lib/tabIcons';
import { useValuationLens } from '../context/ValuationLensContext';
import { usePullRefresh } from '../lib/usePullRefresh';
import { useNotice } from '../components/NoticeToast';
import { ProjectionWeatherChip } from '../components/WeatherReasonChip';
import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  Linking,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import PressableScale from '../components/PressableScale';
import AppText from '../components/AppText';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';
import { Ionicons } from '@expo/vector-icons';
import Icon from '../components/Icon';
import { useIsRestoring, useQuery } from '@tanstack/react-query';

import AnalyticsSection from '../components/AnalyticsSection';
import AwardsStrip from '../components/AwardsStrip';
import LeagueHeaderMenu from '../components/LeagueHeaderMenu';
import GridBackground from '../components/GridBackground';
import InsightRow from '../components/InsightRow';
import MetricCard from '../components/MetricCard';
// Lazy: mounted only when a stat row is tapped (29 KB), so its module is evaluated then.
const PercentileExplorerSheet = lazy(() => Promise.resolve(require('../components/PercentileExplorerSheet')));
import { type ExplorerPlayer } from '../lib/percentileExplorer';
import PlayerHero from '../components/PlayerHero';
import PlayerSectionRows from '../components/PlayerSectionRows';
import PlayerStatTiles from '../components/PlayerStatTiles';
import PlayerTrendCard from '../components/PlayerTrendCard';
import { byeTile, last4Tile, nextGameTile, peakRatingTile, playerSections, ppgTile, usageTile, workloadTile, type PlayerTile } from '../lib/playerPage';
import ToneBadge from '../components/ToneBadge';
import PlayerSharePreviewModal from '../components/PlayerSharePreviewModal';
import PlayerSnapshotCard, { type SnapshotItem } from '../components/PlayerSnapshotCard';
import PlayerTags, { type PlayerTagSpec } from '../components/PlayerTags';
import SectionHeading from '../components/SectionHeading';
import SegmentedTabBar from '../components/SegmentedTabBar';
import SkeletonBlock, { SkeletonCard, SkeletonRow } from '../components/Skeleton';
import ErrorState from '../components/ErrorState';
import { toUserErrorMessage } from '../lib/errorMessages';
import SubRatingRow from '../components/SubRatingRow';
import UsageBlock from '../components/UsageBlock';
import SeasonStatsRows from '../components/SeasonStatsRows';
import { HeadlineTiles } from '../components/StatRows';
import { headlineRows } from '../lib/statRows';
import ValuesCredit from '../components/ValuesCredit';
import PlayerTrendsPanel from '../components/PlayerTrendsPanel';
import { injuryTone } from '../lib/injuryDisplay';
import { showWatchToggle } from '../lib/playerWatchVisibility';
import { rookieBadge, tierOpportunityMismatchCaption } from '../lib/playerQuickViewPresentation';
import { useRefreshableLoad } from '../lib/useRefreshableLoad';
import { loadData } from '../lib/loadState';
import { isResolvingPlayer, resolvePlayer } from '../lib/resolvedPlayer';
import { percentileColor, overallRatingColor, percentileLabel, percentileTrendIcon } from '../lib/percentile';
import { playerSubRatings } from '../lib/subRatings';
import {
  api,
  type CareerSeason,
  type LineupPlayer,
  type NewsItem,
  type PlayerAward,
  type QuickViewBio,
  type QuickViewModel,
  type QuickViewStats,
  type RankedPlayer,
  type ScheduleWeek,
  type UsageTrend,
} from '../lib/api';
import { useOrbClearance } from '../lib/orbLayout';
import { resolvePlayerTier } from '../lib/playerTier';
import { queryKeys } from '../lib/queryKeys';
import { useScreenHeaderTitle } from '../lib/useScreenHeaderTitle';
import { playerLeagueStatus, playerLeagueStatusLabel, tradeShortcutsFor } from '../lib/tradeShortcuts';
import { useRosterOwnershipWithTeams } from '../lib/useRosterOwnership';
import { useThemeMode } from '../context/ThemeModeContext';
import { useExperienceCopy } from '../context/ExperienceLevelContext';
import PlayerNewsSection from '../components/PlayerNewsSection';
import InfoMark from '../components/InfoMark';
import { radii, spacing, type ThemeColors, scrim, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { SheetModal, SheetScrollView, SwipeDismissCard } from '../components/SwipeDismissSheet';
import HoldWhileClosing from '../components/HoldWhileClosing';
import GlassCard from '../components/GlassCard';
import { ListRow, Surface } from '../components/kit';
import { bioRows } from '../lib/playerHeroView';
import { listRowDivider } from '../lib/uiPrimitives';
import { Collapse } from '../components/Presence';
import { toneColor } from '../lib/verdictToneTheme';
import { reportFooterScroll } from '../lib/footerScroll';
import HeaderBackdrop from '../components/HeaderBackdrop';

export type DetailTab = 'overview' | 'stats' | 'trends' | 'schedule' | 'career' | 'news';
const TABS: Array<{ key: DetailTab; label: string; glyph: TabIconName }> = [
  { key: 'overview', label: 'Overview', glyph: 'overview' },
  { key: 'stats', label: 'Stats', glyph: 'stats' },
  { key: 'trends', label: 'Trends', glyph: 'trends' },
  { key: 'schedule', label: 'Schedule', glyph: 'schedule' },
  { key: 'career', label: 'Career', glyph: 'career' },
  { key: 'news', label: 'News', glyph: 'news' },
];

type Props = NativeStackScreenProps<RootStackParamList, 'PlayerDetail'>;

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

// Same event taxonomy NewsScreen badges with — tone here maps to "good /
// bad / neutral" per coridian_'s ask rather than News's own icon set:
// speculative always reads as "pending" regardless of event type, since an
// unconfirmed injury or trade rumor isn't yet a confirmed positive/negative.
function newsImpactColor(colors: ThemeColors): Record<string, string> {
  return {
    'injury/status': colors.danger,
    transaction: colors.textSecondary,
    'role/depth chart': colors.success,
    'off-field/drama': colors.danger,
  };
}

const NEWS_IMPACT_LABEL: Record<string, string> = {
  'injury/status': 'Injury News',
  transaction: 'Transaction',
  'role/depth chart': 'Role Change',
  'off-field/drama': 'Off-Field News',
};

function NewsImpactBadge({ items, onPress }: { items: NewsItem[]; onPress: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (items.length === 0) return null;
  const top = items[0];
  const pending = top.speculative;
  const color = pending ? colors.premium : newsImpactColor(colors)[top.event_type ?? ''] ?? colors.textSecondary;
  const label = pending ? 'Pending' : NEWS_IMPACT_LABEL[top.event_type ?? ''] ?? 'In The News';
  // "Pending" reads as an unresolved/awaiting-confirmation state (matches the
  // concept sheet's action-row pill for this exact case) — a clock icon says
  // that more clearly than the newspaper glyph confirmed news items keep.
  const icon: IoniconName = pending ? 'time-outline' : 'newspaper-outline';
  return (
    <PressableScale
      style={[styles.newsImpactBadge, { borderColor: color, backgroundColor: `${color}1F` }]}
      onPress={onPress}
    >
      <Ionicons name={icon} size={13} color={color} />
      <AppText style={[styles.newsImpactText, { color }]}>{label}</AppText>
      <Icon name="chevron-right" size="sm" color={color} />
    </PressableScale>
  );
}

function NewsImpactModal({
  visible,
  items,
  onClose,
}: {
  visible: boolean;
  items: NewsItem[];
  onClose: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <SheetModal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <SwipeDismissCard style={styles.modalCard} onDismiss={onClose}>
          <View style={styles.modalHeaderRow}>
            <AppText style={styles.modalTitle}>In The News</AppText>
            <PressableScale onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
              <Icon name="close" size="lg" color={colors.textSecondary} />
            </PressableScale>
          </View>
          <SheetScrollView style={styles.modalScroll}>
            {items.map((item, index) => (
              <PressableScale
                key={item.link ?? `${item.title}-${index}`}
                style={styles.modalArticle}
                onPress={() => {
                  if (item.link) void Linking.openURL(item.link);
                }}
              >
                {item.speculative ? <AppText style={styles.modalSpeculative}>Unconfirmed / speculative</AppText> : null}
                <AppText style={styles.modalArticleTitle}>{item.title}</AppText>
                {item.summary ? <AppText style={styles.modalArticleSummary}>{item.summary}</AppText> : null}
                {item.source ? <AppText style={styles.modalArticleSource}>Source: {item.source}</AppText> : null}
              </PressableScale>
            ))}
          </SheetScrollView>
        </SwipeDismissCard>
      </View>
    </SheetModal>
  );
}

/** Real start/sit read, not a new computation — the same
 * suggest_optimal_lineup pass My Team and Matchup already run against the
 * caller's own roster, just looked up for this one player. Omitted
 * entirely (not a guess) when the player isn't found on the caller's
 * roster at all — a free agent or an opponent's player has no "should you
 * start them" answer on this account. */
interface RosterRecommendation {
  isStarter: boolean;
  player: LineupPlayer;
}

function findRosterRecommendation(
  starters: LineupPlayer[],
  bench: LineupPlayer[],
  playerId: string,
): RosterRecommendation | null {
  const starter = starters.find((p) => p.player_id === playerId);
  if (starter) return { isStarter: true, player: starter };
  const benched = bench.find((p) => p.player_id === playerId);
  if (benched) return { isStarter: false, player: benched };
  return null;
}

/** Whether this row's own STARTER/BENCH verdict would repeat the gold
 * "STARTER" tier pill PlayerTags already renders one row above. playerTier.ts
 * defines a real `tierId === 'starter'` tier, distinct from `impact_starter` /
 * `contributor` / etc. — only that exact id collides, so this checks the
 * caller's already-resolved `tierIdentity.tierId` directly rather than a
 * label string, and only when this player is ALSO the recommended starter
 * (the bench case never collides with anything PlayerTags renders). */
function isRosterRecStarterDuplicate(rec: RosterRecommendation, tierId: string): boolean {
  return rec.isStarter && tierId === 'starter';
}

/** Eyebrow label for the roster-rec InsightRow — omitted entirely in the one
 * collision case above (rec.isStarter tier STARTER pill already covers it).
 * BENCH is untouched; there's no pill it could collide with. */
function rosterRecLabel(rec: RosterRecommendation, tierId: string): string | null {
  if (isRosterRecStarterDuplicate(rec, tierId)) return null;
  return rec.isStarter ? 'STARTER' : 'BENCH';
}

function rosterRecommendationDetail(rec: RosterRecommendation, tierId: string): string {
  if (rec.isStarter) {
    const slot = rec.player.slot ? ` at ${rec.player.slot}` : '';
    // Recommendation-clarity audit: rosterRecTone (below) colors this whole
    // row amber/red whenever the starter carries an injury_label (caution)
    // or is ruled_out (danger) — but this line previously always showed
    // opportunity_label instead, so a caution/danger-colored row could read
    // with no visible reason at all, or a routine opportunity note that had
    // nothing to do with the color. Prefer the injury reason — the actual
    // thing driving the color — falling back to the opportunity note only
    // for a clean, healthy (success/neutral) starter. Both fields were
    // already fetched for this same object; no new data or computation.
    const why = rec.player.injury_label || rec.player.opportunity_label;
    // Collision case: the STARTER eyebrow above is suppressed (see
    // rosterRecLabel), so this headline is this row's entire message — lead
    // straight into the slot/reason instead of the fuller "...on your
    // roster" phrasing used when the eyebrow is still there to carry that.
    if (isRosterRecStarterDuplicate(rec, tierId)) {
      return `Suggested starter${slot}${why ? `: ${why}` : ''}`;
    }
    return `Suggested starter${slot} on your roster${why ? `: ${why}` : ''}`;
  }
  return `Not in your suggested starting lineup this week${
    rec.player.injury_label ? `: ${rec.player.injury_label}` : ''
  }`;
}

type RosterRecTone = 'success' | 'caution' | 'danger' | 'neutral';

/** Real state read over the same LineupPlayer fields Waivers/My Team already
 * expose — never a new computation. `ruled_out` (confirmed unavailable, e.g.
 * Out/IR/PUP) is always the strongest signal regardless of starter/bench; a
 * suggested starter still carrying a weekly injury tag (Questionable, not
 * ruled out) reads as caution rather than a flat "all clear" green; a clean
 * starter is success; a healthy bench call is neutral. Replaces the old
 * two-state (green starter / gray bench) read with the four real states
 * coridian_ asked for. */
function rosterRecTone(rec: RosterRecommendation): RosterRecTone {
  if (rec.player.ruled_out) return 'danger';
  if (rec.isStarter) return rec.player.injury_label ? 'caution' : 'success';
  return 'neutral';
}

function rosterRecToneColor(tone: RosterRecTone, colors: ThemeColors): string {
  if (tone === 'success') return colors.success;
  if (tone === 'caution') return colors.premium;
  if (tone === 'danger') return colors.danger;
  return colors.textTertiary;
}

// Derived from modules.rankings.AGE_CURVE_CONTROL_POINTS server-side — the
// same age curve already discounting this player's dynasty value, not a
// separately invented projection. See QuickViewStats.prime_window.
function primeWindowLabel(window: QuickViewStats['prime_window']): string | null {
  if (!window) return null;
  const range = `${Math.round(window.start_age)}–${Math.round(window.end_age)}`;
  if (window.status === 'before') return `Enters Prime · ${range}`;
  if (window.status === 'after') return `Past Prime · ${range}`;
  return `In Prime · ${range}`;
}

function primeWindowColor(status: 'before' | 'in' | 'after', colors: ThemeColors): string {
  if (status === 'in') return colors.successText;
  if (status === 'before') return colors.accentSoft;
  return colors.textTertiary;
}

function StatCell({
  label,
  value,
  percentile,
  icon,
}: {
  label: string;
  value: string | number | null;
  percentile?: number | null;
  /** Small glyph before the label — same per-stat glyph treatment MetricCard
   * tiles use (coridian_'s "glyph icons for receptions, targets, ... stuff
   * like that" ask), kept optional so Bio/Career/Model's plain StatGrid
   * rows (no icon mapping) render exactly as before. */
  icon?: IoniconName;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const display = value === null || value === undefined || value === '' ? '—' : value;
  const pctl = percentileLabel(percentile);
  return (
    <View style={styles.statCell}>
      <View style={styles.statCellLabelRow}>
        {icon ? <Ionicons name={icon} size={11} color={colors.accent} style={styles.statCellLabelIcon} /> : null}
        <AppText style={styles.statCellLabel} numberOfLines={1}>
          {label}
        </AppText>
      </View>
      <View style={styles.statCellValueRow}>
        <AppText style={styles.statCellValue} numberOfLines={1}>
          {display}
        </AppText>
        {pctl ? (
          <View style={styles.statCellPercentileRow}>
            <Ionicons name={percentileTrendIcon(percentile)!} size={11} color={percentileColor(percentile, colors)} />
            <AppText style={[styles.statCellPercentile, { color: percentileColor(percentile, colors) }]} numberOfLines={1}>
              {pctl}
            </AppText>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function StatGrid({
  items,
}: {
  items: Array<{ label: string; value: string | number | null; percentile?: number | null; icon?: IoniconName }>;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.statGrid}>
      {items.map((item, index) => (
        <StatCell
          key={`${item.label}-${index}`}
          label={item.label}
          value={item.value}
          percentile={item.percentile}
          icon={item.icon}
        />
      ))}
    </View>
  );
}




// Per-stat glyph icons (coridian_'s Discord ask: "we need glyph icons for
// things like receptions, targets, receiving touchdowns, yards, and stuff
// like that") — the section headers (Fantasy Output/Production/Receiving/
// Usage/Efficiency) already carry an icon via AnalyticsSection; this is the
// same treatment one level down, on each individual stat tile's label.
// Keyed by the exact label text the backend already renders (see
// modules/player_quick_view.py's `_key_stats`/`_efficiency_stats`/
// `_fantasy_stats` and modules/player_profile_ui.py's
// PLAYER_PROFILE_STAT_GROUPS), so it applies uniformly across every
// position's tiles (QB passing, RB rushing, WR/TE receiving, shared
// per-game/per-touch rates, fantasy scoring, college) rather than being
// re-derived per position. A label missing here just renders with no icon —
// never a guessed glyph.
const STAT_LABEL_ICONS: Record<string, IoniconName> = {
  Games: 'calendar-outline',
  Season: 'calendar-outline',
  College: 'school-outline',
  'Pass Att': 'send-outline',
  'Pass Yards': 'trending-up-outline',
  'Pass TDs': 'trophy-outline',
  'Rush Att': 'walk-outline',
  'Carries/Gm': 'walk-outline',
  'Rush Yards': 'trending-up-outline',
  'Yards/Carry': 'trending-up-outline',
  'Rush TDs': 'trophy-outline',
  Targets: 'locate-outline',
  'Targets/Gm': 'locate-outline',
  Receptions: 'hand-left-outline',
  'Rec/Gm': 'hand-left-outline',
  'Rec Yards': 'trending-up-outline',
  'Yards/Catch': 'trending-up-outline',
  'Yards/Route': 'trending-up-outline',
  'Rec TDs': 'trophy-outline',
  Dominator: 'flash-outline',
  PPR: 'stats-chart-outline',
  'Half PPR': 'stats-chart-outline',
  Standard: 'stats-chart-outline',
  'Fantasy Points': 'stats-chart-outline',
  'PPR PPG': 'speedometer-outline',
};

function statLabelIcon(label: string): IoniconName | undefined {
  return STAT_LABEL_ICONS[label];
}



/**
 * Fidelity fix vs. both concept sheets: neither ever wraps a 3-4 metric
 * analytics group into a 2x2 grid — RB's Fantasy Scoring and Efficiency each
 * render 4 cards in a single row, QB's Production renders 3 — whereas
 * MetricCard's own default `minWidth: '46%'` (unchanged here, still used by
 * every other caller — Dashboard, My Team, Team Roster, Player Compare)
 * always wraps a group of 3+ into multiple rows. This only overrides sizing
 * per-instance via the `style` prop MetricCard already documents for exactly
 * this purpose, so no shared-component default changes. Groups of 1-2 keep
 * the original two-up sizing.
 *
 * 5+ (coridian_: RB's 5-item Production — Games/Rush Att/Rush Yards/Rush
 * TDs/Targets — and a receiving back's 5-item Efficiency — Targets/Gm,
 * Rec/Gm, Yards/Catch, Carries/Gm, Yards/Carry all present — both used to
 * fall through to the 2-up default above, which renders 2+2+1: a trailing
 * row with one half-empty tile, three rows total where coridian_ wants
 * "1 or 2 rows"). Every count here is data-driven server-side (see
 * player_quick_view.py's `_key_stats`/`_efficiency_stats`) and varies by
 * position and season, so rather than hardcode a 5-item layout, pick
 * whichever of 3 or 4 columns divides the group without leaving a 1-tile
 * orphan row, trying 4 (denser) first: 5 -> 3+2, 6 -> 4+2, 7 -> 4+3,
 * 8 -> 4+4. If neither avoids an orphan (e.g. 9), 3 columns loses fewer
 * tiles to the trailing row than 4 would at the same count.
 */
function metricGroupCardStyle(count: number): { minWidth: number; flexBasis: `${number}%` } {
  if (count === 3) return { minWidth: 88, flexBasis: '31%' };
  if (count === 4) return { minWidth: 76, flexBasis: '23%' };
  if (count >= 5) {
    if (count % 4 !== 1) return { minWidth: 76, flexBasis: '23%' };
    return { minWidth: 88, flexBasis: '31%' };
  }
  return { minWidth: 120, flexBasis: '46%' };
}

function BioSection({ bio }: { bio: QuickViewBio }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const rows = bioRows(bio);
  if (rows.length === 0) return null;

  return (
    <Surface padding="none" style={[styles.cardSpaced]}>
      <View style={styles.bioHeading}>
        <SectionHeading title="Bio" icon="person-outline" />
      </View>
      {rows.map((row, index) => (
        <ListRow key={row.label} title={row.label} value={row.value} divider={listRowDivider(index, rows.length)} />
      ))}
    </Surface>
  );
}

function CareerSeasonCard({
  season,
  expanded,
  onToggle,
}: {
  season: CareerSeason;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const label = `${season.season} ${season.current_season ? 'Regular Season (in progress)' : 'Regular Season'}`;
  return (
    <GlassCard radius="md" padding="lg" style={[styles.cardSpaced]}>
      <PressableScale style={styles.seasonCardHeader} onPress={onToggle} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ expanded }}>
        <SectionHeading title={label} icon="calendar-outline" />
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textTertiary} />
      </PressableScale>
      <Collapse open={expanded}>
        {season.key_stats.length > 0 ? (
          <StatGrid items={season.key_stats.map((item) => ({ label: item.label, value: item.value || null }))} />
        ) : (
          <AppText style={styles.notice}>No stats recorded for this season.</AppText>
        )}
      </Collapse>
    </GlassCard>
  );
}

// Player Quick View's own `stats.seasons` is a single-current-season tuple
// by design (see player_quick_view.py's docstring) — the same limitation
// TrendsSection above already worked around for the points-by-week chart.
// This fetches the real multi-season resume from its own endpoint instead
// of reusing quick-view's stats, so a veteran's prior years actually show
// up here rather than only ever rendering the current season.
//
// Every past season used to render fully expanded at once — with several
// years of history that's a wall of stat grids to scroll past just to
// compare two seasons. Only the most recent stays open by default; older
// ones collapse to just their header until tapped.
function CareerSection({ playerId }: { playerId: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [expandedIndex, setExpandedIndex] = useState(0);
  // A failed read is an error with Retry (lib/loadState.ts), never "no history".
  const { state, retry } = useRefreshableLoad(() => api.getPlayerCareer(playerId).then((r) => r.seasons), playerId, 0, "Couldn't load this player's career.");
  const seasons = loadData(state);

  if (state.status === 'error') {
    return <ErrorState title="Couldn't load the career" message={state.message} onRetry={retry} compact />;
  }
  if (seasons === null) {
    // Shaped like the two most recent CareerSeasonCard entries (header +
    // stat-tile grid) rather than a bare spinner floating above an
    // otherwise-empty tab.
    return (
      <>
        <SkeletonCard rows={4} />
        <SkeletonCard rows={4} style={styles.cardSpaced} />
      </>
    );
  }
  if (seasons.length === 0) {
    return <AppText style={styles.notice}>No season history available for this player yet.</AppText>;
  }
  return (
    <>
      {seasons.map((season, index) => (
        <CareerSeasonCard
          key={season.season}
          season={season}
          expanded={expandedIndex === index}
          onToggle={() => setExpandedIndex(expandedIndex === index ? -1 : index)}
        />
      ))}
    </>
  );
}

/** One real game row: week, opponent, home/away, and whatever the market
 * has actually published for it — a final score once played, otherwise
 * the real spread/total (never estimated) or a plain "not posted yet"
 * note when the market hasn't priced that week yet. */
/** Tough defense = bad matchup for this player's offense (danger/red);
 * weak defense = good matchup (success/green); average or unranked (not
 * enough completed games yet) stays the normal text color. Never used for
 * anything but this display — see nfl_schedule.team_defense_strength's own
 * docstring for why this is real points-allowed data, not a per-player
 * grade. */
function defenseTierColor(tier: ScheduleWeek['opponent_defense_tier'], colors: ThemeColors): string {
  if (tier === 'tough') return colors.danger;
  if (tier === 'weak') return colors.success;
  return colors.textPrimary;
}

/**
 * The far-right projection slot for one schedule row —
 * modules.player_projections.project_player_week's output, already null on
 * the API for a played or bye week (the row already answers those two
 * cases elsewhere), so this only ever has something to say for an upcoming
 * game. `"ok"` renders a compact point estimate labeled "PROJ" (never
 * confusable with the real "Final: X-Y" line played weeks show); a
 * meaningful non-"ok" status renders a short muted note instead of a
 * number; anything else (e.g. `unsupported_position`, or no projection
 * object at all) renders nothing — this is supporting detail, not a second
 * dominant metric on the row.
 */
function scheduleProjectionDisplay(
  projection: ScheduleWeek['projection'],
): { value: string | null; note: string | null } {
  if (!projection) return { value: null, note: null };
  if (projection.status === 'ok' && projection.point_estimate != null) {
    return { value: projection.point_estimate.toFixed(1), note: null };
  }
  if (projection.status === 'insufficient_player_data') return { value: null, note: 'No projection yet' };
  if (projection.status === 'no_opponent' || projection.status === 'no_schedule_data') {
    return { value: null, note: 'No projection yet' };
  }
  return { value: null, note: null };
}

function ScheduleRow({ week }: { week: ScheduleWeek }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const spreadText =
    week.spread_line != null
      ? week.spread_line < 0
        ? `Favored by ${Math.abs(week.spread_line).toFixed(1)}`
        : week.spread_line > 0
          ? `Underdog by ${week.spread_line.toFixed(1)}`
          : 'Even'
      : null;
  const projection = scheduleProjectionDisplay(week.projection);
  return (
    <View style={styles.scheduleRow}>
      <View style={styles.scheduleWeekCol}>
        <AppText style={styles.scheduleWeekLabel}>Week {week.week}</AppText>
      </View>
      <View style={styles.scheduleOpponentCol}>
        {week.bye ? (
          <AppText style={styles.scheduleBye}>BYE</AppText>
        ) : (
        <AppText
          style={[styles.scheduleOpponent, { color: defenseTierColor(week.opponent_defense_tier, colors) }]}
          numberOfLines={1}
        >
          {week.is_home ? 'vs' : '@'} {week.opponent}
        </AppText>
        )}
        {week.bye ? null : week.played ? (
          <AppText style={styles.scheduleDetail}>
            Final: {week.team_score != null ? Math.round(week.team_score) : '—'}-
            {week.opponent_score != null ? Math.round(week.opponent_score) : '—'}
          </AppText>
        ) : spreadText || week.total_line != null ? (
          <AppText style={styles.scheduleDetail}>
            {spreadText}
            {spreadText && week.total_line != null ? ' · ' : ''}
            {week.total_line != null ? `O/U ${week.total_line}` : ''}
          </AppText>
        ) : (
          <AppText style={styles.scheduleDetailMuted}>Line not posted yet</AppText>
        )}
        <ProjectionWeatherChip weather={week.projection?.weather} />
      </View>
      {projection.value ? (
        <View style={styles.scheduleProjectionCol}>
          <AppText style={styles.scheduleProjectionLabel} numberOfLines={1}>
            PROJ
          </AppText>
          <AppText style={styles.scheduleProjectionValue} numberOfLines={1}>
            {projection.value}
          </AppText>
        </View>
      ) : projection.note ? (
        <View style={styles.scheduleProjectionCol}>
          <AppText style={styles.scheduleProjectionMuted}>
            {projection.note}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

function ScheduleSection({ playerId }: { playerId: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { state, retry } = useRefreshableLoad(() => api.getPlayerSchedule(playerId).then((r) => r.weeks), playerId, 0, "Couldn't load this player's schedule.");
  const weeks = loadData(state);

  if (state.status === 'error') {
    return <ErrorState title="Couldn't load the schedule" message={state.message} onRetry={retry} compact />;
  }
  if (weeks === null) {
    // Row-shaped — matches ScheduleRow's own avatar-less row layout better
    // than a lone centered spinner over empty space.
    return (
      <GlassCard radius="md" padding="lg">
        {Array.from({ length: 5 }, (_, index) => (
          <SkeletonRow key={index} />
        ))}
      </GlassCard>
    );
  }
  if (weeks.length === 0) {
    return <AppText style={styles.notice}>No schedule available for this player's team yet.</AppText>;
  }
  return (
    <GlassCard radius="md" padding="lg">
      <AppText style={styles.scheduleDisclaimer}>
        Real opponent, market lines, and opponent defense strength (from actual points allowed).
        They are never used to adjust this player's value or rankings.
      </AppText>
      {weeks.map((week) => (
        <ScheduleRow key={week.week} week={week} />
      ))}
    </GlassCard>
  );
}

/** Same opportunity_label real string Waivers/My Team already show (never
 * a new value computed here) — colored by the same good/caution/bad read
 * those screens imply through context, so it reads as an "insight chip"
 * at a glance instead of plain gray label text. */
function opportunityChipColor(label: string | null | undefined, colors: ThemeColors): string {
  const normalized = (label ?? '').toLowerCase();
  if (!normalized) return colors.textSecondary;
  if (normalized.includes('elite') || normalized.includes('strong')) return colors.success;
  if (normalized.includes('risk') || normalized.includes('committee') || normalized.includes('backup')) {
    return colors.premium;
  }
  if (normalized.includes('out') || normalized.includes('buried')) return colors.danger;
  return colors.textSecondary;
}

function workloadTrendColor(colors: ThemeColors): Record<string, string> {
  return {
    rising: colors.success,
    climbing: colors.success,
    increasing: colors.success,
    // modules/rankings.py's real workload_trend values for a role that is
    // actually declining or has no live path to touches (a confirmed,
    // multi-week recency read for "cooling"; depth-chart/competition
    // pressure for "fragile"/"blocked") — these three used to miss this map
    // entirely and fall back to the neutral textSecondary color below, so a
    // player whose usage was genuinely cooling off rendered identically to
    // one whose role was merely "Stable." "falling"/"declining"/"decreasing"
    // are kept too in case the vocabulary ever changes, but the backend
    // never actually emits them today.
    cooling: toneColor(colors, 'negative'),
    fragile: toneColor(colors, 'negative'),
    blocked: toneColor(colors, 'negative'),
    falling: toneColor(colors, 'negative'),
    declining: toneColor(colors, 'negative'),
    decreasing: toneColor(colors, 'negative'),
  };
}

/**
 * Up/down/flat read off the same workload_trend word workloadTrendColor
 * keys on. "Stable"/"Contingent"/"Unknown"/"No Team" are deliberately flat:
 * the previous caller logic only distinguished "rising" from everything
 * else, so a Stable role rendered as "Role trending down" — the exact same
 * false-decline headline a genuinely Cooling/Fragile/Blocked role got, with
 * no way to tell them apart.
 */
function workloadTrendDirection(trendKey: string): 'up' | 'down' | 'flat' {
  if (trendKey === 'rising' || trendKey === 'climbing' || trendKey === 'increasing') return 'up';
  if (
    trendKey === 'cooling' ||
    trendKey === 'fragile' ||
    trendKey === 'blocked' ||
    trendKey === 'falling' ||
    trendKey === 'declining' ||
    trendKey === 'decreasing'
  ) {
    return 'down';
  }
  return 'flat';
}

/**
 * The weekly-usage recency read, as a tinted chip. Purely a renderer: the
 * server has already decided this read is strong enough to state (see
 * UsageTrend / modules/rankings.py's recency_trend_display), so anything
 * non-null here gets shown, and nothing is re-thresholded client-side.
 */
function UsageTrendChip({ trend }: { trend: UsageTrend }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const rising = trend.direction === 'up';
  const tint = rising ? colors.success : toneColor(colors, 'negative');
  const tintMuted = rising ? colors.successMuted : colors.warningMuted;
  return (
    <View style={[styles.usageTrendChip, { backgroundColor: tintMuted, borderColor: tint }]}>
      <Ionicons name={rising ? 'arrow-up' : 'arrow-down'} size={12} color={tint} />
      <AppText style={[styles.usageTrendValue, { color: tint }]}>
        {trend.trend_pct > 0 ? '+' : ''}
        {trend.trend_pct}%
      </AppText>
      <AppText style={styles.usageTrendLabel} numberOfLines={1}>
        {trend.label.toLowerCase()} · {trend.confidence_label}
      </AppText>
    </View>
  );
}

/** Two real signals already computed server-side — model.workload_trend
 * (role direction) and model.usage_trend (weekly-recency read, with its own
 * confidence label). Renders each as the shared `InsightRow` (Magna Carta
 * §28's "short analytical conclusion" component — icon, eyebrow label,
 * headline, optional detail, optional chevron) grouped inside one surface
 * with an internal divider, rather than the page-local icon-circle chip
 * pair this used to be — the exact same "grouped rows, not card-per-item"
 * pattern InsightRow already formalizes for Dashboard/My Team. Never invents
 * a third row to fill the group. */
function InsightChipsRow({ model }: { model: QuickViewModel }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const trendKey = (model.workload_trend ?? '').toLowerCase();
  const trendColor = workloadTrendColor(colors)[trendKey] ?? colors.textSecondary;
  const trendDirection = workloadTrendDirection(trendKey);
  const rows: Array<{ key: string; icon: IoniconName; color: string; label: string; headline: string; detail: string }> = [];
  if (model.workload_trend) {
    rows.push({
      key: 'role',
      icon: trendDirection === 'up' ? 'trending-up' : trendDirection === 'down' ? 'trending-down' : 'remove-outline',
      color: trendColor,
      label: 'Role',
      headline:
        trendDirection === 'up'
          ? 'Role trending up'
          : trendDirection === 'down'
          ? 'Role trending down'
          : 'Role holding steady',
      detail: model.workload_trend,
    });
  }
  if (model.usage_trend) {
    const rising = model.usage_trend.direction === 'up';
    rows.push({
      key: 'usage',
      icon: rising ? 'flame' : 'alert-circle-outline',
      color: rising ? colors.success : toneColor(colors, 'negative'),
      label: 'Usage',
      headline: model.usage_trend.label,
      detail: model.usage_trend.detail,
    });
  }
  if (rows.length === 0) return null;
  return (
    <GlassCard radius="md" padding="lg" style={[styles.cardSpaced]}>
      {rows.map((row, index) => (
        <InsightRow
          key={row.key}
          icon={row.icon}
          color={row.color}
          label={row.label}
          headline={row.headline}
          detail={row.detail}
          last={index === rows.length - 1}
        />
      ))}
    </GlassCard>
  );
}

/**
 * Age's own, differently-signed chip — never run through the same
 * percentile-and-rating treatment SubRatingRow's five factors get.
 * model.age_score is a signed delta (age_curve_score - market_score when
 * native age data is absent, which is the common case — see
 * modules.player_quick_view's decision_fit_narrative docstring and
 * services.mobile_api_service._project_player_model), not a higher-is-
 * better percentile: positive means the age curve is adding value versus
 * pure market, negative means it's discounting it. Colored by sign
 * (success/amber/neutral) rather than the percentile ramp, and always
 * shows its own explicit +/- so it can't be misread as a plain rating.
 */
function AgeFactorChip({ label, value }: { label: string; value: number | null }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  const tint = rounded > 0 ? colors.successText : rounded < 0 ? colors.deltaDown : colors.textSecondary;
  const signed = rounded > 0 ? `+${rounded}` : String(rounded);
  return (
    <View style={[styles.ageChip, { backgroundColor: `${tint}26`, borderColor: `${tint}70` }]}>
      <AppText style={[styles.ageChipLabel, { color: tint }]} numberOfLines={1}>
        {label.toUpperCase()}
      </AppText>
      <AppText style={[styles.ageChipValue, { color: tint }]} numberOfLines={1}>
        {signed}
      </AppText>
    </View>
  );
}

/** The rating's parts, drawn inside the Overview tab's "Rating breakdown" row (which is the card and the title). */
function ModelSection({ model }: { model: QuickViewModel }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const trendKey = (model.workload_trend ?? '').toLowerCase();
  const trendColor = workloadTrendColor(colors)[trendKey] ?? colors.textSecondary;
  const trendDirection = workloadTrendDirection(trendKey);
  return (
    <View>
      {/* Market/Opportunity/Scarcity/Role/Durability — each a position
          percentile run through the same 0-99 curve and percentileColor
          tint as the headline OVR ring (see lib/subRatings + SubRatingRow),
          replacing the old flat StatGrid of raw, unitless composite-score
          numbers these five used to show. */}
      <SubRatingRow ratings={playerSubRatings(model)} />
      <View style={styles.modelSecondaryRow}>
        <AgeFactorChip label={model.age_score_label} value={model.age_score} />
      </View>
      <StatGrid
        items={[
          {
            label: 'Confidence',
            value: model.opportunity_confidence != null ? `${Math.round(model.opportunity_confidence)}%` : null,
          },
        ]}
      />
      {model.workload_trend ? (
        <View style={styles.trendRow}>
          <Ionicons
            name={
              trendDirection === 'up'
                ? 'trending-up-outline'
                : trendDirection === 'down'
                ? 'trending-down-outline'
                : 'remove-outline'
            }
            size={14}
            color={trendColor}
          />
          <AppText style={[styles.trendText, { color: trendColor }]}>Workload trend: {model.workload_trend}</AppText>
        </View>
      ) : null}
      {model.usage_trend ? (
        <View style={styles.usageTrendBlock}>
          <UsageTrendChip trend={model.usage_trend} />
          <AppText style={styles.usageTrendDetail}>{model.usage_trend.detail}</AppText>
        </View>
      ) : null}
    </View>
  );
}

/** Coarse good/neutral/bad read for the Snapshot card's Status cell —
 * purely a color hint over the same `player.status` string every list
 * screen already shows verbatim; never a second status computation. */
function statusTone(status: string | null | undefined): SnapshotItem['tone'] {
  // Whole-status match through the shared tone map (Active green; Inactive,
  // Injured Reserve, Suspended red) instead of substring checks like "ir".
  return injuryTone(status);
}

// injuryTone (Injury Status cell color) now lives in ../lib/injuryDisplay —
// pure and unit-tested there. See its docstring for why a null injury_status
// must never read as a confirmed "Healthy" success tone.

/** Shown in place of a value that is still being fetched for a player opened from a stub (never a blank). */
const LOADING_MARK = '...';

export default function PlayerDetailScreen({ route, navigation }: Props) {
  const notify = useNotice();
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  const { colors, isDark } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { player: routePlayer, leagueId, leagueName } = route.params;
  // The league-adjusted player this page fetches; merged with the route object into the one `player` every part reads.
  const [fetchedPlayer, setFetchedPlayer] = useState<RankedPlayer | null>(null);
  const [fetchSettled, setFetchSettled] = useState(false);
  const player = useMemo(() => resolvePlayer(routePlayer, fetchedPlayer), [routePlayer, fetchedPlayer]);
  const resolving = isResolvingPlayer(routePlayer, fetchSettled);
  // The same Value view as the screen this player was opened from (one lens per league, shared by every screen).
  const { lens, lensReady } = useValuationLens(leagueId);
  // Gates this query until the persisted AsyncStorage cache has finished
  // hydrating back into the in-memory QueryClient — same guard
  // Dashboard/Matchup/Teams/MyTeam use, so it never fires before last
  // session's cached response for this exact player is restored.
  const isRestoring = useIsRestoring();
  // Stats tab's main payload — the only one of this screen's many fetches
  // ported to `useQuery` so far (see queryKeys.ts's doc comment). Keyed by
  // player id only: getPlayerQuickView takes no other params that affect the
  // response, so revisiting the same player (even from a different league)
  // paints instantly from cache while a background refetch updates in place.
  // Every other per-tab/enrichment fetch below (news, rank, awards, roster
  // rec, GM targets) stays on its existing plain fetch-on-mount pattern.
  const quickViewQuery = useQuery({
    queryKey: queryKeys.playerQuickView(player.player_id),
    queryFn: () => api.getPlayerQuickView(player.player_id),
    enabled: !isRestoring,
  });
  // Value trend (stored daily rating snapshots, 365 days; the card slices 30 / 90 / 1Y) and the schedule behind the
  // "next up" tile. Both are enrichment: a failure leaves the card's honest note / the bye-week tile.
  const trendQuery = useQuery({
    queryKey: queryKeys.playerRatingHistoryYear(player.player_id),
    queryFn: () => api.getPlayerRatingHistory(player.player_id, 365),
    enabled: !isRestoring,
  });
  const scheduleQuery = useQuery({
    queryKey: queryKeys.playerSchedule(player.player_id),
    queryFn: () => api.getPlayerSchedule(player.player_id),
    enabled: !isRestoring,
  });
  const pull = usePullRefresh(() => Promise.all([quickViewQuery.refetch(), trendQuery.refetch(), scheduleQuery.refetch()]));
  const stats: QuickViewStats | null = quickViewQuery.data?.stats ?? null;
  const model: QuickViewModel | null = quickViewQuery.data?.model ?? null;
  const bio: QuickViewBio | null = quickViewQuery.data?.bio ?? null;
  // No data at all yet (neither a persisted cache hit nor a prior in-memory
  // fetch) — the one case that still needs the skeleton below. A failed
  // background refetch after data already painted never reverts this to
  // true, same as Dashboard/Matchup/Teams/MyTeam.
  const loading = isRestoring || quickViewQuery.isPending;
  const [activeTab, setActiveTab] = useState<DetailTab>(route.params.initialTab ?? 'overview');
  // The tab bar sits on the page until it reaches the header; only then does it take the header's own glass, edge to edge, so rows
  // passing under it stay out of the labels without a box around the tabs.
  const pageRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const tabBarY = useRef(0);
  const [tabsPinned, setTabsPinned] = useState(false);
  const onPageScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    reportFooterScroll(e);
    setTabsPinned(tabBarY.current > 0 && e.nativeEvent.contentOffset.y > tabBarY.current);
  };
  const selectTab = (tab: DetailTab) => {
    setActiveTab(tab);
    // Changing tabs far down the page starts the new tab at its top, right under the pinned tabs.
    if (tabsPinned) pageRef.current?.scrollTo({ y: tabBarY.current, animated: false });
  };
  const [explorer, setExplorer] = useState<{ key: string; label: string } | null>(null);
  // Tiles with a percentile open the Percentile Explorer; others stay plain.
  const openExplorerPlayer = (other: ExplorerPlayer) => {
    setExplorer(null);
    navigation.push('PlayerDetail', {
      player: {
        player_id: other.player_id,
        name: other.name,
        position: other.position,
        team: other.team || null,
        age: null,
        status: null,
        injury_status: null,
        tier: null,
        score: null,
        overall_rank: null,
        position_rank: null,
        rank_unavailable_reason: null,
        opportunity_label: null,
      },
      leagueId,
      leagueName,
    });
  };
  const [awards, setAwards] = useState<PlayerAward[]>([]);
  const [watching, setWatching] = useState<boolean | null>(null);
  const [watchBusy, setWatchBusy] = useState(false);
  const [untouchable, setUntouchable] = useState(false);
  const [untouchableBusy, setUntouchableBusy] = useState(false);
  const [rosterRec, setRosterRec] = useState<RosterRecommendation | null>(null);
  const [rank, setRank] = useState({
    overall_rank: routePlayer.overall_rank,
    position_rank: routePlayer.position_rank,
    rank_unavailable_reason: routePlayer.rank_unavailable_reason,
  });
  const [newsItems, setNewsItems] = useState<NewsItem[]>([]);
  const [newsModalOpen, setNewsModalOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  // "Add to Trade" / "Find trades" (tap-depth audit #1/#2) — shown only once
  // ownership is known: Add to Trade for any rostered player, Find trades
  // only for the user's own.
  const { ownership: rosterOwnership, teamNameByRosterId } = useRosterOwnershipWithTeams(leagueId);
  const tradeShortcuts = tradeShortcutsFor(player.player_id, rosterOwnership);
  const leagueStatus = playerLeagueStatus(player.player_id, rosterOwnership, teamNameByRosterId);
  // Overall + Snapshot module: collapsed by default, tapping the hero's OVR
  // ring reveals the Snapshot detail in place (coridian_, Discord — "if you
  // tap on the overall, it gives you the expanded information") instead of
  // the Snapshot card always sitting below the tab bar taking up space.
  const [snapshotExpanded, setSnapshotExpanded] = useState(false);

  useScreenHeaderTitle(navigation, player.name ?? 'Player');

  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <LeagueHeaderMenu leagueId={leagueId} leagueName={leagueName} />
      ),
    });
  }, [navigation, leagueId, styles]);

  useEffect(() => {
    let cancelled = false;
    api
      .getPlayerNews(player.player_id, 5, { groupDuplicates: true })
      .then((result) => {
        if (!cancelled) setNewsItems(result.items);
      })
      .catch(() => {
        // Best-effort enrichment — no badge shows if this fails.
      });
    return () => {
      cancelled = true;
    };
  }, [player.player_id]);

  useEffect(() => {
    // Several callers (Waivers, MyTeam, Trade Hub) only ever have a lean
    // player shape with no rank fields to pass in route params, so this
    // screen always fetches the real league-adjusted rank itself instead of
    // trusting whatever (if anything) the tapped-from screen supplied.
    if (!lensReady) return undefined;
    let cancelled = false;
    api
      .getPlayerRankInLeague(leagueId, player.player_id, { lens })
      .then((result) => {
        if (cancelled) return;
        setFetchSettled(true);
        setFetchedPlayer(result.player ?? null);
        if (!result.player) {
          // A bare "—" with no explanation read as a broken/glitched load
          // (coridian_: "occasional glitch where it doesn't load the
          // information") when this is really just a player outside the
          // current rankings pool (recently signed, practice squad, etc.)
          // — say so instead of leaving the dash unexplained.
          setRank({
            overall_rank: null,
            position_rank: null,
            rank_unavailable_reason: "Not enough current data to rank this player yet.",
          });
          return;
        }
        setRank({
          overall_rank: result.player.overall_rank,
          position_rank: result.player.position_rank,
          rank_unavailable_reason: result.player.rank_unavailable_reason,
        });
      })
      .catch(() => {
        if (!cancelled) setFetchSettled(true);
        // A real network/request failure — keep whatever the route params
        // already had (often nothing) rather than asserting a specific
        // reason we don't actually know; this is an enrichment fetch, not
        // a blocking one.
      });
    return () => {
      cancelled = true;
    };
  }, [leagueId, lens, lensReady, player.player_id]);

  useEffect(() => {
    let cancelled = false;
    api
      .getPlayerAwards(player.player_id)
      .then((result) => {
        if (!cancelled) setAwards(result.awards);
      })
      .catch(() => {
        // Awards are an enrichment — a failed fetch just omits the section.
      });
    return () => {
      cancelled = true;
    };
  }, [player.player_id]);

  useEffect(() => {
    if (!lensReady) return undefined;
    let cancelled = false;
    api
      .getLeagueMyTeam(leagueId, { lens })
      .then((result) => {
        if (cancelled || result.reason) return;
        setRosterRec(findRosterRecommendation(result.starters, result.bench, player.player_id));
      })
      .catch(() => {
        // Best-effort enrichment — omitting the card is the correct
        // fallback, never a guessed status.
      });
    return () => {
      cancelled = true;
    };
  }, [leagueId, lens, lensReady, player.player_id]);

  useEffect(() => {
    let cancelled = false;
    api
      .getGmTargets(leagueId)
      .then((result) => {
        if (cancelled) return;
        const target = result.targets.find((t) => t.player_id === player.player_id);
        setWatching(Boolean(target));
        setUntouchable(Boolean(target?.untouchable));
      })
      .catch(() => {
        if (!cancelled) setWatching(null);
      });
    return () => {
      cancelled = true;
    };
  }, [leagueId, player.player_id]);

  const toggleWatch = async () => {
    if (watching === null || watchBusy) return;
    setWatchBusy(true);
    try {
      if (watching) {
        await api.removeGmTarget(leagueId, player.player_id);
        setWatching(false);
        setUntouchable(false);
      } else {
        const result = await api.addGmTarget(leagueId, player.player_id, 'player_detail');
        if (result.ok) {
          setWatching(true);
        } else if (result.reason === 'at_cap') {
          notify.alert(WATCHLIST_FULL_TITLE, watchlistFullText(result.cap, 'adding'));
        } else {
          notify.alert('Could not update Watchlist', 'Please try again in a moment.');
        }
      }
    } catch {
      notify.alert('Could not update Watchlist', 'Please try again in a moment.');
    } finally {
      setWatchBusy(false);
    }
  };

  const toggleUntouchable = async () => {
    if (untouchableBusy) return;
    const next = !untouchable;
    setUntouchableBusy(true);
    setUntouchable(next);
    try {
      const result = await api.setGmTargetUntouchable(leagueId, player.player_id, next);
      if (!result.ok) {
        setUntouchable(!next);
        notify.alert('Could not update untouchable', 'Please try again in a moment.');
      }
    } catch {
      setUntouchable(!next);
      notify.alert('Could not update untouchable', 'Please try again in a moment.');
    } finally {
      setUntouchableBusy(false);
    }
  };

  const copy = useExperienceCopy();
  const season = stats?.seasons[0];
  const tierIdentity = resolvePlayerTier(player.tier, isDark);
  // The 2K-style headline: one 0-99 read on the same value_score the
  // Snapshot card below already shows, percentiled inside the player's
  // position by the same backend machinery as the per-stat percentiles on
  // the Stats tab. Null (too thin a pool to rank against) renders nothing —
  // the hero just falls back to the plain portrait it had before.
  const rawOverall = stats?.overall_rating;
  const overallRating =
    rawOverall === null || rawOverall === undefined || !Number.isFinite(rawOverall)
      ? null
      : rawOverall;

  const tags: PlayerTagSpec[] = [];
  // The tier is the archetype pill under the headshot (PlayerHero), so it
  // isn't repeated as a tag here.
  if (stats?.prime_window) {
    tags.push({
      key: 'prime',
      label: primeWindowLabel(stats.prime_window) ?? '',
      color: primeWindowColor(stats.prime_window.status, colors),
      variant: 'outline',
    });
  }
  if (player.opportunity_label) {
    tags.push({
      key: 'opportunity',
      label: player.opportunity_label,
      color: opportunityChipColor(player.opportunity_label, colors),
      variant: 'outline',
    });
  }

  const snapshotItems: SnapshotItem[] = [
    {
      key: 'overall_rank',
      label: 'Overall Rank',
      value: rank.overall_rank,
      descriptor: rank.overall_rank != null ? 'of all players' : null,
    },
    {
      key: 'position_rank',
      label: 'Position Rank',
      value: rank.position_rank,
      descriptor: rank.position_rank != null && player.position ? `of ${player.position}s` : null,
    },
    { key: 'age', label: 'Age', value: player.age ?? (resolving ? LOADING_MARK : null), emphasis: 'supporting' },
    { key: 'status', label: 'Status', value: player.status ?? (resolving ? LOADING_MARK : null), tone: statusTone(player.status), emphasis: 'supporting' },
    {
      key: 'injury',
      label: 'Injury Status',
      // No fabricated 'Healthy' fallback: a null injury_status (e.g. a
      // push-notification deep link, which only ever carries player_id/
      // name — see pushNotifications.ts's hand-built RankedPlayer) means we
      // have no injury data, not a confirmed clean bill of health.
      // PlayerSnapshotCard already renders null as a plain "—", same as
      // Status/Age/Rank above when unknown.
      value: player.injury_status ?? (resolving ? LOADING_MARK : null),
      tone: injuryTone(player.injury_status),
      emphasis: 'supporting',
    },
  ];

  const rosterRecToneValue = rosterRec ? rosterRecTone(rosterRec) : null;
  const rosterRecColor = rosterRecToneValue ? rosterRecToneColor(rosterRecToneValue, colors) : colors.textTertiary;
  // The website offers Watch only for a player who is not on your roster; a rostered player who is already watched keeps the toggle so he can be removed.
  const hasWatchControls = showWatchToggle(watching, rosterOwnership ? tradeShortcuts.canFindTrades : null);
  const hasNews = newsItems.length > 0;

  // Below the tag-pill row: three light rows, top to bottom, per the
  // Hierarchy Directive's prescribed Player Detail order (status/news before
  // primary actions) — de-boxed Roster Recommendation line (shared
  // InsightRow, no outer bordered card), then Injury/News on its own line,
  // then the action buttons. Replaces the old stacked rosterRecCard (a full
  // bordered+background box) plus one combined actionRow that also crammed
  // the news pill in alongside the buttons.
  const heroIdentityRows = (
    <>
      {leagueStatus && leagueStatus.kind !== 'mine' ? (
        <View style={styles.actionRow}>
          <ToneBadge
            label={playerLeagueStatusLabel(leagueStatus)}
            color={leagueStatus.kind === 'free_agent' ? colors.success : colors.accent}
            icon={leagueStatus.kind === 'free_agent' ? 'person-add-outline' : 'people-outline'}
          />
        </View>
      ) : null}
      <View style={styles.playerShareRow}>
        <PlayerTags tags={tags} />
        <PressableScale
          style={styles.playerShareButton}
          onPress={() => setShareOpen(true)}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={`Share ${player.name ?? 'this player'}'s card`}
        >
          <Ionicons name="share-outline" size={18} color={colors.textSecondary} />
        </PressableScale>
      </View>
    </>
  );
  // Bench advice, news, watchlist, compare and the trade shortcuts: one tidy group under the stat tiles (website order).
  const actionGroup = (
    <>
      {rosterRec ? (
        <InsightRow
          icon={rosterRec.isStarter ? 'checkmark-circle-outline' : 'remove-circle-outline'}
          color={rosterRecColor}
          label={rosterRecLabel(rosterRec, tierIdentity.tierId)}
          headline={rosterRecommendationDetail(rosterRec, tierIdentity.tierId)}
          last
        />
      ) : null}
      {hasNews ? (
        <View style={styles.newsRow}>
          <NewsImpactBadge items={newsItems} onPress={() => setNewsModalOpen(true)} />
        </View>
      ) : null}
      <View style={styles.actionRow}>
        {hasWatchControls ? (
          <>
            <PressableScale
              style={[styles.watchButton, watching && styles.watchButtonActive]}
              onPress={toggleWatch}
              disabled={watchBusy}
              accessibilityRole="button"
              accessibilityLabel={watching ? `Remove ${player.name ?? 'this player'} from your Watchlist` : `Add ${player.name ?? 'this player'} to your Watchlist`}
              accessibilityState={{ selected: Boolean(watching), busy: watchBusy }}
              testID="player-watch-button"
            >
              <AppText style={[styles.watchButtonText, watching && styles.watchButtonTextActive]}>
                {watching ? '★ Watching' : '☆ Add to Watchlist'}
              </AppText>
            </PressableScale>
            {watching ? (
              <PressableScale
                style={[styles.untouchableButton, untouchable && styles.untouchableButtonActive]}
                hitSlop={5}
                onPress={toggleUntouchable}
                disabled={untouchableBusy}
                accessibilityRole="button"
                accessibilityLabel={untouchable ? 'Remove untouchable flag' : 'Mark untouchable'}
              >
                <Ionicons
                  name={untouchable ? 'lock-closed' : 'lock-open-outline'}
                  size={16}
                  color={untouchable ? colors.background : colors.textSecondary}
                />
              </PressableScale>
            ) : null}
          </>
        ) : null}
        <PressableScale
          style={styles.compareButton}
          onPress={() => navigation.navigate('PlayerCompare', { player, leagueId, leagueName })}
          accessibilityRole="button"
          accessibilityLabel={`Compare ${player.name ?? 'this player'} with another player`}
          testID="player-compare-button"
        >
          <Ionicons name="swap-vertical-outline" size={14} color={colors.accent} />
          <AppText style={styles.compareButtonText}>Compare</AppText>
        </PressableScale>
      </View>
      {tradeShortcuts.canAddToTrade ? (
        <View style={styles.actionRow}>
          <PressableScale
            style={styles.compareButton}
            onPress={() =>
              navigation.push('Trades', { leagueId, leagueName, initialTab: 'make', tradePlayer: player })
            }
            accessibilityRole="button"
            accessibilityLabel={`Add ${player.name ?? 'this player'} to a trade`}
          >
            <Ionicons name="swap-horizontal-outline" size={14} color={colors.accent} />
            <AppText style={styles.compareButtonText}>Add to Trade</AppText>
          </PressableScale>
          {!tradeShortcuts.canFindTrades ? (
            <PressableScale
              style={styles.compareButton}
              onPress={() => navigation.push('TradeOffer', { leagueId, leagueName, playerId: player.player_id })}
              accessibilityRole="button"
              accessibilityLabel={`Build an offer for ${player.name ?? 'this player'}`}
            >
              <Ionicons name="hammer-outline" size={14} color={colors.accent} />
              <AppText style={styles.compareButtonText}>Build an offer</AppText>
            </PressableScale>
          ) : null}
          {tradeShortcuts.canFindTrades ? (
            <PressableScale
              style={styles.compareButton}
              onPress={() =>
                navigation.push('Trades', { leagueId, leagueName, initialTab: 'search', tradePlayer: player })
              }
              accessibilityRole="button"
              accessibilityLabel={`Find trades for ${player.name ?? 'this player'}`}
            >
              <Icon name="search" size="sm" color={colors.accent} />
              <AppText style={styles.compareButtonText}>Find trades</AppText>
            </PressableScale>
          ) : null}
        </View>
      ) : null}
    </>
  );

  // Built as an array (rather than a JSX fragment) so the segmented tab
  // bar's position can be computed dynamically and passed to the
  // ScrollView's `stickyHeaderIndices` — the brief asks for the subnav to
  // "remain easily accessible as the user scrolls" via a sticky treatment,
  // and the index has to reflect whatever actually rendered above it (the
  // rank-unavailable notice and the loading spinner are both conditional).
  const content: React.ReactNode[] = [];
  content.push(
    <PlayerHero
      info={
        <InfoMark
          label="value, score and tier"
          beginnerOnly
          lines={[
            `Value: ${copy.help('playerValue')}`,
            overallRating !== null ? `Overall: ${copy.help('overallRating')}` : null,
            player.tier ? `Tier (${tierIdentity.semanticLabel}): ${copy.help('playerTier')}` : null,
          ]}
        />
      }
      key="hero"
      playerId={player.player_id}
      tier={player.tier}
      tierLabel={player.tier ? tierIdentity.semanticLabel : null}
      tierColor={tierIdentity.color}
      name={player.name || quickViewQuery.data?.identity?.name || 'Unknown player'}
      position={player.position || quickViewQuery.data?.identity?.position}
      team={player.team || quickViewQuery.data?.identity?.team}
      age={player.age ?? quickViewQuery.data?.identity?.age ?? null}
      score={player.score ?? quickViewQuery.data?.identity?.value_score ?? null}
      valueNote={quickViewQuery.data?.identity?.value_note}
      byeWeek={quickViewQuery.data?.identity?.bye_week ?? null}
      onByeThisWeek={quickViewQuery.data?.identity?.on_bye_this_week ?? false}
      unavailable={quickViewQuery.data?.identity?.availability?.unavailable ?? false}
      rookie={rookieBadge(quickViewQuery.data?.bio)}
      // Overall and position rank are on the page without a tap, as on the website's header.
      overallRank={rank.overall_rank}
      positionRank={rank.position_rank}
      overallRating={overallRating}
      ringColor={overallRating !== null ? overallRatingColor(overallRating, colors) : colors.accent}
      usageTrend={model?.usage_trend ?? null}
      usageLoading={loading}
      usageLocked={model?.usage_profile?.gated === true}
      expanded={snapshotExpanded}
      onToggleExpand={overallRating !== null ? () => setSnapshotExpanded((value) => !value) : undefined}
    >
      {heroIdentityRows}
    </PlayerHero>,
  );
  // Snapshot (+ its rank-unavailable note) is tab-agnostic — same info
  // regardless of which tab is active — but per the more-authoritative QB
  // concept sheet (coridian_, 2026-09-25 follow-up), it renders BELOW the
  // segmented tab bar, not above it as the RB concept/previous fidelity pass
  // had it. Built once here and pushed at the right spot in each branch
  // below rather than duplicated.
  //
  // Per coridian_'s later "overall + snapshot, one module, tap to expand"
  // ask, this (and the rank-unavailable note that explains it) only
  // mounts once `snapshotExpanded` is true — toggled by tapping the OVR
  // ring in the hero above. Collapsed, it takes up no space at all; the
  // data itself is unchanged (same PlayerSnapshotCard, same snapshotItems).
  const snapshotNode = snapshotExpanded ? (
    <PlayerSnapshotCard
      key="snapshot"
      valueScore={player.score != null ? Math.round(player.score) : resolving ? LOADING_MARK : null}
      items={snapshotItems}
    />
  ) : null;
  const rankNoteNode = snapshotExpanded && rank.rank_unavailable_reason ? (
    <AppText key="rank-note" style={styles.notice}>
      {rank.rank_unavailable_reason}
    </AppText>
  ) : null;

  // The tabs sit right under the player and organize everything below them: nothing is stacked between the two, and every
  // section belongs to one tab. They stay in reach while the page scrolls (stickyHeaderIndices).
  const tabBarIndex = content.length;
  content.push(
    <View key="tabbar" style={styles.tabBarWrap} onLayout={(e) => { tabBarY.current = e.nativeEvent.layout.y; }} testID="player-tabs">
      {tabsPinned ? <HeaderBackdrop /> : null}
      <SegmentedTabBar options={TABS} active={activeTab} onChange={selectTab} />
    </View>,
  );
  if (snapshotNode) content.push(snapshotNode);
  if (rankNoteNode) content.push(rankNoteNode);

  // Overview: value trend, the headline tiles, what to do, then the compact reads.
  const overview: React.ReactNode[] = [];
  if (activeTab === 'overview') {
    const trend = trendQuery.data ?? null;
    overview.push(
      <PlayerTrendCard
        key="trend"
        points={trend?.points ?? []}
        status={trendQuery.isPending ? 'insufficient_history' : (trend?.status ?? 'unavailable')}
        firstDate={trend?.first_date}
        currentRating={overallRating}
        name={player.name ?? 'Player'}
      />,
    );
    if (!loading) {
      // The strip under the trend: workload, peak (this view has no trade price). The stat tiles follow.
      const usageTrend = model?.usage_trend ?? null;
      const strip = [
        // Value is in the header's tiles already: shown once.
        workloadTile(usageTrend ? (usageTrend.direction === 'up' ? 'Rising' : 'Easing') : player.opportunity_label),
        peakRatingTile(trend?.points ?? []),
      ].filter((tile): tile is PlayerTile => tile !== null);
      overview.push(<PlayerStatTiles key="strip" tiles={strip} />);
      const headline = headlineRows(stats ?? null, model?.usage_profile);
      const ppgRow = headline.find((row) => row.label === 'PPR PPG');
      const usageRow = headline.find((row) => row.label !== 'PPR PPG');
      const identity = quickViewQuery.data?.identity ?? null;
      const posForTiles = stats?.position ?? player.position ?? identity?.position ?? null;
      const tiles = [
        ppgTile({ value: ppgRow?.value, percentile: ppgRow?.percentile, position: posForTiles, season: season?.season ?? null }),
        usageTile(usageRow ? { label: usageRow.label, value: usageRow.value, percentile: usageRow.percentile, position: posForTiles } : null),
        last4Tile(model?.usage_trend ?? null),
        nextGameTile(scheduleQuery.data?.weeks ?? null, identity?.bye_week ?? null) ?? byeTile(identity?.bye_week ?? null),
      ].filter((tile): tile is PlayerTile => tile !== null);
      overview.push(<PlayerStatTiles key="tiles" tiles={tiles} />);
      // Actions sit under the stat tiles, before the section rows (website order); Compare is always there.
      overview.push(<GlassCard key="actions" testID="player-action-group"><View style={styles.actionGroup}>{actionGroup}</View></GlassCard>);
      const sections = playerSections({
        tier: player.tier,
        opportunityLabel: player.opportunity_label,
        decisionFit: model?.decision_fit_narrative,
        availabilityLabel: identity?.availability?.unavailable ? 'Out' : null,
        age: player.age ?? identity?.age ?? null,
        primeLabel: primeWindowLabel(stats?.prime_window ?? null),
        contract: bio?.contract_status || null,
        score: player.score ?? identity?.value_score ?? null,
      })
        // News is its own tab. This view has no trade price, so the last row is what the rating is made of.
        .filter((section) => section.id !== 'news')
        .map((section) => (section.id === 'trade' ? { ...section, title: 'Rating breakdown', summary: 'Market, opportunity, scarcity, role and durability' } : section));
      overview.push(
        <PlayerSectionRows
          key="sections"
          sections={sections}
          bodies={{
            scouting: (
              <>
                {model?.decision_fit_narrative ? <AppText style={styles.notice}>{model.decision_fit_narrative}</AppText> : null}
                {model?.depth_chart_note ? <AppText style={styles.notice}>{model.depth_chart_note}</AppText> : null}
                {tierOpportunityMismatchCaption(player.tier, player.opportunity_label) ? (
                  <AppText style={styles.notice}>{tierOpportunityMismatchCaption(player.tier, player.opportunity_label)}</AppText>
                ) : null}
                {!model?.decision_fit_narrative && !model?.depth_chart_note && !tierOpportunityMismatchCaption(player.tier, player.opportunity_label) ? (
                  <AppText style={styles.notice}>No scouting read for this player yet.</AppText>
                ) : null}
              </>
            ),
            contract: (
              <AppText style={styles.notice}>
                {[
                  player.age != null ? `Age ${player.age}` : null,
                  primeWindowLabel(stats?.prime_window ?? null),
                  bio?.years_in_league ? `Experience: ${bio.years_in_league}` : null,
                  bio?.draft_capital ? `Draft capital: ${bio.draft_capital}` : null,
                  bio?.contract_status ? `Contract: ${bio.contract_status}` : null,
                ]
                  .filter(Boolean)
                  .join('\n') || 'No contract or age details for this player yet.'}
              </AppText>
            ),
            trade: model ? <ModelSection model={model} /> : <AppText style={styles.notice}>No model breakdown available for this player yet.</AppText>,
          }}
        />,
      );
    }
    content.push(...overview);
  }

  // Only the Overview and Stats bodies wait for the quick view; Schedule, Career, News and Trends have their own reads and show at once.
  if (loading && (activeTab === 'overview' || activeTab === 'stats')) {
    // Card shapes stand in for the tab's body, so the page reads as "content is coming" under tabs that are already in place.
    content.push(
      <View key="loading" style={styles.statsSkeletonWrap}>
        <SkeletonBlock width={120} height={13} style={styles.statsSkeletonLabel} />
        <SkeletonCard rows={2} />
        <SkeletonCard rows={4} style={styles.cardSpaced} />
        <View style={styles.pairedRow}>
          <View style={styles.pairedCol}>
            <SkeletonCard rows={2} />
          </View>
          <View style={styles.pairedCol}>
            <SkeletonCard rows={2} />
          </View>
        </View>
      </View>,
    );
  } else {
    if (activeTab === 'stats' && season) {
      const position = (player.position ?? '').toUpperCase();
      // One coherent stats presentation (same rows and Percentile Explorer as
      // the quick view sheet): headline numbers, the Usage card, then season
      // stat cards. The legacy Usage tiles fold into the Usage card.
      const onExplore = (target: { key: string; label: string }) => setExplorer(target);
      content.push(
        <View key="stats-tab">
          <HeadlineTiles rows={headlineRows(stats ?? null, model?.usage_profile)} onExplore={onExplore} />
          <UsageBlock profile={model?.usage_profile} position={position} onExplore={onExplore} />
          {/* Percentiles compare this player only to other players at his
              position, over the season shown on each card header. */}
          <SeasonStatsRows stats={stats ?? null} usageProfile={model?.usage_profile} onExplore={onExplore} />
          {stats?.college_available && stats.college.length > 0 ? (
            <AnalyticsSection title="College" icon="school-outline">
              <View style={styles.metricGrid}>
                {stats.college.map((item, index) => (
                  <MetricCard
                    key={`${item.label}-${index}`}
                    label={item.label}
                    icon={statLabelIcon(item.label)}
                    value={item.value || null}
                    percentile={item.percentile}
                    style={metricGroupCardStyle(stats.college.length)}
                  />
                ))}
              </View>
            </AnalyticsSection>
          ) : null}
          {model ? <InsightChipsRow model={model} /> : null}
        </View>,
      );
    }

    if (activeTab === 'trends') {
      content.push(
        <GlassCard radius="md" padding="lg" key="trends-tab">
          <PlayerTrendsPanel playerId={player.player_id} yearsInLeague={bio?.years_in_league ?? null} />
        </GlassCard>,
      );
    }

    if (activeTab === 'schedule') {
      content.push(<ScheduleSection key="schedule-tab" playerId={player.player_id} />);
    }

    if (activeTab === 'career') {
      content.push(<CareerSection key="career-tab" playerId={player.player_id} />);
    }

    if (activeTab === 'news') {
      content.push(
        <PlayerNewsSection
          key="news-tab"
          playerId={player.player_id}
          availability={quickViewQuery.data?.identity?.availability ?? null}
        />,
      );
    }

    // Who he is and what he has won belong with his career.
    if (activeTab === 'career' && (awards.length > 0 || bio)) {
      content.push(
        <View key="awards-bio-row" style={styles.awardsBioRow}>
          {awards.length > 0 ? (
            <View style={styles.awardsBioCol}>
              <AwardsStrip awards={awards} />
            </View>
          ) : null}
          {bio ? (
            <View style={styles.awardsBioCol}>
              <BioSection bio={bio} />
            </View>
          ) : null}
        </View>,
      );
    }
    if (quickViewQuery.isError && !quickViewQuery.data) {
      // The player's main read failed and nothing was cached: say so with a way to retry, not "no stats yet".
      content.push(
        <ErrorState
          key="load-error"
          title="Couldn't load this player"
          message={toUserErrorMessage(quickViewQuery.error, 'Try again in a moment.')}
          onRetry={() => void quickViewQuery.refetch()}
        />,
      );
    } else if (activeTab === 'stats' && !season && !stats?.college_available) {
      content.push(
        <AppText key="empty-notice" style={styles.notice}>
          No stats for this player yet.
        </AppText>,
      );
    }
  }
  content.push(<ValuesCredit key="values-credit" freshness={['values', 'injuries']} />);

  return (
    <>
    <View style={styles.root}>
    <GridBackground />
    <ScrollView
      ref={pageRef}
      onScroll={onPageScroll}
      scrollEventThrottle={16}
      // headerTransparent (RootNavigator) floats the native header above
      // this screen instead of reserving layout space for it, so the
      // ScrollView's own frame has to be pushed down by `useHeaderHeight()`
      // here — on the *container* `style`, not just the scrollable content's
      // top padding. That distinction is the fix: `stickyHeaderIndices`
      // pins its child to the top of the ScrollView's own frame, not to the
      // top of its (padded) content. With the old code the offset lived only
      // in `contentContainerStyle`'s `paddingTop`, so the frame itself still
      // started at y=0 under the header — once the tab bar stuck, it stuck
      // at the literal top of the screen, behind/under the transparent
      // header (status-bar and title collision) instead of just below it.
      style={[styles.container, { marginTop: headerHeight }]}
      contentContainerStyle={[styles.content, { paddingBottom: orbClearance }]}
      stickyHeaderIndices={[tabBarIndex]}
      refreshControl={
        <RefreshControl
          refreshing={pull.refreshing}
          onRefresh={pull.onRefresh}
        />
      }
    >
      {content}
    </ScrollView>
    </View>
    <HoldWhileClosing>
      {explorer ? (
        <Suspense fallback={null}>
        <PercentileExplorerSheet
          playerId={player.player_id}
          statKey={explorer.key}
          statLabel={explorer.label}
          leagueId={leagueId}
          onClose={() => setExplorer(null)}
          onOpenPlayer={openExplorerPlayer}
        />
        </Suspense>
      ) : null}
    </HoldWhileClosing>
    <NewsImpactModal visible={newsModalOpen} items={newsItems} onClose={() => setNewsModalOpen(false)} />
    <PlayerSharePreviewModal
      visible={shareOpen}
      onClose={() => setShareOpen(false)}
      playerId={player.player_id}
      tier={player.tier}
      name={player.name ?? 'Unknown player'}
      position={player.position}
      team={player.team}
      overallRating={overallRating}
      subRatings={model ? playerSubRatings(model) : []}
      value={player.score}
      usageTrend={model?.usage_trend ?? null}
    />
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  headerButtonRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  root: { flex: 1 },
  container: { flex: 1, backgroundColor: 'transparent' },
  content: { padding: spacing.lg, paddingBottom: spacing.xl * 4, gap: spacing.lg },
  // The injury/news pill used to live inside actionRow (flexWrap, sharing a
  // line with the buttons) — now its own row, positioned above actionRow, so
  // it never crowds or unpredictably wraps against the buttons.
  newsRow: { marginTop: spacing.sm },
  actionGroup: { gap: spacing.sm },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
  // Primary CTA of this row (Magna Carta §17 button hierarchy /
  // Hierarchy Directive §14: one primary action per module) — solid accent
  // fill + white bold text, the same filled-button convention this app uses
  // elsewhere (e.g. PaywallScreen's primaryButton), not a one-off treatment.
  watchButton: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: colors.accent,
  },
  // Already-added state: quieter "done" confirmation rather than a second
  // competing solid button — accent outline on a neutral fill instead of the
  // bold CTA treatment above.
  watchButtonActive: {
    backgroundColor: colors.backgroundElevated,
    borderWidth: 1,
    borderColor: colors.accent,
  },
  watchButtonText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.onAccent },
  watchButtonTextActive: { color: colors.accent },
  untouchableButton: {
    width: 34,
    height: 34,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  untouchableButtonActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  // True secondary (ghost/no-border, lighter weight) — no longer shares the
  // primary button's chrome (same 1px cardBorder + near-equal text weight).
  compareButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
  },
  compareButtonText: { fontSize: FS.bodySm, fontWeight: '500', color: colors.accent },
  // Always-visible row (unlike the conditional tag/news/action rows around
  // it) so there is a share entry point regardless of watch/news state —
  // same icon-only "share-outline" treatment TradeHub's share trigger uses.
  playerShareRow: { flexDirection: 'row', alignItems: 'center' },
  // marginLeft: 'auto' (not justifyContent on the row) so the button still
  // pins to the right edge when PlayerTags renders nothing (it returns null
  // for an empty tag list) instead of collapsing to the row's start.
  playerShareButton: { alignItems: 'center', justifyContent: 'center', padding: spacing.xs, marginLeft: 'auto' },
  newsImpactBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  newsImpactText: { fontSize: FS.label, fontWeight: '700' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: scrim,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  modalCard: {
    backgroundColor: colors.backgroundElevated,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    maxHeight: '75%',
    padding: spacing.lg,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  modalTitle: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary },
  modalScroll: { flexGrow: 0 },
  modalArticle: {
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  modalArticleTitle: { fontSize: FS.body, fontWeight: '600', color: colors.textPrimary, marginBottom: spacing.xs },
  modalArticleSummary: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20, marginBottom: spacing.xs },
  modalArticleSource: { fontSize: FS.caption, color: colors.textTertiary },
  modalSpeculative: {
    fontSize: FS.caption,
    color: colors.premium,
    fontWeight: '700',
    marginBottom: spacing.xs,
  },
  cardSpaced: { marginTop: spacing.lg },
  bioHeading: { paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xs },
  // Full bleed (undoes the page's side padding) so the glass it takes while pinned continues the header instead of drawing a box.
  tabBarWrap: { marginHorizontal: -spacing.lg, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  // Awards + Bio paired side-by-side per the concept sheet's bottom row —
  // each column is `flex: 1` so a lone section (no awards, or no bio) still
  // fills the full row, and `minWidth: '46%'` lets the pair wrap to a
  // full-width stack on a narrow phone instead of squeezing unreadably.
  awardsBioRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  awardsBioCol: { flex: 1, minWidth: '46%' },
  // Usage+Efficiency side-by-side row — same paired-column shape as
  // awardsBioRow/awardsBioCol above, kept as its own tokens since the two
  // pairings sit in different parts of the page and may need to diverge.
  pairedRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
  pairedCol: { flex: 1, minWidth: '46%' },
  trendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  modelSecondaryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
  ageChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    borderRadius: radii.pill,
    borderWidth: 1,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 1,
  },
  ageChipLabel: { fontSize: FS.caption, fontWeight: '700', letterSpacing: 0.3 },
  ageChipValue: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.3 },
  trendText: { fontSize: FS.label, fontWeight: '600' },
  usageTrendBlock: { marginTop: spacing.sm, gap: spacing.xs },
  usageTrendChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.sm,
    borderWidth: 1,
  },
  usageTrendValue: { fontSize: FS.label, fontWeight: '700' },
  usageTrendLabel: { fontSize: FS.caption, fontWeight: '600', color: colors.textSecondary },
  usageTrendDetail: { fontSize: FS.caption, color: colors.textTertiary },
  seasonLabel: {
    fontSize: FS.bodySm,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: spacing.xl,
    marginBottom: -spacing.sm,
  },
  // Sits once under the season label rather than repeating "vs WR" on every
  // tile — states the percentile comparison pool a single time per
  // coridian_'s "that can drastically sway percentiles" Discord concern.
  percentileContextNote: {
    fontSize: FS.caption,
    color: colors.textTertiary,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  statCell: {
    minWidth: '46%',
    flexGrow: 1,
    // Borderless cell inside a `surface` card — it has to carry its own
    // separation, so it steps up the ramp instead of down (`background`
    // here was only 1.09 against the card, i.e. no visible cell at all).
    backgroundColor: colors.backgroundElevated,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  statCellLabelRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 2 },
  statCellLabelIcon: { marginRight: spacing.xs },
  statCellLabel: {
    flexShrink: 1,
    fontSize: FS.caption,
    color: colors.textSecondary,
    letterSpacing: 0.3,
  },
  statCellValue: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary },
  // Suffix, not a second stat: it sits on the value's baseline and shrinks
  // first, so the density pass that folded this tab into one card holds.
  statCellValueRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.xs },
  statCellPercentileRow: { flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 1 },
  statCellPercentile: {
    fontSize: FS.caption,
    fontWeight: '600',
    color: colors.accentSoft,
    letterSpacing: 0.2,
    flexShrink: 1,
  },
  percentRow: { marginBottom: spacing.sm },
  percentFallbackRow: { marginBottom: spacing.sm },
  percentLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  percentLabel: { fontSize: FS.label, color: colors.textSecondary, flexShrink: 1 },
  percentValueGroup: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.xs },
  percentValue: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
  percentTrack: {
    height: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.backgroundElevated,
    overflow: 'hidden',
  },
  percentFill: {
    height: '100%',
    borderRadius: radii.pill,
    backgroundColor: colors.accent,
  },
  // Usage's square module (coridian_: "a small square module ... usage
  // above it, and then the percentage gage underneath it") — the ring
  // centers directly below the AnalyticsSection "Usage" header instead of
  // sitting in a label-left/ring-right row.
  usageRingWrap: { alignItems: 'center', paddingVertical: spacing.sm },
  usageRingPctlRow: { marginTop: spacing.xs },
  // Keeps the whole Usage card from stretching full-width when it isn't
  // paired with Efficiency (see canPairUsageEfficiency) — without this it's
  // a tall card with one small ring floating in a wide row, exactly the
  // "could literally just be a small square module" complaint.
  usageSquareWrap: { alignSelf: 'flex-start', minWidth: 150, maxWidth: 190 },
  seasonCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  notice: {
    marginTop: spacing.md,
    fontSize: FS.label,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  statsSkeletonWrap: { marginTop: spacing.sm },
  statsSkeletonLabel: { marginBottom: spacing.sm },
  scheduleDisclaimer: {
    fontSize: FS.caption,
    color: colors.textTertiary,
    lineHeight: 17,
    marginBottom: spacing.sm,
  },
  scheduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  scheduleWeekCol: { minWidth: 52 },
  scheduleWeekLabel: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary, letterSpacing: 0.4 },
  scheduleOpponentCol: { flex: 1 },
  scheduleOpponent: { fontSize: FS.body, fontWeight: '600', color: colors.textPrimary },
  scheduleBye: { fontSize: FS.body, fontWeight: '700', color: colors.danger, letterSpacing: 0.4 },
  scheduleDetail: { fontSize: FS.label, color: colors.textSecondary, marginTop: 1 },
  scheduleDetailMuted: { fontSize: FS.label, color: colors.textTertiary, marginTop: 1, fontStyle: 'italic' },
  // Far-right projection slot — a supporting figure, sized/weighted well
  // below scheduleOpponent (the row's one dominant identity) so it never
  // reads as a second competing number.
  scheduleProjectionCol: { minWidth: 64, maxWidth: '40%', alignItems: 'flex-end', marginLeft: spacing.sm },
  scheduleProjectionLabel: {
    fontSize: FS.caption,
    fontWeight: '700',
    color: colors.textTertiary,
    letterSpacing: 0.5,
  },
  scheduleProjectionValue: { fontSize: FS.body, fontWeight: '700', color: colors.accent, marginTop: 1 },
  scheduleProjectionMuted: {
    fontSize: FS.caption,
    color: colors.textTertiary,
    fontStyle: 'italic',
    textAlign: 'right',
  },
  });
}
