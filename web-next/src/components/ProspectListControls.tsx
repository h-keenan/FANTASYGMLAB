"use client";

import { useMemo, useState } from "react";

import { FilterSheet } from "@/components/ui/FilterSheet";
import { Icon } from "@/components/ui/Icon";
import { singleValue, valuesFromSingles, type FilterGroup } from "@/lib/filterSheet";
import {
  PROJECTED_EXPLAINER,
  PROSPECT_POSITION_FILTERS,
  PROSPECT_SORT_OPTIONS,
  type ProspectSortKey,
} from "@/lib/prospectProfile";

const PROSPECT_FILTER_GROUPS: FilterGroup[] = [
  { id: "position", label: "Position", anyValue: "All", options: PROSPECT_POSITION_FILTERS.map((p) => ({ value: p, label: p === "All" ? "Any" : p })) },
  { id: "sort", label: "Sort by", anyValue: "projected", options: PROSPECT_SORT_OPTIONS.map((o) => ({ value: o.value, label: o.label })) },
];

/**
 * The Prospects list controls: ONE row with the search box (name or school) and a Filters button (position and sort in its
 * sheet, the same FilterSheet as Players), and a one-line "What is the projected score?" that opens the explainer.
 * Mobile twin: components/ProspectListControls.tsx.
 */
export function ProspectListControls({
  search,
  onSearchChange,
  position,
  onPositionChange,
  sort,
  onSortChange,
}: {
  search: string;
  onSearchChange: (next: string) => void;
  position: string;
  onPositionChange: (next: string) => void;
  sort: ProspectSortKey;
  onSortChange: (next: ProspectSortKey) => void;
}) {
  const [explainerOpen, setExplainerOpen] = useState(false);
  const values = useMemo(() => valuesFromSingles(PROSPECT_FILTER_GROUPS, { position: position || "All", sort }), [position, sort]);
  return (
    <section className="glass-surface flex flex-col gap-3 p-3" data-testid="prospect-controls">
      <div className="flex items-start gap-2">
        <label className="filter-input flex min-w-0 flex-1 items-center gap-2 px-3" style={{ minHeight: "var(--touch-target-min)", color: "var(--color-text-secondary)" }}>
          <Icon name="search" size="md" />
          <input
            type="search"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search name or school"
            aria-label="Search prospects by name or school"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none"
            style={{ color: "var(--color-text-primary)" }}
          />
        </label>
        <FilterSheet
          title="Filter prospects"
          groups={PROSPECT_FILTER_GROUPS}
          values={values}
          showChips={false}
          testId="prospect-filters"
          onApply={(next) => {
            onPositionChange(singleValue(PROSPECT_FILTER_GROUPS[0], next));
            onSortChange(singleValue(PROSPECT_FILTER_GROUPS[1], next) as ProspectSortKey);
          }}
        />
      </div>
      {explainerOpen ? (
        <div className="flex items-start gap-2 rounded-xl p-3 text-sm" style={{ background: "color-mix(in srgb, var(--color-information) 12%, transparent)", color: "var(--color-text-secondary)" }} data-testid="prospect-explainer">
          <span style={{ color: "var(--color-information)" }}><Icon name="info" size="md" /></span>
          <p className="m-0 min-w-0 flex-1">{PROJECTED_EXPLAINER}</p>
          <button type="button" onClick={() => setExplainerOpen(false)} aria-label="Hide explanation" className="inline-flex min-h-11 min-w-11 items-center justify-center" style={{ color: "var(--color-text-muted)" }}>
            <Icon name="close" size="sm" />
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setExplainerOpen(true)} className="flex min-h-11 items-center gap-1.5 self-start text-xs font-bold" style={{ color: "var(--color-information)" }}>
          <Icon name="info" size="sm" />
          What is the projected score?
        </button>
      )}
    </section>
  );
}
