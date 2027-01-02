import React, { useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import ExpandingSearch from './ExpandingSearch';
import FilterDropdownButton from './FilterDropdownButton';
import FilterSheet, { FilterChips, type FilterSheetProps } from './FilterSheet';
import GlassCard from './GlassCard';
import SegmentedTabBar from './SegmentedTabBar';
import { useThemeMode } from '../context/ThemeModeContext';
import { activeFilterCount } from '../lib/filterSheet';
import { listCountLabel, listEmptyCopy, showMoreLabel } from '../lib/listControls';
import { spacing, type ThemeColors, FS } from '../theme';

export type ListToolbarProps = {
  search: { value: string; onChange: (next: string) => void; label?: string; placeholder?: string; autoFocus?: boolean; focusKey?: string | number };
  /** The page's existing filter sheet. Leave out where the page has no extra filters (no Filters button). */
  filters?: Pick<FilterSheetProps, 'groups' | 'values' | 'onApply' | 'resultCount' | 'title' | 'testID'>;
  /** Filter groups that are shown by their own control (the position) and so are never repeated as a chip. */
  chipExcludeGroupIds?: readonly string[];
  /** The one position control: All, QB, RB ... (the scrolling segmented control, so nothing is cut off at 320pt). */
  position?: { options: ReadonlyArray<{ label: string; value: string }>; active: string; onChange: (value: string) => void };
  testID?: string;
};

/**
 * THE list toolbar (Module 8): one search pill with the round Filters button beside it, the one position control under it, and the
 * removable chips of the filters that are on (the row does not exist when none are). Built from ExpandingSearch, FilterSheet and
 * SegmentedTabBar, so every player list reads the same. Web twin: web-next/src/components/ui/ListControls.tsx.
 */
export function ListToolbar({ search, filters, chipExcludeGroupIds, position, testID = 'list-toolbar' }: ListToolbarProps) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const triggerRef = useRef<View>(null);
  return (
    <View style={styles.toolbar} testID={testID}>
      <View style={styles.row}>
        <ExpandingSearch key={search.focusKey} field value={search.value} onChange={search.onChange} label={search.label} placeholder={search.placeholder} autoFocus={search.autoFocus} />
        {filters ? <FilterSheet {...filters} round showChips={false} triggerRef={triggerRef} /> : null}
      </View>
      {position ? <SegmentedTabBar scrollable options={position.options.map((option) => ({ key: option.value, label: option.label }))} active={position.active} onChange={position.onChange} /> : null}
      {filters ? <FilterChips groups={filters.groups} values={filters.values} onApply={filters.onApply} excludeGroupIds={chipExcludeGroupIds} fallbackRef={triggerRef} /> : null}
    </View>
  );
}

/** How many narrowing filters are on, for the "nothing found" copy (the chips the toolbar shows, plus the position when it is not All). */
export function toolbarFiltersOn(filters: Pick<FilterSheetProps, 'groups' | 'values'> | undefined, excludeGroupIds: readonly string[] = [], positionOn = false): number {
  const groups = filters ? filters.groups.filter((group) => !excludeGroupIds.includes(group.id)) : [];
  return (filters ? activeFilterCount(groups, filters.values) : 0) + (positionOn ? 1 : 0);
}

/**
 * The one line above a list: the count on the left ("214 players", "18 running backs"), the sort on the right, only where the page
 * sorts today. The count is announced politely. Pass `count` only when the page really knows it.
 */
export function ListSummary<T extends string>({
  count,
  position,
  text,
  sort,
  testID = 'list-summary',
}: {
  count: number | null;
  position?: string | null;
  /** Page words instead of the count ("Loading players"); use while the count is not known. */
  text?: string;
  testID?: string;
  sort?: { value: T; options: ReadonlyArray<{ value: T; label: string }>; onChange: (value: T) => void; label?: string };
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const words = text ?? (count === null ? '' : listCountLabel(count, position));
  const labels = sort ? sort.options.map((option) => option.label) : [];
  const current = sort ? (sort.options.find((option) => option.value === sort.value)?.label ?? labels[0]) : '';
  return (
    <View style={styles.summary} testID={testID}>
      <AppText style={styles.count} accessibilityLiveRegion="polite">
        {words}
      </AppText>
      {sort ? (
        <FilterDropdownButton<string>
          select
          label={sort.label ?? 'Sort'}
          options={labels}
          value={current}
          onChange={(label) => {
            const picked = sort.options.find((option) => option.label === label);
            if (picked) sort.onChange(picked.value);
          }}
        />
      ) : null}
    </View>
  );
}

/** End of list: one secondary "Show 25 more" with the real number, or nothing when the list is complete. */
export function ShowMoreButton({ pageSize, remaining, onShowMore, busy = false }: { pageSize: number; remaining: number; onShowMore: () => void; busy?: boolean }) {
  const label = showMoreLabel(pageSize, remaining);
  if (!label) return null;
  return <Button label={busy ? 'Loading' : label} variant="secondary" disabled={busy} onPress={onShowMore} />;
}

/**
 * "Nothing found": a list that has data but no match. The title says why ("No running backs named "Rivrs""), one short line, and a
 * button that works. A load failure and a list with no data at all are different states: do not route them here.
 */
export function ListEmpty({ query, position, filtersOn, onClearSearch, onClearFilters }: { query: string; position?: string | null; filtersOn: number; onClearSearch: () => void; onClearFilters: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const copy = listEmptyCopy({ query, position, filtersOn });
  return (
    <GlassCard>
      <View style={styles.empty} accessibilityRole="alert" testID="list-empty">
        <AppText style={styles.emptyTitle}>{copy.title}</AppText>
        <AppText style={styles.emptyBody}>{copy.body}</AppText>
        {copy.action ? <Button label={copy.action} variant="secondary" onPress={copy.action === 'Clear search' ? onClearSearch : onClearFilters} /> : null}
      </View>
    </GlassCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    toolbar: { minWidth: 0, gap: spacing.sm },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    count: { flex: 1, fontSize: FS.bodySm, color: colors.textSecondary },
    empty: { alignItems: 'stretch', gap: spacing.sm },
    emptyTitle: { fontSize: FS.bodyLg, fontWeight: '700', textAlign: 'center', color: colors.textPrimary },
    emptyBody: { fontSize: FS.bodySm, textAlign: 'center', color: colors.textSecondary },
  });
}
