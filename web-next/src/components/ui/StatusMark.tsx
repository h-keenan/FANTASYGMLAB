/**
 * A small real icon (inline SVG, currentColor) in place of the text glyphs "✓", "○" and "→". Web twin of the Ionicons
 * names mobile uses for the same marks (checkmark-circle, ellipse-outline, chevron-forward). Decorative: the row it sits
 * in carries the accessible label.
 */
export type StatusMarkKind = "check" | "open" | "arrow";

export function StatusMark({ kind, size = 16 }: { kind: StatusMarkKind; size?: number }) {
  return (
    <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" data-status-mark={kind} className="shrink-0">
      {kind === "check" ? <path d="M3.5 8.5l3 3 6-7" /> : null}
      {kind === "open" ? <circle cx="8" cy="8" r="5.6" /> : null}
      {kind === "arrow" ? <path d="M6 3.5L10.5 8 6 12.5" /> : null}
    </svg>
  );
}
