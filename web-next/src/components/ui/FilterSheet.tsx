"use client";

import { useEffect, useId, useRef, useState, type RefObject } from "react";

import { Button } from "@/components/Button";
import { Sheet } from "@/components/ui/Sheet";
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
} from "@/lib/filterSheet";

import "./ui.css";
import { Icon } from "@/components/ui/Icon";
import { useRadioGroup } from "@/lib/useRadioGroup";

export type FilterSheetProps = {
  /** Sheet heading. */
  title?: string;
  groups: readonly FilterGroup[];
  /** Committed filters (what the page is filtering by right now). */
  values: FilterValues;
  /** Called with the draft when the person taps Apply. */
  onApply: (next: FilterValues) => void;
  /**
   * Live result count for a draft, so the footer reads "Show 24 results" and
   * "No results" before anything is committed. Return null while unknown.
   */
  resultCount?: (draft: FilterValues) => number | null;
  /** Show removable chips for the active filters under the trigger. Default true. */
  showChips?: boolean;
  /** The round 44px icon button for a search row (count in a badge; the spoken name is "Filters" / "Filters, 2 on"). */
  round?: boolean;
  /** The caller's own ref to the trigger, so a chip row elsewhere can return focus to it. */
  triggerRef?: RefObject<HTMLButtonElement | null>;
  className?: string;
  testId?: string;
};

export type RemovableChip = { key: string; label: string; groupLabel: string };

/**
 * A row of removable chips with a "Clear" at the end, for any list that narrows by chips ("Under 25 x"): one tap removes that one,
 * "Clear" removes them all. The row does not exist when there are none. After a removal focus moves to the next chip, or to
 * `fallbackFocus` (the Filters button) when none is left.
 */
