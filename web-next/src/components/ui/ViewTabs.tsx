"use client";

import { PillRow } from "@/components/PillRow";

/**
 * A page's view switch with FOUR OR FEWER options (What-If Simulator / Pick'em, Players / Prospects, NFL / My League, Recommended /
 * Explore / Watchlist ...): the shared compact segmented tabs (`PillRow variant={variant}`, ~40px, about the height of the select it
 * replaces), never a dropdown. Five or more options (seasons, weeks, long lists) use `ViewSelect`. `scripts/check_view_select.mjs`
 * fails a `ViewSelect` with four or fewer options. Same props as `ViewSelect`. Mobile twin: `ViewTabs` in components/PageControlRow.tsx.
 */
export function ViewTabs<T extends string>({
  value,
  options,
  onChange,
  label = "View",
  className = "",
  variant = "compact",
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
  label?: string;
  className?: string;
  /** "fill": equal-width segments across the row, so the strip never scrolls sideways when a tab is picked (a short fixed set such as Recaps / Roundup / History / Storylines). */
  variant?: "compact" | "fill";
}) {
  return (
    <div className={`min-w-0 ${className}`.trim()} data-testid="view-tabs">
      <PillRow
        variant={variant}
        ariaLabel={label}
        options={options.map((o) => ({ label: o.label, value: o.value }))}
        active={value}
        onSelect={(next) => onChange(next as T)}
      />
    </div>
  );
}
