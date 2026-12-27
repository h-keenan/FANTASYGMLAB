"use client";

import { useRef, type KeyboardEvent } from "react";

import { PRIMITIVE_TEST_IDS, segmentedPill } from "@/lib/uiPrimitives";

export interface SegmentedControlOption<T extends string> {
  key: T;
  label: string;
}

/**
 * Equal-width segmented control with a sliding neutral fill (Apple segmented control) (batch-1 primitive; twin of
 * mobile/src/components/SegmentedControl.tsx, same props and test id). Sentence-case labels. The pill slides with the smooth
 * spring (--spring-smooth) and does not animate under prefers-reduced-motion. For long or scrolling tab strips keep using PillRow;
 * this is the short two-to-four option switch from the approved sheets. Arrow/Home/End move the selection.
 */
export function SegmentedControl<T extends string>({
  options,
  active,
  onChange,
  ariaLabel,
  testId = PRIMITIVE_TEST_IDS.segmented,
}: {
  options: Array<SegmentedControlOption<T>>;
  active: T;
  onChange: (key: T) => void;
  ariaLabel?: string;
  testId?: string;
}) {
  const found = options.findIndex((option) => option.key === active);
  const index = Math.max(0, found); // no match (nothing chosen yet): no segment is lit and the fill is hidden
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
      role="tablist"
      aria-label={ariaLabel}
      onKeyDown={onKeyDown}
      className="relative flex p-[2px]"
      style={{ borderRadius: "var(--radius-segment)", background: "var(--segment-track)" }}
    >
      <span
        aria-hidden="true"
        className="segment-pill motion-reduce:transition-none pointer-events-none absolute top-[2px] bottom-[2px] left-[2px]"
        style={{
          width: `calc((100% - 4px) * ${pill.widthPct / 100})`,
          transform: `translateX(${(pill.offsetPct / pill.widthPct) * 100}%)`,
          borderRadius: "var(--radius-segment-inner)",
          background: "var(--segment-selected)",
          display: found < 0 ? "none" : undefined,
        }}
      />
      {options.map((option, i) => {
        const selected = option.key === active;
        return (
          <button
            key={option.key}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.key)}
            className="relative z-10 flex flex-1 items-center justify-center whitespace-nowrap px-2 text-body-sm after:absolute after:inset-x-0 after:-inset-y-[2px] after:content-['']"
            style={{ minHeight: 40, fontWeight: selected ? 700 : 600, color: selected ? "var(--color-text-primary)" : "var(--color-text-secondary)" }}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
