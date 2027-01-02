"use client";

import { useMemo, useState } from "react";

import { Icon } from "@/components/ui/Icon";
import { ListToolbar } from "@/components/ui/ListControls";
import { TERMS } from "@/lib/terms";
import { singleValue, valuesFromSingles, type FilterGroup } from "@/lib/filterSheet";
import { PROJECTED_EXPLAINER, PROSPECT_POSITION_FILTERS } from "@/lib/prospectProfile";

const SHOW_GROUP: FilterGroup = {
  id: "show",
  label: "Show",
  anyValue: "all",
  options: [
    { value: "all", label: "All" },
    { value: "watchlist", label: TERMS.followedProspects },
  ],
};
const SHOW_GROUPS: FilterGroup[] = [SHOW_GROUP];

/**
 * The Prospects list controls (Module 8): the shared list toolbar with one search pill (name or school), the one position control, and
 * the round Filters button only for a viewer who can follow prospects (All / Following is its group; sort is the page's sort line above
 * the list). A one-line "What is the projected score?" opens the explainer. Mobile twin: components/ProspectListControls.tsx.
 */
export function ProspectListControls({
  search,
  onSearchChange,
  position,
  onPositionChange,
  show,
  onShowChange,
}: {
  search: string;
  onSearchChange: (next: string) => void;
  position: string;
  onPositionChange: (next: string) => void;
  /** "all" or "watchlist". Omit both for a viewer who cannot follow (there is then no Filters button). */
  show?: "all" | "watchlist";
  onShowChange?: (next: "all" | "watchlist") => void;
}) {
  const [explainerOpen, setExplainerOpen] = useState(false);
  const values = useMemo(() => valuesFromSingles(SHOW_GROUPS, { show: show ?? "all" }), [show]);
  return (
    <section className="glass-surface flex flex-col gap-3 p-3" data-testid="prospect-controls">
      <ListToolbar
        search={{ value: search, onChange: onSearchChange, label: "Search prospects by name or school" }}
        filters={
          onShowChange
            ? {
                title: "Filter prospects",
                groups: SHOW_GROUPS,
                values,
                testId: "prospect-filters",
                onApply: (next) => onShowChange(singleValue(SHOW_GROUP, next) === "watchlist" ? "watchlist" : "all"),
              }
            : undefined
        }
        position={{ ariaLabel: "Position", options: PROSPECT_POSITION_FILTERS.map((p) => ({ value: p, label: p })), active: position || "All", onChange: onPositionChange }}
        testId="prospect-toolbar"
      />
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
