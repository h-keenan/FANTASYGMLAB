/**
 * Shared copy and view logic for the Trade hub hero (the top idea as two photo sides and a value edge), its tabs and
 * section headings. Byte-identical twin on web and mobile (scripts/check_lib_twins.mjs), no imports. Sentence case
 * everywhere, middle dots, never an em-dash. Colour rule: a favourable edge is green, an unfavourable one is amber
 * (the floor), never red.
 */

export const TRADE_HUB_COPY = {
  title: "Trade hub",
  forYou: "For you",
  allTrades: "All trades",
  heroKicker: "Top idea for your roster",
  youSend: "You send",
  youGet: "You get",
  valueEdge: "Value edge",
  moreIdeas: "More ideas",
  details: "Details",
  sharePropose: "Share to propose",
  whyThisWorks: "Why this works",
} as const;

export type TradeEdgeTone = "positive" | "caution" | "neutral";

/** Whole numbers with a sign: "+150", "-800", "Even". */
export function tradeEdgeText(gain: number | null | undefined): string {
  const value = typeof gain === "number" && Number.isFinite(gain) ? Math.round(gain) : 0;
  if (value > 0) return `+${value.toLocaleString("en-US")}`;
  if (value < 0) return `-${Math.abs(value).toLocaleString("en-US")}`;
  return "Even";
}

/** The value band word ("Favorable", "Fair", "Slight overpay", "Major overpay") as a tag. Overpay is amber, never red. */
export function tradeBandTag(band: string | null | undefined): { label: string; tone: "positive" | "caution" | "neutral" } | null {
  const text = (band ?? "").trim();
  if (!text) return null;
  const key = text.toLowerCase();
  const label = text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
  if (key.includes("overpay")) return { label, tone: "caution" };
  if (key.startsWith("favor")) return { label, tone: "positive" };
  return { label, tone: "neutral" };
}

/** Tone of the big value-edge number: green when it favours you, amber when it does not, plain when even. */
export function tradeEdgeTone(gain: number | null | undefined, band?: string | null): TradeEdgeTone {
  const value = typeof gain === "number" && Number.isFinite(gain) ? gain : 0;
  if (value < 0 || (band ?? "").toLowerCase().includes("overpay")) return "caution";
  return value > 0 ? "positive" : "neutral";
}

/** "WR · TM · Age 24": the quiet line under an asset name. */
export function tradeAssetSub(asset: { position?: string | null; team?: string | null; age?: number | null }): string {
  const age = typeof asset.age === "number" && asset.age > 0 ? `Age ${Math.round(asset.age)}` : null;
  return [asset.position, asset.team, age]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" · ");
}

/** The whole rationale, trimmed. Never shortened: the screen wraps it instead of clamping it. */
export function tradeFullRationale(idea: { rationale?: string | null }): string | null {
  const text = (idea.rationale ?? "").trim();
  return text || null;
}

/** The partner's team archetype as the one context tag on the hero ("Rebuilding"), or null. */
export function tradePartnerTag(idea: { partner_team_archetype_label?: string | null }): { label: string; tone: "accent" } | null {
  const label = (idea.partner_team_archetype_label ?? "").trim();
  return label ? { label, tone: "accent" } : null;
}
