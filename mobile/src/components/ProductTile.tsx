import React from 'react';
import { View } from 'react-native';

import TabIcon from './TabIcon';
import { useThemeMode } from '../context/ThemeModeContext';
import { topicColor } from '../lib/destinationAccent';
import type { ProductKey } from '../lib/headerPlace.ts';
import type { TabIconName } from '../lib/tabIcons';
import { TILE_GLYPH, TILE_RADIUS, TILE_SIZE, TILE_TINT, alphaHex } from '../lib/topicColors';

/** One icon per product: football, basketball, the controller for Fantasy Sim (lib/tabIcons.ts). */
const PRODUCT_GLYPH: Record<ProductKey, TabIconName> = { football: 'football', basketball: 'basketball', sim: 'controller' };

/** The colour a product wears: its topic (lib/topicColors.ts), so the tile, the product name and the pages agree. */
export function useProductColor(product: ProductKey): string {
  const { colors } = useThemeMode();
  return topicColor(colors, product);
}

/**
 * THE product tile: the shared icon tile look (TILE_SIZE, TILE_RADIUS, TILE_TINT of the topic colour, no outline) holding the product's
 * icon. The header button, the product cards in the menu and the solo game's header all draw it. Decorative: the text next to it names the
 * product. Web twin: components/ProductTile.tsx.
 */
export default function ProductTile({ product, size = TILE_SIZE }: { product: ProductKey; size?: number }) {
  const color = useProductColor(product);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID={`product-tile-${product}`}
      style={{ width: size, height: size, borderRadius: TILE_RADIUS, alignItems: 'center', justifyContent: 'center', backgroundColor: `${color}${alphaHex(TILE_TINT)}` }}
    >
      <TabIcon name={PRODUCT_GLYPH[product]} color={color} size={Math.round((size * TILE_GLYPH) / TILE_SIZE)} />
    </View>
  );
}
