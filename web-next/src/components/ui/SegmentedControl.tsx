"use client";

import { useRef, type KeyboardEvent } from "react";

import { PRIMITIVE_TEST_IDS, segmentedPill } from "@/lib/uiPrimitives";

export interface SegmentedControlOption<T extends string> {
  key: T;
  label: string;
}

/**
 * Equal-width segmented control, as wide as its longest label (one line, never wrapped; grid auto-cols-fr), with a sliding glass pill (batch-1 primitive; twin of
 * mobile/src/components/SegmentedControl.tsx, same props and test id). Sentence-case labels. The pill slides with the smooth
 * spring (--spring-smooth) and does not animate under prefers-reduced-motion. For long or scrolling tab strips keep using PillRow;
 * the label is 15 and eases to 13 on narrow phones, so the switch keeps its place beside a page title (the lib/tabFit.ts limits);
 * this is the short two-to-four option switch from the approved sheets. Arrow/Home/End move the selection.
 */
export function SegmentedControl<T extends string>({
  options,
  active,
  onChange,
  ariaLabel,
  testId = PRIMITIVE_TEST_IDS.segmented,
  radio = false,
}: {
  options: Array<SegmentedControlOption<T>>;
  /** null: nothing chosen yet (a question not answered): no pill, the first segment is the tab stop. */
  active: T | null;
  onChange: (key: T) => void;
  ariaLabel?: string;
  testId?: string;
  /** A question with one answer (radio group of radios) instead of a view switch (tablist of tabs). */
  radio?: boolean;
}) {
  const found = options.findIndex((option) => option.key === active);
  const index = Math.max(0, found);
  const pill = segmentedPill(options.length, index);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const move = (next: number) => {
    const bounded = (next + options.length) % options.length;
    onChange(options[bounded].key);
    refs.current[bounded]?.focus();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowRight") move(index + 1);
    else if (event.key === "ArrowLeft") move(index - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(options.length - 1);
    else return;
    event.preventDefault();
  };
  return (
    <div
      data-testid={testId}
      role={radio ? "radiogroup" : "tablist"}
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className="glass-surface relative grid grid-flow-col auto-cols-fr p-[3px]"
      style={{ borderRadius: "var(--radius-pill)" }}
    >
      {found < 0 ? null : <span
        aria-hidden="true"
        className="segment-pill motion-reduce:transition-none pointer-events-none absolute top-[3px] bottom-[3px] left-[3px]"
        style={{
          width: `calc((100% - 6px) * ${pill.widthPct / 100})`,
          transform: `translateX(${(pill.offsetPct / pill.widthPct) * 100}%)`,
          borderRadius: "var(--radius-pill)",
          background: "color-mix(in srgb, var(--color-accent) 16%, transparent)",
          boxShadow: "inset 0 0 0 1px var(--color-accent)",
        }}
      />}
      {options.map((option, i) => {
        const selected = option.key === active;
        return (
          <button
            key={option.key}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role={radio ? "radio" : "tab"}
            {...(radio ? { "aria-checked": selected } : { "aria-selected": selected })}
            tabIndex={selected || (found < 0 && i === 0) ? 0 : -1}
            onClick={() => onChange(option.key)}
            className="relative z-10 flex items-center justify-center whitespace-nowrap px-2 after:absolute after:inset-x-0 after:-inset-y-[2px] after:content-['']"
            style={{ minHeight: "var(--segmented-height)", fontSize: "clamp(0.8125rem, 3.6vw, var(--segmented-font-size))", fontWeight: selected ? "var(--font-weight-bold)" : "var(--font-weight-semibold)", color: selected ? "var(--color-accent)" : "var(--color-text-secondary)" }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
