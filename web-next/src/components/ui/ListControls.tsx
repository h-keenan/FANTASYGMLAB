"use client";

import { useRef, type ReactNode } from "react";

import { Button } from "@/components/Button";
import { PillRow } from "@/components/PillRow";
import { ExpandingSearch } from "@/components/ui/ExpandingSearch";
import { FilterChips, FilterSheet, type FilterSheetProps } from "@/components/ui/FilterSheet";
import { ViewSelect } from "@/components/ui/ViewSelect";
import { activeFilterCount, type FilterValues } from "@/lib/filterSheet";
import { listCountLabel, listEmptyCopy, showMoreLabel } from "@/lib/listControls";

import "./ui.css";

export type ListToolbarProps = {
  search: { value: string; onChange: (next: string) => void; label?: string; placeholder?: string; autoFocus?: boolean; focusKey?: string | number };
  /** The page's existing filter sheet. Leave out where the page has no extra filters (no Filters button). */
  filters?: Pick<FilterSheetProps, "groups" | "values" | "onApply" | "resultCount" | "title" | "testId">;
  /** Filter groups that are shown by their own control (the position) and so are never repeated as a chip. */
  chipExcludeGroupIds?: readonly string[];
  /** The one position control: All, QB, RB ... (the scrolling PillRow, so nothing is cut off at 320px). */
  position?: { options: ReadonlyArray<{ label: string; value: string }>; active: string; onChange: (value: string) => void; ariaLabel?: string };
  /** Extra controls in the search row after the Filters button (a page's own toggle). */
  rowEnd?: ReactNode;
  testId?: string;
};

/**
 * THE list toolbar (Module 8): one search pill with the round Filters button beside it, the one position control under it, and the
 * removable chips of the filters that are on (the row does not exist when none are). Built from ExpandingSearch, FilterSheet and
 * PillRow, so every player list reads the same. Mobile twin: components/ListControls.tsx.
 */
export function ListToolbar({ search, filters, chipExcludeGroupIds, position, rowEnd, testId = "list-toolbar" }: ListToolbarProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <div className="flex w-full min-w-0 flex-col gap-2" data-testid={testId}>
      <div className="flex items-center gap-2">
        <ExpandingSearch key={search.focusKey} autoFocus={search.autoFocus} field value={search.value} onChange={search.onChange} label={search.label} placeholder={search.placeholder} testId="list-search" />
        {filters ? <FilterSheet {...filters} round showChips={false} triggerRef={triggerRef} className="shrink-0" /> : null}
        {rowEnd}
      </div>
      {position ? <PillRow variant="scroll" ariaLabel={position.ariaLabel ?? "Position"} options={[...position.options]} active={position.active} onSelect={position.onChange} /> : null}
      {filters ? <FilterChips groups={filters.groups} values={filters.values} onApply={filters.onApply} excludeGroupIds={chipExcludeGroupIds} fallbackFocus={triggerRef} /> : null}
    </div>
  );
}

/** How many narrowing filters are on, for the "nothing found" copy (the chips the toolbar shows, plus the position when it is not All). */
export function toolbarFiltersOn(filters: Pick<FilterSheetProps, "groups" | "values"> | undefined, excludeGroupIds: readonly string[] = [], positionOn = false): number {
  const groups = filters ? filters.groups.filter((group) => !excludeGroupIds.includes(group.id)) : [];
  return (filters ? activeFilterCount(groups, filters.values) : 0) + (positionOn ? 1 : 0);
}

/**
 * The one line above a list: the count on the left ("214 players", "18 running backs"), the sort on the right, only where the page
 * sorts today. The count is a polite live region so a change is announced. Pass `count` only when the page really knows it.
 */
export function ListSummary<T extends string>({
  count,
  position,
  text,
  sort,
  testId = "list-summary",
}: {
  count: number | null;
  position?: string | null;
  /** Page words instead of the count ("Loading players"); use while the count is not known. */
  text?: string;
  testId?: string;
  sort?: { value: T; options: ReadonlyArray<{ value: T; label: string }>; onChange: (value: T) => void; label?: string };
}) {
  return (
    <div className="list-summary" data-testid={testId}>
      <span aria-live="polite">{text ?? (count === null ? "" : listCountLabel(count, position))}</span>
      {/* view-select-ok: a sort (often three or four choices), not a view switch; the options come from the page */}
      {sort ? <ViewSelect label={sort.label ?? "Sort"} value={sort.value} options={sort.options} onChange={sort.onChange} className="ml-auto" /> : null}
    </div>
  );
}

/** End of list: one secondary "Show 25 more" with the real number, or nothing when the list is complete. */
export function ShowMoreButton({ pageSize, remaining, onShowMore, busy = false }: { pageSize: number; remaining: number; onShowMore: () => void; busy?: boolean }) {
  const label = showMoreLabel(pageSize, remaining);
  if (!label) return null;
  return (
    <Button variant="secondary" fullWidth onClick={onShowMore} disabled={busy} data-testid="list-show-more">
      {busy ? "Loading" : label}
    </Button>
  );
}

/**
 * "Nothing found": a list that has data but no match. The title says why ("No running backs named “Rivrs”"), one short line,
 * and a button that works. A load failure and a list with no data at all are different states: do not route them here.
 */
export function ListEmpty({ query, position, filtersOn, onClearSearch, onClearFilters }: { query: string; position?: string | null; filtersOn: number; onClearSearch: () => void; onClearFilters: () => void }) {
  const copy = listEmptyCopy({ query, position, filtersOn });
  return (
    <div className="glass-surface flex flex-col items-center gap-2 px-4 py-5 text-center" data-testid="list-empty" role="status">
      <p className="m-0 text-base font-bold" style={{ color: "var(--color-text-primary)" }}>
        {copy.title}
      </p>
      <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>
        {copy.body}
      </p>
      {copy.action ? (
        <Button variant="secondary" fullWidth onClick={copy.action === "Clear search" ? onClearSearch : onClearFilters}>
          {copy.action}
        </Button>
      ) : null}
    </div>
  );
}

export type { FilterValues };
