import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

import AppText from './AppText';
import FreshnessLabel from './FreshnessLabel';
import { SkeletonList } from './Skeleton';
import EmptyState from './EmptyState';
import PremiumLock from './PremiumLock';
import FilterDropdownButton from './FilterDropdownButton';
import PageControlRow from './PageControlRow';
import { ListEmpty, ListSummary, ShowMoreButton } from './ListControls';
import ProspectListControls from './ProspectListControls';
import ProspectListRow from './ProspectListRow';
import { api, type CollegeProspect } from '../lib/api';
import { toUserErrorMessage } from '../lib/errorMessages';
import { usePlanVersion } from '../lib/planChange';
import { prospectFit, rankByFit, type ScoutingLens } from '../lib/scoutingLens';
import { useThemeMode } from '../context/ThemeModeContext';
import { spacing, type ThemeColors, FS } from '../theme';
import ErrorState from './ErrorState';
import RefreshFailedStrip from './RefreshFailedStrip';
import { useNotice } from './NoticeToast';
import { PROSPECT_OWN_LISTS_DOWN, prospectFollowFailedMessage } from '../lib/collegeScoutingCopy';
import ProspectSheet from './ProspectSheet';
import { draftFromProspect, type ReportDraft, type ReportFlash } from './ProspectReportForm';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import { PROSPECT_PAGE_SIZE, PROSPECT_SORT_OPTIONS, type ProspectSortKey } from '../lib/prospectProfile';
import { handOffPlayerId } from '../lib/prospectProfile';
import { stubPlayer } from '../lib/playerQuickView';

type FilterKey = 'all' | 'watchlist';
type ScoutView = 'base' | 'league';
type ScoutOption = 'Best available' | 'For my league';
const SCOUT_OPTIONS: readonly ScoutOption[] = ['Best available', 'For my league'];

/**
 * The shared college prospect board. Lives in the Players > Prospects tab, the Draft Center's Prospects tab and,
 * with no league selected, renders standalone from CollegeProspectsScreen.
 *
 * Layer 1 (always): the league-independent board: search (name or school), position filter, sort, last-season stats
 * and the projected score, all answered by the server (it holds the whole ~900-row catalog; pages of 40).
 * Layer 2 (only when `lens` is given, i.e. a league is selected): a "For my league" view that lists prospects matching
 * one of your flagged need positions or a round you hold first and tags them.
 *
 * The list is free. Grading and following are Pro (`is_premium === false` hides those two actions; the sheet shows a
 * Pro note). Web twin: web-next/src/components/CollegeScoutingContent.tsx.
 */
