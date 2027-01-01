import React, { useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';
import { haptic } from '../lib/haptic';
import { Ionicons } from '@expo/vector-icons';

import AppText from './AppText';
import EmptyState from './EmptyState';
import Input from './Input';
import SegmentedTabBar from './SegmentedTabBar';
import { SkeletonCard } from './Skeleton';
import { SimPlayerLine, createSimStyles, useSimDebounced } from './SimGameParts';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import { PLAYER_SEARCH_DEBOUNCE_MS } from '../lib/leaguePlayerSearch';
import type { PlayerListTag } from '../lib/playerListRow';
import type { BadgeKind } from '../lib/playerBadges';
import { SIM_DRAFT_SORTS, simCycleSort, simSuppressedBadges } from '../lib/simDraft';
import { SIM_WINDOW_STEP, simWindow } from '../lib/simLayout';
import {
  SIM_PAGE_SIZE,
  simDefaultFilter,
  simFilterQuery,
  simFilterReducer,
  simHeadshotId,
  simPageCount,
  simShowMoreStep,
  simPlayerInitials,
  simPlayerIsGenerated,
  type SimGamePlayer,
  type SimPlayerSort,
  type SimPosFilter,
} from '../lib/simGame';
import { radii, type ThemeColors, FS } from '../theme';
import RefreshFailedStrip from './RefreshFailedStrip';
import { SIM_LOAD_ERROR } from '../lib/simErrorCopy';
import Icon from './Icon';


type IconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * An icon-only action button (queue / draft / reorder / remove). Instant
 * feedback: it dims and disables itself in the same press (a ref guard blocks a
 * double tap) and, when onPress returns a promise, stays disabled until it
 * settles. Light haptic on press.
 */
export function SimDraftIconButton({
  icon,
  label,
  onPress,
  active = false,
  disabled = false,
  primary = false,
  filled = false,
  size = 36,
  width = 40,
}: {
  icon: IconName;
  label: string;
  onPress: () => void | Promise<unknown>;
  active?: boolean;
  disabled?: boolean;
  /** The row's main action: a compact accent-outlined secondary button. Solid accent is reserved for `filled`. */
  primary?: boolean;
  /** Solid accent fill: only the selected / next player's action (one per list), never every row. */
  filled?: boolean;
  size?: number;
  width?: number;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const inflight = useRef(false);
  const [pending, setPending] = useState(false);
  const off = disabled || pending;
  const tint = off ? colors.textTertiary : filled ? colors.onAccent : primary || active ? colors.accent : colors.textSecondary;
  const run = async () => {
    if (inflight.current || disabled) return;
    inflight.current = true;
    setPending(true);
    haptic('commit');
    try {
      await onPress();
    } finally {
      inflight.current = false;
      setPending(false);
    }
  };
  return (
    <PressableScale
      onPress={run}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, selected: active, busy: pending }}
      style={[
        styles.iconButton,
        { width: width ?? size, height: size },
        active && { backgroundColor: colors.accentMuted },
        primary && { borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.accentMuted },
        filled && { backgroundColor: colors.accent },
      ]}
    >
      <Ionicons name={pending ? 'hourglass-outline' : icon} size={18} color={tint} />
    </PressableScale>
  );
}

/**
 * One sim player-list row: a thin mapping from a sim player onto the shared
 * PlayerListRow (docs/player-card.md, `list` variant). Draft Players/Board, the
 * rookie draft and the Players / Waivers tabs render through it. Bye is always
 * shown (simDraftMeta), an injury is a chip + dot (never a dimmed row) and every
 * number is a labeled pill (simListStats).
 */
