import React, { useMemo, useState } from 'react';
import { LayoutAnimation, Platform, ScrollView, StyleSheet, UIManager, View, useWindowDimensions } from 'react-native';

import AppText from './AppText';
import { swipeLockProps } from './swipeLock';
import { useThemeMode } from '../context/ThemeModeContext';
import { railIndex, railPosition } from '../lib/cardRail';
import { useReducedMotion } from '../lib/useMotion';
import { FS, fontWeights, spacing } from '../theme';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) UIManager.setLayoutAnimationEnabledExperimental(true);

const GAP = spacing.sm;
/** What shows of the next card: its edge, never half a word. */
const PEEK = spacing.md;

/**
 * A row of big cards you swipe one at a time. The row is as tall as the card in view, so a short card never sits above a hole left by a
 * tall one; "1 of 3" says how many there are. Web twin: components/ui/CardCarousel.tsx.
 */
export default function CardCarousel({ children, label }: { children: React.ReactNode; label: string }) {
  const { colors } = useThemeMode();
  const { width: windowWidth } = useWindowDimensions();
  const reduced = useReducedMotion();
  const cards = useMemo(() => React.Children.toArray(children), [children]);
  const [rowWidth, setRowWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const [heights, setHeights] = useState<Record<number, number>>({});
  const itemWidth = Math.max(220, (rowWidth || windowWidth - 64) - PEEK);
  const step = itemWidth + GAP;
  const at = Math.min(index, Math.max(0, cards.length - 1));
  const target = heights[at] ? heights[at] + GAP * 2 : 0;

  const show = (next: number) => {
    if (next === index) return;
    // The height settles with the swipe; with reduced motion it just changes.
    if (!reduced) LayoutAnimation.configureNext(LayoutAnimation.create(180, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
    setIndex(next);
  };

  return (
    <View onLayout={(e) => setRowWidth(e.nativeEvent.layout.width)}>
      <View style={[styles.bleed, target ? { height: target } : null]}>
        <ScrollView
          horizontal
          {...swipeLockProps}
          showsHorizontalScrollIndicator={false}
          snapToInterval={step}
          decelerationRate="fast"
          scrollEventThrottle={32}
          onScroll={(e) => {
            const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
            show(railIndex(contentOffset.x, step, cards.length, contentSize.width - layoutMeasurement.width));
          }}
          contentContainerStyle={styles.content}
          accessibilityLabel={label}
        >
          {cards.map((card, i) => (
            <View
              key={i}
              style={{ width: itemWidth }}
              onLayout={(e) => {
                const h = e.nativeEvent.layout.height;
                setHeights((was) => (was[i] === h ? was : { ...was, [i]: h }));
              }}
            >
              {card}
            </View>
          ))}
        </ScrollView>
      </View>
      {cards.length > 1 ? <AppText style={[styles.position, { color: colors.textTertiary }]}>{railPosition(at, cards.length)}</AppText> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // The scroll box clips at its edges: room inside for the cards' shadows.
  bleed: { marginHorizontal: -GAP, marginVertical: -GAP },
  content: { gap: GAP, padding: GAP, alignItems: 'flex-start' },
  position: { paddingTop: GAP + spacing.xs, textAlign: 'center', fontSize: FS.caption, fontWeight: fontWeights.bold, fontVariant: ['tabular-nums'] },
});
