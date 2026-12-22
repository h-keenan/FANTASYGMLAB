import type { ProjectedRating } from './api';

// Mirrors web-next/src/lib/collegeScoutingPresentation.ts (projected rating helpers).
/** "Projected 72": the automated rookie/devy rating, always labelled as a projection. */
export function projectedRatingLabel(rating: ProjectedRating | null | undefined): string | null {
  if (!rating || typeof rating.value !== "number") return null;
  return `Projected ${rating.value}`;
}

/** Hover / accessibility text: what the number is built from and that it is not a verified grade. */
export function projectedRatingNote(rating: ProjectedRating): string {
  const basis = rating.basis === "draft_capital" ? "NFL draft capital plus college production" : "college production, efficiency, recruiting and class year";
  return `Automated projection from ${basis}. Confidence: ${rating.confidence}. Not a verified grade.`;
}
