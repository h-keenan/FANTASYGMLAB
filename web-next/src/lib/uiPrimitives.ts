/**
 * Shared logic and copy for the batch-1 UI primitives (Tag, PhotoRow, HeroCard, SegmentedControl, LargeTitle,
 * SectionTitle). Byte-identical twin on web and mobile (scripts/check_lib_twins.mjs), no imports, so both
 * platforms agree on tone rules, test ids and the sliding-pill geometry.
 */

/** Tag tones. Product rule: never red. Caution is amber, the floor of every status colour. */
export type TagTone = "positive" | "caution" | "neutral" | "accent";

const RED_ALIASES = new Set(["danger", "negative", "risk", "error", "critical", "red"]);
const TONES: ReadonlySet<string> = new Set(["positive", "caution", "neutral", "accent"]);

/** Any unknown tone is neutral; any red-ish alias is caution (amber), never red. */
export function normalizeTagTone(tone: string | null | undefined): TagTone {
  const key = (tone ?? "").toLowerCase();
  if (RED_ALIASES.has(key)) return "caution";
  return TONES.has(key) ? (key as TagTone) : "neutral";
}

/**
 * "TOP ADD" -> "Top add". Only touches text that is entirely upper case and longer than three letters, so 3-letter
 * badges (WR, TE, FAAB) and mixed-case names pass through unchanged.
 */
export function sentenceCase(text: string | null | undefined): string {
  const value = (text ?? "").trim();
  const letters = value.replace(/[^A-Za-z]/g, "");
  if (letters.length <= 3 || value !== value.toUpperCase()) return value;
  return value.charAt(0) + value.slice(1).toLowerCase();
}

/** Joins the non-empty parts of a sub line ("WR · TM"). Middle dot, never an em-dash. */
export function joinSubParts(parts: ReadonlyArray<string | null | undefined>): string {
  return parts
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" · ");
}

/** Geometry of the sliding pill for `count` equal segments: width and left offset as percentages of the inner track. */
export function segmentedPill(count: number, activeIndex: number): { widthPct: number; offsetPct: number } {
  const n = Math.max(1, Math.floor(count));
  const index = Math.min(n - 1, Math.max(0, Math.floor(activeIndex)));
  return { widthPct: 100 / n, offsetPct: (100 / n) * index };
}

/** Same ids on web (data-testid) and mobile (testID). */
export const PRIMITIVE_TEST_IDS = {
  tag: "tag",
  photoRow: "photo-row",
  heroCard: "hero-card",
  heroAction: "hero-card-action",
  segmented: "segmented-control",
  largeTitle: "large-title",
  sectionTitle: "section-title",
  surface: "surface",
  listRow: "list-row",
  chip: "chip",
} as const;

/** Minimum touch target in px for every tappable kit primitive (Chip, a tappable ListRow, Button). Web `--touch-target-min`. */
export const KIT_MIN_TARGET = 44;

export type SurfaceVariant = "default" | "primary";
export type SurfacePadding = "none" | "sm" | "md" | "lg";

/** Surface padding in px (spacing scale: none 0, sm 8, md 12, lg 16). `md` is the default on both platforms. */
export const SURFACE_PADDING: Record<SurfacePadding, number> = { none: 0, sm: 8, md: 12, lg: 16 };

/** Unknown variant or padding falls back to the default instead of rendering a broken surface. */
export function normalizeSurfaceVariant(variant: string | null | undefined): SurfaceVariant {
  return variant === "primary" ? "primary" : "default";
}
export function normalizeSurfacePadding(padding: string | null | undefined): SurfacePadding {
  return padding === "none" || padding === "sm" || padding === "lg" ? padding : "md";
}

/** True when row `index` of `count` draws a divider below it: every row but the last. */
export function listRowDivider(index: number, count: number): boolean {
  return count > 1 && index >= 0 && index < count - 1;
}

/** One spoken label for a tappable row: "J. Chase, WR, CIN, 91 OVR". Empty parts are skipped. */
export function listRowSpoken(parts: ReadonlyArray<string | null | undefined>): string {
  return parts
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(", ");
}
