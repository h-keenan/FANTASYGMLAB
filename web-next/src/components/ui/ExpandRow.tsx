"use client";

import { useId, useState, type ReactNode } from "react";

import { Collapse } from "@/components/ui/Presence";
import { EXPAND_CHEVRON_WIDTH, EXPAND_ROW_MIN_HEIGHT, ExpandChevron, ExpandPanel, IconTile, ValueChip } from "@/components/ui/ExpandHeader";
import type { CompactTone } from "@/lib/compactModule";
import type { TabIconName } from "@/lib/tabIcons";
import type { Topic } from "@/lib/topicColors";

/**
 * THE one-line expandable row (docs/ui-patterns.md, "ExpandRow"): a leading mark (usually a player avatar), ONE short
 * line, an optional trailing action, and a chevron. Tapping the line opens `children` (the full reason / detail) under
 * it; the trailing action works without opening. Rows sit in an `ExpandRowGroup` (one grouped surface with dividers, never
 * a card per row). Used by Today's "This week" overview rows. Mobile twin: components/ExpandRow.tsx.
 */
export function ExpandRow({
  icon,
  tone,
  topic,
  value,
  valueTone,
  valueWrap = false,
  leading,
  title,
  caption,
  chips,
  action,
  badge,
  children,
  testId,
  label,
  defaultOpen = false,
  id,
  onToggle,
  className,
}: {
  /** Tinted icon tile used as the leading mark when there is no `leading` (an avatar). */
  icon?: TabIconName;
  tone?: CompactTone;
  /** The page topic that colours the tile glyph (see IconTile). */
  topic?: Topic;
  /** The ONE value chip before the chevron. */
  value?: ReactNode;
  valueTone?: CompactTone;
  /** The value is words ("Worst record first"): it wraps instead of staying on one line, and rows without detail keep the chevron's space so the values line up. */
  valueWrap?: boolean;
  leading?: ReactNode;
  /** The one short line (at most about six words). */
  title: ReactNode;
  /** Optional muted second part on the same line (a figure, a count). */
  caption?: ReactNode;
  /** Optional wrapping chip strip (status pills) under the line. */
  chips?: ReactNode;
  /** The row's one button / link; sits outside the toggle so it is usable collapsed. */
  action?: ReactNode;
  /** A status chip on the TITLE line (Worth a look, Possibly inactive): it wraps under a long name instead of taking a column from the text. Not interactive; use `action` for a button. */
  badge?: ReactNode;
  /** The detail behind the tap. Omit for a row that is only a line + action. */
  children?: ReactNode;
  testId?: string;
  /** Plain-text name for the toggle's accessible label. */
  label: string;
  defaultOpen?: boolean;
  /** Called with the new state when the row is tapped (analytics). */
  onToggle?: (open: boolean) => void;
  /** Extra classes on the row's <li> (a standalone glass card instead of a row in an ExpandRowGroup). */
  className?: string;
  /** DOM id for the row (a page fragment such as `#alerts` scrolls to it). */
  id?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  const hasBody = children != null && children !== false;
  const line = (
    <>
      {leading ?? (icon ? <IconTile icon={icon} tone={tone} topic={topic} /> : null)}
      <span className="flex min-w-0 flex-1 flex-col">
        {badge ? (
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="min-w-0 text-body font-semibold leading-snug">{title}</span>
            {badge}
          </span>
        ) : (
          <span className="text-body font-semibold leading-snug">{title}</span>
        )}
        {caption ? (
          <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
            {caption}
          </span>
        ) : null}
        {chips ? <span className="mt-1 flex flex-wrap gap-1">{chips}</span> : null}
      </span>
    </>
  );
  return (
    <li id={id} className={className ? `flex flex-col ${className}` : "flex flex-col"} style={id ? { scrollMarginTop: "calc(var(--shell-header-height, 3.5rem) + 0.5rem)" } : undefined} data-testid={testId}>
      <div className="flex items-center gap-2 py-2" data-press={hasBody ? "card" : undefined} style={{ minHeight: EXPAND_ROW_MIN_HEIGHT }}>
        {hasBody ? (
          <button type="button" onClick={() => {
              onToggle?.(!open);
              setOpen((v) => !v);
            }} aria-expanded={open} aria-controls={bodyId} aria-label={`${label}. ${open ? "Hide" : "Show"} details`} className="flex min-w-0 flex-1 items-center gap-2 text-left" style={{ minHeight: EXPAND_ROW_MIN_HEIGHT, color: "inherit" }} data-testid={testId ? `${testId}-toggle` : undefined}>
            {line}
            {value != null && value !== "" ? <ValueChip tone={valueTone} wrap={valueWrap}>{value}</ValueChip> : null}
            <ExpandChevron open={open} />
          </button>
        ) : (
          <span className="flex min-w-0 flex-1 items-center gap-2">{line}{value != null && value !== "" ? <ValueChip tone={valueTone} wrap={valueWrap}>{value}</ValueChip> : null}{valueWrap ? <span aria-hidden="true" className="shrink-0" style={{ width: EXPAND_CHEVRON_WIDTH }} /> : null}</span>
        )}
        {action ? <span className="shrink-0">{action}</span> : null}
      </div>
      {hasBody ? (
        <Collapse open={open} id={bodyId}>
          <ExpandPanel tone={tone}>{children}</ExpandPanel>
        </Collapse>
      ) : null}
    </li>
  );
}

/** The grouped surface for a stack of ExpandRows: one glass card, hairline dividers between rows. */
export function ExpandRowGroup({ accent, children, testId }: { accent: string; children: ReactNode; testId?: string }) {
  return (
    <ul className="glass-surface m-0 flex list-none flex-col px-3 py-0 [&>li+li]:border-t [&>li+li]:border-[var(--color-border)]" style={{ borderLeft: `var(--border-width-semantic) solid ${accent}`, borderRadius: "var(--radius-card, 12px)" }} data-testid={testId}>
      {children}
    </ul>
  );
}
