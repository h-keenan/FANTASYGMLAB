/** A projection as shown to the user: one decimal, or the app's dash when it is missing (never a made-up 0.0). */
export function simProjectionText(projection: number | null | undefined): string {
  return typeof projection === 'number' && Number.isFinite(projection) ? projection.toFixed(1) : '-';
}
