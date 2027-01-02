import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Icon from './Icon';
import PressableScale from './PressableScale';
import ProductTile, { useProductColor } from './ProductTile';
import { useThemeMode } from '../context/ThemeModeContext';
import type { ProductCard } from '../lib/headerMenu.ts';
import { FS, radii, spacing, type ThemeColors } from '../theme';

function Card({ card, selected, onChoose, styles }: { card: ProductCard; selected: boolean; onChoose: (card: ProductCard) => void; styles: ReturnType<typeof createStyles> }) {
  const color = useProductColor(card.product);
  return (
    <PressableScale
      onPress={() => onChoose(card)}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${card.name}, ${card.line}`}
      testID={`product-card-${card.key}`}
      style={[styles.card, selected && { borderColor: color, borderWidth: 2, backgroundColor: `${color}24` }]}
    >
      <ProductTile product={card.product} />
      {selected ? (
        <View style={styles.check}>
          <Icon name="check" size="sm" color={color} />
        </View>
      ) : null}
      <AppText style={styles.name} maxFontSizeMultiplier={1.3}>
        {card.name}
      </AppText>
      <AppText style={styles.line} maxFontSizeMultiplier={1.3}>
        {card.line}
      </AppText>
    </PressableScale>
  );
}

/**
 * The product cards at the top of the header menu: one choice of the group (radio semantics, the selected one announced and checked). Each
 * card is a product tile, the name and one short line, at least 44pt tall. Web twin: components/ProductCards.tsx.
 */
export default function ProductCards({ cards, activeKey, onChoose }: { cards: ProductCard[]; activeKey: string; onChoose: (card: ProductCard) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const found = cards.findIndex((c) => c.key === activeKey);
  const index = Math.max(0, found);
  return (
    <View accessibilityRole="radiogroup" testID="menu-side" style={styles.row}>
      {cards.map((card, i) => (
        <Card key={card.key} card={card} selected={i === index} onChoose={onChoose} styles={styles} />
      ))}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { flexDirection: 'row', gap: spacing.sm },
    card: { flex: 1, minWidth: 0, minHeight: 44, gap: spacing.xs, padding: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.glassInset },
    check: { position: 'absolute', top: spacing.md, right: spacing.md },
    name: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary, marginTop: spacing.xs },
    line: { fontSize: FS.caption, color: colors.textSecondary },
  });
}
