"use client";

import { ReviewGlyphIcon } from "@/components/SimReviewGlyph";
import { simToneColor } from "@/components/SimGameParts";
import type { ReviewGlyph, ReviewTone } from "@/lib/simReview";

// Split out of SeasonReviewSections so the always-loaded sim screens do not pull
// the whole review renderer (charts, recap cards) just for a glyph chip.
export function ReviewGlyphChip({ glyph, tone, size = 28 }: { glyph: ReviewGlyph; tone: ReviewTone; size?: number }) {
  const color = simToneColor(tone);
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size, borderRadius: "var(--radius-pill)", color, background: `color-mix(in srgb, ${color} var(--chip-fill-pct, 15%), transparent)` }}
    >
      <ReviewGlyphIcon glyph={glyph} size={Math.round(size * 0.58)} />
    </span>
  );
}
