import type { ReactNode } from "react";

/**
 * The one status pill: a small  rounded pill tinted from one
 * semantic color (15% fill of the same color as the text). Owner decision
 * (docs/ui-module-inventory.md B9): rounded pill everywhere. Position badges
 * share the pill shape but keep their own per-position tint in
 * `PositionBadge`; `PlayerInjuryBadge` is this pill at `size="xs"`.
 *
 * `color` is a CSS color expression, normally a semantic token such as
 * `var(--color-success)`, never a raw hex.
 */
export function ToneBadge({
  label,
  color,
  size = "sm",
  title,
  srLabel,
  display,
  testId,
  wrap = false,
  truncate = false,
}: {
  label: string;
  color: string;
  /** `xs` is the dense in-row pill (injury code). */
  size?: "sm" | "xs";
  title?: string;
  /** Full text for screen readers when `label` is an abbreviation. */
  srLabel?: string;
  /** What is drawn in place of `label` (a number that tweens, a TickNumber). `label` stays the text used for sizing, the tooltip and tests. */
  display?: ReactNode;
  testId?: string;
  /** Let a long sentence-style label wrap inside its container instead of widening the page. Multi-word labels wrap on their own (200% text, narrow rows). */
  wrap?: boolean;
  /**
   * One line that ends in an ellipsis when the container is narrower than the label (list-row tags: a long team name used to be
   * cut mid-letter by the row's overflow clip). The full text stays in the tooltip. Takes over from `wrap`.
   */
  truncate?: boolean;
}) {
  return (
    <span
      data-testid={testId}
      title={title ?? (truncate ? label : undefined)}
      className={`${size === "xs" ? "px-1.5 text-caption leading-4 inline-flex items-center" : "px-1.5 py-0.5 text-xs"} font-extrabold  ${truncate ? "block min-w-0 max-w-full overflow-hidden text-ellipsis whitespace-nowrap" : wrap || label.includes(" ") ? "min-w-min max-w-full break-words box-decoration-clone" : "whitespace-nowrap shrink-0"}`}
      style={{
        borderRadius: "var(--radius-pill)",
        background: `color-mix(in srgb, ${color} var(--chip-fill-pct, 15%), transparent)`,
        boxShadow: `inset 0 0 0 1px color-mix(in srgb, ${color} var(--chip-ring-pct, 0%), transparent)`,
        // Ink: the tone mixed toward the primary text color so small tinted pills clear AA (4.5:1) in both themes.
        color: `color-mix(in srgb, ${color} 80%, var(--color-text-primary))`,
        letterSpacing: "var(--letter-spacing-badge)",
      }}
    >
      {srLabel ? (
        <>
          <span aria-hidden="true">{display ?? label}</span>
          <span className="sr-only">{srLabel}</span>
          {title ? <span className="sr-only">{`. ${title}`}</span> : null}
        </>
      ) : title ? (
        // A note that only lived in the tooltip (title=) is also read out: a tooltip cannot be reached from the keyboard or by touch.
        <>
          {display ?? label}
          <span className="sr-only">{`. ${title}`}</span>
        </>
      ) : (
        (display ?? label)
      )}
    </span>
  );
}
