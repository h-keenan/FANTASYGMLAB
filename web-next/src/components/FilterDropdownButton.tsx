"use client";

import { useState } from "react";

import { PickerSheet } from "@/components/PickerSheet";
import { Icon } from "@/components/ui/Icon";

/**
 * One view or filter choice as a small button that opens the shared drop-down (PickerSheet). Twin of the app's FilterDropdownButton in its
 * `select` form: it always reads the current value. Use it for a choice inside a page section; a page has one tab row, not two.
 */
export function FilterDropdownButton<T extends string>({
  label,
  options,
  value,
  onChange,
  testId,
}: {
  /** What is being chosen: the sheet's title and the start of the button's spoken name. */
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value)?.label ?? "";
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}, ${current}`}
        data-testid={testId}
        onClick={() => setOpen(true)}
        className="inline-flex min-w-0 items-center gap-1 px-3 text-label font-semibold"
        style={{
          minHeight: "var(--touch-target-min)",
          borderRadius: "var(--radius-md)",
          border: "var(--border-width-default) solid var(--color-border)",
          background: "var(--color-surface-inset)",
          color: "var(--color-text-secondary)",
        }}
      >
        <span className="truncate">{current}</span>
        <Icon name="chevron-down" size="sm" />
      </button>
      <PickerSheet open={open} onClose={() => setOpen(false)} title={label} options={options} value={value} onPick={onChange} />
    </>
  );
}