export default function CollegeScoutingPanel({
  lens = null,
  leading = null,
}: {
  lens?: ScoutingLens | null;
  /** The page's view select (Players / Prospects), first in the one control row; none on the standalone route. */
  leading?: React.ReactNode;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [prospects, setProspects] = useState<CollegeProspect[]>([]);
  const [total, setTotal] = useState(0);
  const [isPremium, setIsPremium] = useState(true);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [view, setView] = useState<ScoutView>('base');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [position, setPosition] = useState('All');
  const [sort, setSort] = useState<ProspectSortKey>('projected');
  const [locked, setLocked] = useState<{ title: string; body: string; cta?: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingRows, setLoadingRows] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [catalogAvailable, setCatalogAvailable] = useState(true);
  // The person's own followed list and grades could not be read: an empty star or a blank grade then means "unknown".
  const [ownListsOk, setOwnListsOk] = useState(true);
  const notify = useNotice();
  const { openPlayer } = usePlayerQuickView();
  const [openId, setOpenId] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, ReportDraft>>({});
  const [flashes, setFlashes] = useState<Record<string, ReportFlash>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const requestId = useRef(0);
  // A purchase made anywhere re-reads the list, so the Pro lock and the grade and follow actions follow the plan.
  const planVersion = usePlanVersion();

  useEffect(() => {
    const id = setTimeout(() => setDebouncedSearch(search), 250);
    return () => clearTimeout(id);
  }, [search]);

  const onOpenProspect = (prospect: CollegeProspect) => {
    const nflId = handOffPlayerId(prospect);
    if (nflId) {
      openPlayer(stubPlayer({ player_id: nflId, name: prospect.name, position: prospect.position }), { sourceLabel: 'Drafted prospect' });
      return;
    }
    setDrafts((prev) => ({ ...prev, [prospect.id]: prev[prospect.id] ?? draftFromProspect(prospect) }));
    setOpenId(prospect.id);
  };

  const submitReport = async (prospect: CollegeProspect) => {
    const draft = drafts[prospect.id] ?? draftFromProspect(prospect);
    if (draft.grade == null) return;
    setBusyId(prospect.id);
    try {
      const result = await api.submitScoutingReport(prospect.id, { grade: draft.grade, round_projection: draft.roundProjection, note: draft.note.trim(), anonymous: draft.anonymous });
      if (result.ok) {
        setProspects((prev) => prev.map((row) => (row.id === prospect.id ? { ...row, my_report: { grade: draft.grade, round_projection: draft.roundProjection, note: draft.note.trim(), anonymous: draft.anonymous } } : row)));
        setFlashes((prev) => ({ ...prev, [prospect.id]: { tone: 'success', message: 'Saved: thanks for scouting.' } }));
      } else {
        const message = result.reason === 'premium_required' ? 'Grading prospects is part of Pro.' : 'Could not save your grade. Try again in a moment.';
        setFlashes((prev) => ({ ...prev, [prospect.id]: { tone: 'error', message } }));
      }
    } catch {
      setFlashes((prev) => ({ ...prev, [prospect.id]: { tone: 'error', message: 'Could not save your grade. Try again in a moment.' } }));
    } finally {
      setBusyId(null);
    }
  };

  const removeReport = async (prospect: CollegeProspect): Promise<boolean> => {
    setBusyId(prospect.id);
    try {
      const result = await api.deleteScoutingReport(prospect.id);
      if (!result.ok) return false;
      setProspects((prev) => prev.map((row) => (row.id === prospect.id ? { ...row, my_report: null } : row)));
      setDrafts((prev) => ({ ...prev, [prospect.id]: { grade: null, roundProjection: null, note: '', anonymous: true } }));
      setFlashes((prev) => ({ ...prev, [prospect.id]: { tone: 'success', message: 'Removed your report.' } }));
      return true;
    } catch {
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const queryArgs = useMemo(
    () => ({ q: debouncedSearch, position, sort, watchlist: filter === 'watchlist', limit: PROSPECT_PAGE_SIZE }),
    [debouncedSearch, position, sort, filter],
  );

  const load = useCallback(async () => {
    const mine = ++requestId.current;
    setError(null);
    setLoadingRows(true);
    try {
      const result = await api.getCollegeProspects(queryArgs);
      if (mine !== requestId.current) return;
      // An older server still walls the whole list for free accounts; a current one only reports is_premium=false.
      if (result.is_premium === false && result.reason === 'premium_required' && result.prospects.length === 0) {
        setLocked(result.upsell ?? { title: '', body: '' });
        setProspects([]);
        return;
      }
      setLocked(null);
      setIsPremium(result.is_premium !== false);
      setCatalogAvailable(result.catalog_available);
      setOwnListsOk(result.own_lists_available !== false);
      setProspects(result.prospects);
      setTotal(result.total ?? result.prospects.length);
    } catch (err) {
      if (mine === requestId.current) setError(toUserErrorMessage(err, 'Failed to load prospects.'));
    } finally {
      if (mine === requestId.current) {
        setLoading(false);
        setLoadingRows(false);
      }
    }
  }, [queryArgs, planVersion]);

  const showMore = useCallback(async () => {
    const mine = ++requestId.current;
    setLoadingRows(true);
    try {
      const result = await api.getCollegeProspects({ ...queryArgs, offset: prospects.length });
      if (mine !== requestId.current) return;
      setProspects((prev) => [...prev, ...result.prospects.filter((row) => !prev.some((p) => p.id === row.id))]);
      setTotal(result.total ?? total);
    } catch (err) {
      if (mine === requestId.current) setError(toUserErrorMessage(err, 'Could not load more prospects.'));
    } finally {
      if (mine === requestId.current) setLoadingRows(false);
    }
  }, [queryArgs, prospects.length, total]);

  // Runs on focus and again whenever the query changes (the callback identity changes with it).
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Prospects with a watchlist write in flight: a second tap would send the same add/remove twice and race the rollback.
  const watchBusy = useRef<Set<string>>(new Set());
  const toggleWatchlist = useCallback(async (prospect: CollegeProspect) => {
    if (watchBusy.current.has(prospect.id)) return;
    watchBusy.current.add(prospect.id);
    const next = !prospect.on_watchlist;
    const set = (value: boolean) =>
      setProspects((prev) => prev.map((row) => (row.id === prospect.id ? { ...row, on_watchlist: value } : row)));
    set(next);
    try {
      const result = next
        ? await api.addProspectToWatchlist(prospect.id)
        : await api.removeProspectFromWatchlist(prospect.id);
      if (!result.ok) {
        set(!next);
        notify(prospectFollowFailedMessage(result.reason, !next), 'error');
      }
    } catch {
      set(!next);
      notify(prospectFollowFailedMessage(undefined, !next), 'error');
    } finally {
      watchBusy.current.delete(prospect.id);
    }
  }, [notify]);

  const leagueView = Boolean(lens) && view === 'league';
  const visible = useMemo(() => (lens && leagueView ? rankByFit(prospects, lens) : prospects), [prospects, lens, leagueView]);
  // When nobody in the list has a season of stats yet, say so once instead of on every card.
  const noneHaveStats = visible.length > 0 && visible.every((row) => !row.projected_rating && !row.last_season);

  const controls = (extra: React.ReactNode = null) => (leading || extra ? <PageControlRow testID="prospects-controls">{leading}{extra}</PageControlRow> : null);

  if (loading) {
    return (
      <View style={styles.panel}>
        {controls()}
        <SkeletonList label="prospects" count={6} />
        <AppText style={styles.muted}>Loading prospects and last season&apos;s stats</AppText>
      </View>
    );
  }

  if (locked) {
    return (
      <View style={styles.panel}>
        {controls()}
      <PremiumLock
        feature="college_scouting"
        title={locked.title || 'Scout the next rookie class'}
        cta={locked?.cta}
        description={
          locked.body ||
          'Grading prospects and following them are Pro features. The prospect list, stats and projected scores are free. Go Pro to unlock grading and following.'
        }
      />
      </View>
    );
  }

  const isDefaultQuery = debouncedSearch.trim() === '' && position === 'All' && filter === 'all';
  if (!error && prospects.length === 0 && isDefaultQuery && !loadingRows) {
    return (
      <View style={styles.panel}>
        {controls()}
        <EmptyState
          icon="school-outline"
          title={catalogAvailable ? 'No prospects yet' : "College Scouting isn't available right now"}
          subtitle={catalogAvailable ? "We're still adding prospects." : "The prospect list didn't load. Try again in a few minutes."}
        />
      </View>
    );
  }

  const openProspect = openId ? prospects.find((row) => row.id === openId) ?? null : null;
  return (
    <View style={styles.panel}>
      <FreshnessLabel datasets={['prospects']} />
      {openProspect ? (
        <ProspectSheet
          key={openProspect.id}
          prospect={openProspect}
          draft={drafts[openProspect.id] ?? draftFromProspect(openProspect)}
          flash={flashes[openProspect.id] ?? null}
          busy={busyId === openProspect.id}
          canScout={isPremium}
          scoutPaused={!ownListsOk}
          onDraftChange={(next) => setDrafts((prev) => ({ ...prev, [openProspect.id]: next }))}
          onSubmit={() => void submitReport(openProspect)}
          onRemove={() => removeReport(openProspect)}
          onToggleWatchlist={() => void toggleWatchlist(openProspect)}
          onClose={() => setOpenId(null)}
        />
      ) : null}
      {controls(
        <>
          {lens ? (
            <FilterDropdownButton<ScoutOption>
              select
              label="Scouting view"
              options={SCOUT_OPTIONS}
              value={leagueView ? 'For my league' : 'Best available'}
              onChange={(next) => setView(next === 'For my league' ? 'league' : 'base')}
              testID="prospects-scouting-select"
            />
          ) : null}
        </>,
      )}
      <ProspectListControls search={search} onSearchChange={setSearch} position={position} onPositionChange={setPosition} show={isPremium ? filter : undefined} onShowChange={isPremium ? setFilter : undefined} />
      {leagueView ? (
        <AppText style={styles.lensNote}>Prospects that fit a position you need or a round you hold are listed first and tagged. Same prospects and grades as Best available.</AppText>
      ) : null}
      {!ownListsOk && !error ? <RefreshFailedStrip text={PROSPECT_OWN_LISTS_DOWN} onRetry={() => void load()} /> : null}
      {error ? <ErrorState compact title="Couldn't load prospects" message={error} onRetry={() => void load()} /> : null}
      <ListSummary<ProspectSortKey>
        testID="prospect-showing"
        count={loadingRows && visible.length === 0 ? null : total}
        position={position}
        text={loadingRows && visible.length === 0 ? "Loading prospects and last season's stats" : undefined}
        sort={{ value: sort, options: PROSPECT_SORT_OPTIONS, onChange: setSort, label: 'Sort prospects' }}
      />
      {noneHaveStats ? (
        <AppText style={styles.muted} testID="prospect-no-stats-note">No stats yet. Stats appear after a prospect&apos;s first season.</AppText>
      ) : null}
      {visible.length === 0 && !loadingRows && !error && !(filter === 'watchlist' && !ownListsOk) ? (
        filter === 'watchlist' && debouncedSearch === '' && position === 'All' ? (
          <EmptyState icon="star-outline" title="No prospects followed yet" subtitle="Tap the star on any prospect to follow them here." />
        ) : (
          <ListEmpty
            query={debouncedSearch}
            position={position}
            filtersOn={(position === 'All' ? 0 : 1) + (filter === 'watchlist' ? 1 : 0)}
            onClearSearch={() => setSearch('')}
            onClearFilters={() => {
              setPosition('All');
              setFilter('all');
            }}
          />
        )
      ) : (
        <View style={[styles.list, loadingRows && styles.dim]}>
          {visible.map((item) => (
            <ProspectListRow
              key={item.id}
              prospect={item}
              canFollow={isPremium && ownListsOk}
              quietNoStats={noneHaveStats}
              fit={lens && leagueView ? prospectFit(item, lens) : null}
              onOpen={() => onOpenProspect(item)}
              onToggleWatchlist={() => void toggleWatchlist(item)}
            />
          ))}
        </View>
      )}
      <ShowMoreButton pageSize={PROSPECT_PAGE_SIZE} remaining={total - prospects.length} onShowMore={() => void showMore()} busy={loadingRows} />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    panel: { gap: spacing.sm },
    lensNote: { fontSize: FS.caption, color: colors.textSecondary },
    muted: { fontSize: FS.bodySm, color: colors.textTertiary },
    list: { gap: spacing.sm },
    dim: { opacity: 0.6 },
  });
}
