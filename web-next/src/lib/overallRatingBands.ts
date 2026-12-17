/**
 * The overall-rating ring ramp, shared by web and mobile (byte-identical
 * twin, enforced by scripts/check_lib_twins.mjs). Product rule: no red
 * verdicts, so the floor of the ramp is amber (warning), never danger.
 *
 *   0   -> warning (amber)
 *   50  -> premium (gold)
 *   100 -> success (green)
 *
 * Each platform maps the three tone names to its own design tokens and
 * blends between the two returned tones.
 */
export type OverallRatingTone = "warning" | "premium" | "success";

export const OVERALL_RATING_MIDPOINT = 50;
export const OVERALL_RATING_LOW_TONE: OverallRatingTone = "warning";
export const OVERALL_RATING_MID_TONE: OverallRatingTone = "premium";
export const OVERALL_RATING_HIGH_TONE: OverallRatingTone = "success";

export interface OverallRatingBlend {
  /** Rating clamped to 0-100 and rounded. */
  rating: number;
  /** Tone at the lower end of the active segment. */
  from: OverallRatingTone;
  /** Tone at the upper end of the active segment. */
  to: OverallRatingTone;
  /** 0-100: how far the rating sits from `from` toward `to`. */
  toPct: number;
}

export function overallRatingBlend(rating: number): OverallRatingBlend {
  const clamped = Math.max(0, Math.min(100, Math.round(rating)));
  if (clamped <= OVERALL_RATING_MIDPOINT) {
    return {
      rating: clamped,
      from: OVERALL_RATING_LOW_TONE,
      to: OVERALL_RATING_MID_TONE,
      toPct: Math.round((clamped / OVERALL_RATING_MIDPOINT) * 100),
    };
  }
  return {
    rating: clamped,
    from: OVERALL_RATING_MID_TONE,
    to: OVERALL_RATING_HIGH_TONE,
    toPct: Math.round(((clamped - OVERALL_RATING_MIDPOINT) / (100 - OVERALL_RATING_MIDPOINT)) * 100),
  };
}
