import { TabGlyph } from "@/components/TabGlyph";
import type { ProductKey } from "@/lib/headerPlace";
import { TILE_GLYPH, TILE_RADIUS, TILE_SIZE, TILE_TINT, topicToken } from "@/lib/topicColors";
import type { TabIconName } from "@/lib/tabIcons";

/** One icon per product: football, basketball, the controller for Fantasy Sim (lib/tabIcons.ts). */
const PRODUCT_GLYPH: Record<ProductKey, TabIconName> = { football: "football", basketball: "basketball", sim: "controller" };

/** The colour token a product wears: its topic (lib/topicColors.ts), so the tile, the product name and the pages agree. */
export const productColorVar = (product: ProductKey): string => `var(--color-${topicToken(product)})`;

/**
 * THE product tile: the shared icon tile look (TILE_SIZE, TILE_RADIUS, TILE_TINT of the topic colour, no outline) holding the product's
 * icon. The header button, the product cards in the menu and the solo game's header all draw it. Decorative: the text next to it names the
 * product. Mobile twin: mobile/src/components/ProductTile.tsx.
 */
export function ProductTile({ product, size = TILE_SIZE }: { product: ProductKey; size?: number }) {
  const color = productColorVar(product);
  return (
    <span
      aria-hidden="true"
      data-testid={`product-tile-${product}`}
      className="inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size, borderRadius: TILE_RADIUS, color, background: `color-mix(in srgb, ${color} ${TILE_TINT}%, transparent)` }}
    >
      <TabGlyph name={PRODUCT_GLYPH[product]} size={Math.round((size * TILE_GLYPH) / TILE_SIZE)} />
    </span>
  );
}
