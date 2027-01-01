"use client";

import { useState } from "react";

import { PillRow } from "@/components/PillRow";
import { Icon } from "@/components/ui/Icon";
import { Sheet } from "@/components/ui/Sheet";
import {
  PROJECTED_EXPLAINER,
  PROSPECT_POSITION_FILTERS,
  PROSPECT_SORT_OPTIONS,
  prospectSortLabel,
  type ProspectSortKey,
} from "@/lib/prospectProfile";
import { useRadioGroup } from "@/lib/useRadioGroup";

/**
 * The Prospects list controls: a search box (name or school), the position filter, a sort button that opens a sheet of
 * sort options, and a one-line explainer of the projected score that can be put away. Mobile twin: components/ProspectListControls.tsx.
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
  const [sortOpen, setSortOpen] = useState(false);
  const [explainerOpen, setExplainerOpen] = useState(true);
  const sortRadios = useRadioGroup(PROSPECT_SORT_OPTIONS.findIndex((o) => o.value === sort), { selectOnMove: false });
  return (
    <section className="glass-surface flex flex-col gap-3 p-3" data-testid="prospect-controls">
      <label className="filter-input flex items-center gap-2 px-3" style={{ minHeight: "var(--touch-target-min)", color: "var(--color-text-secondary)" }}>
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
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <PillRow
            variant="scroll"
            ariaLabel="Position"
            options={PROSPECT_POSITION_FILTERS.map((p) => ({ label: p, value: p }))}
            active={position || "All"}
            onSelect={onPositionChange}
          />
        </div>
        <button
          type="button"
          onClick={() => setSortOpen(true)}
          aria-haspopup="dialog"
          className="filter-input inline-flex shrink-0 items-center gap-1.5 px-3 text-sm font-bold"
          style={{ minHeight: "var(--touch-target-min)", color: "var(--color-text-primary)" }}
          data-testid="prospect-sort-button"
        >
          <Icon name="sort" size="sm" />
          <span className="whitespace-nowrap">{prospectSortLabel(sort)}</span>
          <Icon name="chevron-down" size="sm" />
        </button>
      </div>
      {explainerOpen ? (
        <div className="flex items-start gap-2 rounded-xl p-3 text-sm" style={{ background: "color-mix(in srgb, var(--color-information) 12%, transparent)", color: "var(--color-text-secondary)" }} data-testid="prospect-explainer">
          <span style={{ color: "var(--color-information)" }}><Icon name="info" size="md" /></span>
          <p className="m-0 min-w-0 flex-1">{PROJECTED_EXPLAINER}</p>
          <button type="button" onClick={() => setExplainerOpen(false)} aria-label="Hide explanation" style={{ color: "var(--color-text-muted)" }}>
            <Icon name="close" size="sm" />
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setExplainerOpen(true)} className="flex items-center gap-1.5 self-start text-xs font-bold" style={{ color: "var(--color-information)" }}>
          <Icon name="info" size="sm" />
          What is the projected score?
        </button>
      )}
      <Sheet open={sortOpen} onClose={() => setSortOpen(false)} title="Sort prospects" size="sm">
        <div {...sortRadios.group} aria-label="Sort by" className="flex flex-col gap-2 pb-2">
          {PROSPECT_SORT_OPTIONS.map((option, sortIndex) => {
            const selected = option.value === sort;
            return (
              <button
                key={option.value}
                type="button"
                {...sortRadios.item(sortIndex)}
                onClick={() => {
                  onSortChange(option.value);
                  setSortOpen(false);
                }}
                className="glass-nested flex items-center justify-between gap-2 px-4 text-left text-base font-bold"
                style={{ minHeight: "var(--touch-target-min)", color: selected ? "var(--color-accent)" : "var(--color-text-primary)" }}
              >
                {option.label}
                {selected ? <Icon name="check" size="md" /> : null}
              </button>
            );
          })}
        </div>
      </Sheet>
    </section>
  );
}
