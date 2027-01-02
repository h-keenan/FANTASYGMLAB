import React, { useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, findNodeHandle } from 'react-native';
import { StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';
import { Ionicons } from '@expo/vector-icons';
import Icon from './Icon';

import AppText from './AppText';
import Button from './Button';
import { Sheet } from './Sheet';
import { useThemeMode } from '../context/ThemeModeContext';
import {
  activeFilterChips,
  activeFilterCount,
  applyButtonLabel,
  clearFilters,
  filterTriggerAria,
  isChipSelected,
  removeFilterChip,
  toggleFilterValue,
  visibleGroups,
  type FilterGroup,
  type FilterValues,
} from '../lib/filterSheet';
import { layout, radii, spacing, type ThemeColors, FS } from '../theme';

export type FilterSheetProps = {
  /** Sheet heading. */
  title?: string;
  groups: readonly FilterGroup[];
  /** Committed filters (what the screen is filtering by right now). */
  values: FilterValues;
  /** Called with the draft when the person taps Apply. */
  onApply: (next: FilterValues) => void;
  /** Live result count for a draft, so the footer reads "Show 24 results" and "No results". */
  resultCount?: (draft: FilterValues) => number | null;
  /** Show removable chips for the active filters next to the trigger. Default true. */
  showChips?: boolean;
  /** The round 44pt icon button for a search row (count in a badge; the spoken name is "Filters" / "Filters, 2 on"). */
  round?: boolean;
  /** The caller's own ref to the trigger, so a chip row elsewhere can return focus to it. */
  triggerRef?: React.RefObject<View | null>;
  testID?: string;
};

export type RemovableChip = { key: string; label: string; groupLabel: string };

/**
 * A row of removable chips with a "Clear" at the end, for any list that narrows by chips ("Under 25 x"): one tap removes that one and
 * applies at once, "Clear" removes them all. The row does not exist when there are none. After a removal, focus goes to `fallbackRef`
 * (the Filters button) when no chip is left. Web twin: RemovableChips in web-next/src/components/ui/FilterSheet.tsx.
 */
export function RemovableChips({
  chips,
  onRemove,
  onClear,
  fallbackRef,
}: {
  chips: readonly RemovableChip[];
  onRemove: (chip: RemovableChip) => void;
  onClear: () => void;
  fallbackRef?: React.RefObject<View | null>;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (chips.length === 0) return null;
  const refocus = (last: boolean) => {
    if (!last) return;
    const node = fallbackRef?.current ? findNodeHandle(fallbackRef.current) : null;
    if (node) AccessibilityInfo.setAccessibilityFocus(node);
  };
  return (
    <View style={styles.chipRow} testID="filter-chips">
      <View style={styles.chips}>
        {chips.map((chip) => (
          <PressableScale
            key={chip.key}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${chip.groupLabel} filter: ${chip.label}`}
            onPress={() => {
              onRemove(chip);
              refocus(chips.length === 1);
            }}
            style={styles.active}
          >
            <AppText style={styles.activeText}>{chip.label}</AppText>
            <Icon name="close" size="sm" color={colors.accent} />
          </PressableScale>
        ))}
      </View>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel="Clear filters"
        onPress={() => {
          onClear();
          refocus(true);
        }}
        style={styles.clear}
      >
        <AppText style={styles.clearText}>Clear</AppText>
      </PressableScale>
    </View>
  );
}

/** The chips of a FilterSheet's groups that are on. `excludeGroupIds` leaves a group out (the position choice is never repeated as a chip). */
export function FilterChips({
  groups,
  values,
  onApply,
  excludeGroupIds = [],
  fallbackRef,
}: {
  groups: readonly FilterGroup[];
  values: FilterValues;
  onApply: (next: FilterValues) => void;
  excludeGroupIds?: readonly string[];
  fallbackRef?: React.RefObject<View | null>;
}) {
  const chips = activeFilterChips(groups, values).filter((chip) => !excludeGroupIds.includes(chip.groupId));
  return (
    <RemovableChips
      chips={chips.map((chip) => ({ key: `${chip.groupId}:${chip.value}`, label: chip.label, groupLabel: chip.groupLabel }))}
      onRemove={(removed) => {
        const chip = chips.find((entry) => `${entry.groupId}:${entry.value}` === removed.key);
        if (chip) onApply(removeFilterChip(values, chip));
      }}
      onClear={() => {
        let next = values;
        for (const chip of chips) next = removeFilterChip(next, chip);
        onApply(next);
      }}
      fallbackRef={fallbackRef}
    />
  );
}

/** The Filters button: a round 44pt icon button beside the search pill (`round`) or the labelled pill. Teal with the count when filters are on. */
export function FilterTrigger({ count, round = false, onPress, triggerRef }: { count: number; round?: boolean; onPress: () => void; triggerRef?: React.RefObject<View | null> }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <PressableScale
      ref={triggerRef}
      accessibilityRole="button"
      accessibilityLabel={filterTriggerAria(count)}
      accessibilityHint="Opens filter options"
      onPress={onPress}
      style={[styles.trigger, round && styles.triggerIcon, count > 0 && styles.triggerOn]}
    >
      <Ionicons name="options-outline" size={round ? 20 : 16} color={count > 0 ? colors.accent : colors.textSecondary} />
      {round ? null : <AppText style={[styles.triggerText, count > 0 && { color: colors.accent }]}>Filters</AppText>}
      {count > 0 ? (
        <View style={[styles.badge, round && styles.badgeIcon]}>
          <AppText style={styles.badgeText}>{count}</AppText>
        </View>
      ) : null}
    </PressableScale>
  );
}

/**
 * Twin of web-next's components/ui/FilterSheet.tsx. One "Filters (n)" button
 * that opens a Sheet of grouped chips, committed with Apply; the sheet edits
 * a draft, closing discards. It extends FilterDropdownButton (one group per
 * pill) to many groups behind one control.
 */
export default function FilterSheet({ title = 'Filters', groups, values, onApply, resultCount, showChips = true, round = false, triggerRef: outerRef, testID }: FilterSheetProps) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const ownRef = useRef<View>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<FilterValues>(values);
  const count = activeFilterCount(groups, values);
  const triggerRef = outerRef ?? ownRef;
  const live = resultCount ? resultCount(draft) : null;

  return (
    <View style={styles.wrap} testID={testID}>
      <View style={styles.bar}>
        <FilterTrigger
          count={count}
          round={round}
          triggerRef={triggerRef}
          onPress={() => {
            setDraft(values);
            setOpen(true);
          }}
        />
      </View>
      {showChips ? <FilterChips groups={groups} values={values} onApply={onApply} fallbackRef={triggerRef} /> : null}
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        size="sm"
        footer={
          <View style={styles.footer}>
            <Button label="Reset" variant="ghost" size="sm" onPress={() => setDraft(clearFilters())} disabled={activeFilterCount(groups, draft) === 0} />
            <Button
              label={applyButtonLabel(live)}
              disabled={live === 0}
              onPress={() => {
                onApply(draft);
                setOpen(false);
              }}
              style={styles.apply}
            />
          </View>
        }
      >
        {visibleGroups(groups).map((group) => (
          <View key={group.id} style={styles.group} accessibilityRole={group.multi ? undefined : 'radiogroup'}>
            <AppText style={styles.legend} accessibilityRole="header">
              {group.label}
            </AppText>
            <View style={styles.options}>
              {group.options.map((option) => {
                const selected = isChipSelected(group, draft, option.value);
                return (
                  <PressableScale
                    key={option.value}
                    accessibilityRole={group.multi ? 'button' : 'radio'}
                    accessibilityState={group.multi ? { selected } : { checked: selected }}
                    onPress={() => setDraft((current) => toggleFilterValue(group, current, option.value))}
                    style={[styles.option, selected && styles.optionOn]}
                  >
                    <AppText style={[styles.optionText, selected && { color: colors.accent }]}>{option.label}</AppText>
                  </PressableScale>
                );
              })}
            </View>
          </View>
        ))}
      </Sheet>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { minWidth: 0 },
    bar: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
    trigger: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: 44,
      paddingHorizontal: spacing.md,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.borderStrong,
    },
    triggerIcon: { width: layout.roundButton, height: layout.roundButton, paddingHorizontal: 0, justifyContent: 'center', borderRadius: radii.pill, borderColor: colors.glassInputBorder, backgroundColor: colors.glassInput },
    badgeIcon: { position: 'absolute', top: -6, right: -6 },
    triggerOn: { borderColor: colors.accent },
    triggerText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    badge: { minWidth: 20, height: 20, paddingHorizontal: spacing.xs, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
    badgeText: { fontSize: FS.bodySm, fontWeight: '800', color: colors.onAccent },
    chipRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    chips: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    clear: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm },
    clearText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
    active: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      minHeight: 44,
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.accent,
    },
    activeText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
    footer: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    apply: { flex: 1 },
    group: { gap: spacing.sm },
    legend: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1, color: colors.textTertiary },
    options: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    option: {
      minHeight: 44,
      paddingHorizontal: spacing.lg,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.borderStrong,
    },
    optionOn: { borderColor: colors.accent, backgroundColor: colors.accentMuted },
    optionText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
  });
}
