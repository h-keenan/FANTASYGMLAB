"use client";

import { injuryChipLetter, type InjuryChipView } from "@/lib/injuryChip";

/** The fields the chip draws; a roster row passes just these. */
type InjuryChipLike = Pick<InjuryChipView, 'tone' | 'text' | 'ariaLabel' | 'pulse'> & Partial<Pick<InjuryChipView, 'kind'>>;

/**
 * The injury chip (coridian_, 2026-12-18): a small medical glyph plus short status text ("IR | ? wks", "Out",
 * "Doubtful", "Questionable"). Red (--color-injury) for IR / PUP / Out / Doubtful, yellow (--color-injury-q) for
 * Questionable. Red is allowed for THIS chip and its glyph only. With `onToggle` it is the one control that opens the
 * injury panel (aria-expanded); without it, a static label. The pulse reuses the prestige-glow cross-fade
 * (globals.css `.prestige-glow`, paused to a still glow under prefers-reduced-motion) and is purely decorative.
 * Mobile twin: mobile/src/components/InjuryChip.tsx.
 */
export function InjuryChip({
  chip,
  expanded,
  onToggle,
  controlsId,
  testId = "injury-chip",
  compact = false,
}: {
  chip: InjuryChipLike;
  expanded?: boolean;
  onToggle?: () => void;
  controlsId?: string;
  testId?: string;
  /** Small enough to sit on a line of text (the quick view's position and team line): no icons, a tap area larger than its face, and just the letter where the word does not fit. */
  compact?: boolean;
}) {
  const color = chip.tone === "danger" ? "var(--color-injury)" : "var(--color-injury-q)";
  const soft = chip.tone === "danger" ? "var(--color-injury-soft)" : "var(--color-injury-q-soft)";
  const letter = compact && chip.kind ? injuryChipLetter(chip.kind) : null;
  const body = compact ? (
    <>
      <span aria-hidden="true" className={letter ? "injury-chip-word" : undefined}>{chip.text}</span>
      {letter ? <span aria-hidden="true" className="injury-chip-letter">{letter}</span> : null}
    </>
  ) : (
    <>
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false" data-testid="injury-chip-glyph">
        <rect x="1.5" y="3.5" width="13" height="10" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path d="M6 3.5V2.6c0-.6.4-1.1 1-1.1h2c.6 0 1 .5 1 1.1v.9M8 6.5v4M6 8.5h4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      <span aria-hidden="true">{chip.text}</span>
      {onToggle ? (
        <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true" focusable="false" style={{ transform: expanded ? "rotate(180deg)" : undefined }}>
          <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : null}
    </>
  );
  const style = {
    minHeight: compact ? 22 : onToggle ? 44 : 24,
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: compact ? "0 7px" : "0 10px",
    borderRadius: "var(--radius-pill)",
    border: `1px solid color-mix(in srgb, ${color} 55%, transparent)`,
    background: soft,
    color,
    font: "inherit",
    fontWeight: 800,
    lineHeight: 1,
    whiteSpace: "nowrap",
  } as const;
  const control = onToggle ? (
    <button type="button" onClick={onToggle} aria-expanded={expanded === true} aria-controls={controlsId} aria-label={chip.ariaLabel} data-testid={testId} data-tone={chip.tone} className={compact ? "text-caption injury-chip--compact" : "text-caption"} style={{ ...style, cursor: "pointer" }}>
      {body}
    </button>
  ) : (
    <span role="img" aria-label={chip.ariaLabel} data-testid={testId} data-tone={chip.tone} className={compact ? "text-caption injury-chip--compact" : "text-caption"} style={style}>
      {body}
    </span>
  );
  if (!chip.pulse) return control;
  return (
    <span
      className="prestige-glow prestige-glow--pill"
      data-testid="injury-chip-pulse"
      style={{ "--glow-color": "var(--color-injury-glow)", "--glow-min": "3px", "--glow-max": "9px", "--glow-duration": "1.5s" } as React.CSSProperties}
    >
      {control}
    </span>
  );
}