export function RemovableChips({
  chips,
  onRemove,
  onClear,
  fallbackFocus,
}: {
  chips: readonly RemovableChip[];
  onRemove: (chip: RemovableChip) => void;
  onClear: () => void;
  fallbackFocus?: RefObject<HTMLElement | null>;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const focusIndex = useRef<number | null>(null);
  const count = chips.length;
  useEffect(() => {
    const index = focusIndex.current;
    if (index === null) return;
    focusIndex.current = null;
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>("button");
    if (buttons && buttons.length > 0) buttons[Math.min(index, buttons.length - 1)].focus();
    else fallbackFocus?.current?.focus();
  }, [count, fallbackFocus]);
  if (count === 0) return null;
  return (
    <div className="ui-fs-chiprow" data-testid="filter-chips">
      <ul ref={listRef} className="ui-fs-chips" aria-label="Active filters">
        {chips.map((chip, index) => (
          <li key={chip.key} className="ui-fs-active">
            <span>{chip.label}</span>
            <button
              type="button"
              aria-label={`Remove ${chip.groupLabel} filter: ${chip.label}`}
              onClick={() => {
                focusIndex.current = index;
                onRemove(chip);
              }}
            >
              <Icon name="close" size="sm" />
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="ui-fs-clear"
        onClick={() => {
          focusIndex.current = 0;
          onClear();
        }}
      >
        Clear
      </button>
    </div>
  );
}

/** The chips of a FilterSheet's groups that are on. `excludeGroupIds` leaves a group out (the position choice is never repeated as a chip). */
export function FilterChips({
  groups,
  values,
  onApply,
  excludeGroupIds = [],
  fallbackFocus,
}: {
  groups: readonly FilterGroup[];
  values: FilterValues;
  onApply: (next: FilterValues) => void;
  excludeGroupIds?: readonly string[];
  fallbackFocus?: RefObject<HTMLElement | null>;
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
      fallbackFocus={fallbackFocus}
    />
  );
}

/** The Filters button: a round 44px icon button beside the search pill (`round`) or the labelled pill. Teal with the count when filters are on. */
export function FilterTrigger({
  count,
  round = false,
  onClick,
  buttonRef,
  expanded,
  controls,
}: {
  count: number;
  round?: boolean;
  onClick: () => void;
  buttonRef?: RefObject<HTMLButtonElement | null>;
  /** For a panel that opens in place instead of a dialog. */
  expanded?: boolean;
  controls?: string;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className={`${round ? "ui-fs-round" : "ui-fs-trigger"}${count ? " ui-fs-trigger-on" : ""}`}
      {...(expanded === undefined ? { "aria-haspopup": "dialog" as const } : { "aria-expanded": expanded, "aria-controls": controls })}
      aria-label={filterTriggerAria(count)}
      onClick={onClick}
    >
      <svg aria-hidden="true" width={round ? 20 : 16} height={round ? 20 : 16} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
        <path d="M2 4h12M4.5 8h7M7 12h2" />
      </svg>
      {round ? null : <span className="ui-fs-trigger-label">Filters</span>}
      {count ? (
        <span className="ui-fs-badge" aria-hidden="true">
          {count}
        </span>
      ) : null}
    </button>
  );
}

/**
 * One "Filters (n)" button that opens a Sheet of grouped chips, committed
 * with Apply. Replaces a row of native dropdowns and pill rows. The sheet
 * edits a draft: nothing on the page changes until Apply, and closing
 * discards. Active filters show as removable chips under the button.
 *
 * a11y: the sheet is a form (a fieldset and legend per group); single-select
 * groups are radio groups, multi-select groups are toggle buttons with
 * aria-pressed; the count is on the trigger's accessible name; the footer
 * count is a polite live region.
 */
/** One group's chips: a set of toggles (multi) or a radio group with the shared arrow-key behaviour (one choice). */
function FilterOptions({ group, draft, id, onToggle }: { group: FilterGroup; draft: FilterValues; id: string; onToggle: (value: string) => void }) {
  const radios = useRadioGroup(group.multi ? -1 : group.options.findIndex((option) => isChipSelected(group, draft, option.value)));
  return (
    <div className="ui-fs-options" {...(group.multi ? { role: "group" } : radios.group)} aria-label={group.label} id={id}>
      {group.options.map((option, index) => {
        const selected = isChipSelected(group, draft, option.value);
        return (
          <button
            key={option.value}
            type="button"
            {...(group.multi ? { "aria-pressed": selected } : radios.item(index))}
            className={`ui-fs-option${selected ? " ui-fs-option-on" : ""}`}
            onClick={() => onToggle(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function FilterSheet({ title = "Filters", groups, values, onApply, resultCount, showChips = true, round = false, triggerRef: outerRef, className = "", testId }: FilterSheetProps) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<FilterValues>(values);
  const ownRef = useRef<HTMLButtonElement>(null);
  const triggerRef = outerRef ?? ownRef;
  const baseId = useId();
  const count = activeFilterCount(groups, values);
  const shown = visibleGroups(groups);
  const live = resultCount ? resultCount(draft) : null;

  function openSheet() {
    setDraft(values); // always start from what is committed
    setOpen(true);
  }

  return (
    <div className={`ui-fs ${className}`.trim()} data-testid={testId}>
      <div className="ui-fs-bar">
        <FilterTrigger count={count} round={round} onClick={openSheet} buttonRef={triggerRef} />
      </div>
      {showChips ? <FilterChips groups={groups} values={values} onApply={onApply} fallbackFocus={triggerRef} /> : null}
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        size="sm"
        footer={
          <div className="ui-fs-footer">
            <Button variant="ghost" size="sm" onClick={() => setDraft(clearFilters())} disabled={activeFilterCount(groups, draft) === 0}>
              Reset
            </Button>
            <Button
              fullWidth
              disabled={live === 0}
              onClick={() => {
                onApply(draft);
                setOpen(false);
              }}
            >
              <span aria-live="polite">{applyButtonLabel(live)}</span>
            </Button>
          </div>
        }
      >
        <form className="ui-fs-form" onSubmit={(event) => event.preventDefault()}>
          {shown.map((group) => (
            <fieldset key={group.id} className="ui-fs-group">
              <legend className="ui-fs-legend">{group.label}</legend>
              <FilterOptions group={group} draft={draft} id={`${baseId}-${group.id}`} onToggle={(value) => setDraft((current) => toggleFilterValue(group, current, value))} />
            </fieldset>
          ))}
        </form>
      </Sheet>
    </div>
  );
}