export function SimDraftRow({
  player,
  onOpen,
  actions,
  onGeneratedInfo,
  week = 0,
  drafted = false,
  tags,
  suppressBadges,
  extra,
  chipsExtra,
}: {
  player: SimGamePlayer;
  onOpen?: (player: SimGamePlayer) => void;
  actions?: ReactNode;
  /** Opens the generated-class notice; shows a small info glyph on simulated rookies. */
  onGeneratedInfo?: () => void;
  /** Current game week (0 while drafting): decides which byes count as "soon". */
  week?: number;
  /** Optimistic: just picked; the row slides out while the server confirms. */
  drafted?: boolean;
  tags?: PlayerListTag[];
  /** Badge kinds true for the whole list (simSuppressedBadges), so they are not drawn on each row. */
  suppressBadges?: BadgeKind[];
  extra?: ReactNode;
  /** Small inline controls at the end of the chips line (a Queue toggle). */
  chipsExtra?: ReactNode;
}) {
  const { colors } = useThemeMode();
  const info = onGeneratedInfo && simPlayerIsGenerated(player) ? onGeneratedInfo : undefined;
  return (
    <View testID={drafted ? 'draft-row-drafted' : undefined}>
      <SimPlayerLine
        testID="draft-row"
        player={player}
        week={week}
        tags={tags}
        suppressBadges={suppressBadges}
        extra={extra}
        onOpen={onOpen}
        trailing={drafted ? <AppText style={{ fontSize: FS.caption, fontWeight: '800', color: colors.accent }} accessibilityRole="alert">Drafted <Icon name="check" size="sm" color={colors.accent} /></AppText> : actions}
        expandedExtra={
          <>
            {chipsExtra}
            {info ? (
              <Pressable accessibilityRole="button" accessibilityLabel="About simulated players" onPress={info} hitSlop={{ top: 6, bottom: 6 }} style={{ minHeight: 32, justifyContent: 'center' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Icon name="info" size="sm" color={colors.accent} />
                  <AppText style={{ fontSize: FS.caption, fontWeight: '800', color: colors.accent }}>Simulated player</AppText>
                </View>
              </Pressable>
            ) : null}
          </>
        }
      />
    </View>
  );
}

/** The draft board: search, shared segmented position + sort strips and fixed-grid rows (free agents only). */
export function SimDraftBoard({
  gameId,
  positions,
  onOpen,
  actions,
  chipsExtra,
  refreshKey = 0,
  onItems,
  week = 0,
  draftedIds,
  load,
  hideIds,
  showSort = true,
}: {
  gameId: string;
  /** Where the players come from when it is not a solo game: a league's draft room reads its own best available. Same answer shape. */
  load?: (query: string, signal: AbortSignal) => Promise<{ items?: SimGamePlayer[]; total?: number }>;
  /** Players taken since the list was read: left out at once, before the next read. */
  hideIds?: ReadonlySet<string>;
  /** A league draft has one order (best first), so it hides the sort. */
  showSort?: boolean;
  /** Filter segments after "All" (simFilterPositionsFor): positions plus FLEX / SUPERFLEX. */
  positions: { label: string; value: SimPosFilter }[];
  week?: number;
  /** Players picked optimistically and still awaiting the server. */
  draftedIds?: string[];
  onOpen: (player: SimGamePlayer) => void;
  actions?: (player: SimGamePlayer) => ReactNode;
  chipsExtra?: (player: SimGamePlayer) => ReactNode;
  refreshKey?: number;
  onItems?: (items: SimGamePlayer[]) => void;
}) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [filter, dispatch] = useReducer(simFilterReducer, simDefaultFilter({ status: 'available', sort: 'adp' }));
  const [text, setText] = useState('');
  const debounced = useSimDebounced(text, PLAYER_SEARCH_DEBOUNCE_MS);
  const [items, setItems] = useState<SimGamePlayer[]>([]);
  const [total, setTotal] = useState(0);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  // A later page is being read ("Show more" waits for it), and a bump that asks for the same page again after it failed.
  const [pageBusy, setPageBusy] = useState(false);
  const [pageRetry, setPageRetry] = useState(0);
  // A failed re-read or "Show more" keeps the rows on screen with a Retry strip (lib/loadState.ts); only a failed read for a
  // filter that has no rows of its own yet is an error, so another filter's rows are never shown as this one's.
  const [refreshFailed, setRefreshFailed] = useState(false);
  const itemsFilterKey = useRef<string | null>(null);
  // A new page or filter starts at the top window again (the window is keyed to the filter).
  // One "Show more" control (same as the Players tab): it reveals rows already loaded, then loads the next page and appends it.
  const windowKey = [filter.pos, filter.sort, filter.q, filter.status].join('|');
  const [win, setWin] = useState({ key: windowKey, n: SIM_WINDOW_STEP });
  const visible = win.key === windowKey ? win.n : SIM_WINDOW_STEP;
  const shownItems = hideIds && hideIds.size ? items.filter((p) => !hideIds.has(p.id)) : items;
  const suppressed = simSuppressedBadges(shownItems);
  const rows = simWindow(shownItems, visible);

  useEffect(() => {
    dispatch({ type: 'q', value: debounced });
  }, [debounced]);

  const query = useMemo(() => simFilterQuery({ ...filter, status: 'available' }), [filter]);

  // A new filter, sort, search or page shows the loading state (the old rows dim) instead of sitting there as if it had answered.
  const lastQuery = useRef(query);
  const lastRefresh = useRef(`${refreshKey}|${attempt}`);
  useEffect(() => {
    const controller = new AbortController();
    const changed = lastQuery.current !== query;
    lastQuery.current = query;
    const refreshed = lastRefresh.current !== `${refreshKey}|${attempt}`;
    lastRefresh.current = `${refreshKey}|${attempt}`;
    if (refreshed && filter.page > 1) {
      // A pick / retry: start again from the first page so the rows shown are not stale.
      dispatch({ type: 'page', value: 1 });
      return undefined;
    }
    setState((s) => (s === 'error' || changed ? 'loading' : s));
    setRefreshFailed(false);
    setPageBusy(filter.page > 1);
    (load ? load(query, controller.signal) : api.getSimGamePlayers(gameId, query, controller.signal))
      .then((body) => {
        if (controller.signal.aborted) return;
        setPageBusy(false);
        const got = body.items ?? [];
        setItems((prev) => {
          if (filter.page <= 1) return got;
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...got.filter((p) => !seen.has(p.id))];
        });
        setTotal(body.total ?? 0);
        // Only a read that put rows on screen counts as something to keep (an empty answer has nothing to protect).
        itemsFilterKey.current = got.length > 0 || filter.page > 1 ? windowKey : null;
        setState('ready');
        onItems?.(got);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setPageBusy(false);
        if (itemsFilterKey.current === windowKey) {
          setRefreshFailed(true);
          setState('ready');
        } else setState('error');
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, query, refreshKey, attempt, pageRetry]);

  return (
    <View style={common.stack}>
      <View>
        <Ionicons name="search-outline" size={18} color={colors.textTertiary} style={styles.searchIcon} />
        <Input
          value={text}
          onChangeText={setText}
          placeholder="Search players or NFL teams"
          accessibilityLabel="Search players"
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="none"
          clearButtonMode="while-editing"
          style={styles.searchInput}
        />
      </View>
      {/* One compact row: position filter and a one-tap sort cycle together (not a strip each). */}
      <View style={styles.filterRow} testID="draft-filters">
        <View style={styles.filterGrow}>
          <SegmentedTabBar<string>
            scrollable
            options={[{ key: '', label: 'All' }, ...positions.map((p) => ({ key: p.value as string, label: p.label }))]}
            active={filter.pos}
            onChange={(key) => dispatch({ type: 'pos', value: key as SimPosFilter | '' })}
          />
        </View>
        {showSort ? (
        <PressableScale
          onPress={() => dispatch({ type: 'sort', value: simCycleSort(filter.sort) })}
          accessibilityRole="button"
          accessibilityLabel={`Sort players, now ${SIM_DRAFT_SORTS.find((o) => o.value === filter.sort)?.label ?? 'ADP'}. Tap to change`}
          style={styles.sortButton}
        >
          <AppText style={styles.sortText}>{SIM_DRAFT_SORTS.find((o) => o.value === filter.sort)?.label ?? 'ADP'}</AppText>
          <Ionicons name="swap-vertical" size={14} color={colors.textSecondary} />
        </PressableScale>
        ) : null}
      </View>
      {state === 'loading' && items.length === 0 ? (
        <SkeletonCard rows={6} />
      ) : state === 'error' ? (
        <EmptyState
          icon="cloud-offline-outline"
          title={SIM_LOAD_ERROR.players}
          subtitle="Check your connection and try again."
          actionLabel="Try again"
          onPressAction={() => {
            setState('loading');
            setAttempt((n) => n + 1);
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState icon="search-outline" title="No players left that match" subtitle="Try a different search or filter." />
      ) : (
        <View style={{ opacity: state === 'loading' ? 0.6 : 1 }}>
          {refreshFailed ? <RefreshFailedStrip onRetry={() => (filter.page > 1 ? setPageRetry((n) => n + 1) : setAttempt((n) => n + 1))} /> : null}
          <AppText style={common.muted} accessibilityLiveRegion="polite" announce={false}>
            {total} player{total === 1 ? '' : 's'} left
          </AppText>
          <AppText style={styles.scaleNote}>Grade is the scouts' read of a player against the position: a letter, not an exact number.</AppText>
          {rows.shown.map((player) => (
            <SimDraftRow key={player.id} player={player} suppressBadges={suppressed} onOpen={onOpen} week={week} drafted={draftedIds?.includes(player.id)} actions={actions ? actions(player) : null} chipsExtra={chipsExtra ? chipsExtra(player) : undefined} />
          ))}
          {rows.remaining > 0 || Math.ceil(items.length / SIM_PAGE_SIZE) < simPageCount(total, SIM_PAGE_SIZE) ? (
            <PressableScale
              disabled={pageBusy}
              onPress={() => {
                const step = simShowMoreStep({ loaded: items.length, remaining: rows.remaining, page: filter.page, total, busy: pageBusy });
                if (step.page !== null) dispatch({ type: 'page', value: step.page });
                if (step.retry) setPageRetry((n) => n + 1);
                if (step.reveal) setWin({ key: windowKey, n: visible + SIM_WINDOW_STEP });
              }}
              accessibilityRole="button"
              style={styles.showMore}
            >
              <AppText style={styles.showMoreText}>{pageBusy ? 'Loading' : `Show more (${Math.max(0, total - Math.min(visible, items.length))} left)`}</AppText>
            </PressableScale>
          ) : null}
        </View>
      )}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    iconButton: {
      borderRadius: radii.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.glassInset,
    },
    filterRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    filterGrow: { flex: 1, minWidth: 0 },
    sortButton: { minHeight: 44, minWidth: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 10, borderRadius: radii.pill, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border, backgroundColor: colors.glassInset },
    sortText: { fontSize: FS.label, fontWeight: '800', color: colors.textPrimary },
    scaleNote: { fontSize: FS.caption, color: colors.textTertiary, paddingBottom: 2 },
    showMore: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    showMoreText: { fontSize: FS.bodySm, fontWeight: '800', color: colors.accent },
    searchIcon: { position: 'absolute', left: 12, top: 13, zIndex: 1 },
    searchInput: { paddingLeft: 38 },
  });
}
