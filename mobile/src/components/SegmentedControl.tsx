import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import AppText from './AppText';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { SPRING } from '../lib/motion';
import { PRIMITIVE_TEST_IDS } from '../lib/uiPrimitives';
import { layout, radii, spacing, type ThemeColors, FS } from '../theme';

export interface SegmentedControlOption<T extends string> {
  key: T;
  label: string;
}

/**
 * Segmented control sized to its labels (a segment never shrinks below its own text, so a label never wraps; spare room is shared out) with a sliding neutral fill (Apple segmented control) (batch-1 primitive; twin of web-next
 * components/ui/SegmentedControl.tsx, same props and test ids). Sentence-case labels. The pill slides with the smooth
 * spring and snaps instantly under reduce motion. For long or scrolling tab strips keep using
 * SegmentedTabBar; this is the short two-to-four option switch from the approved sheets.
 */
export default function SegmentedControl<T extends string>({
  options,
  active,
  onChange,
  testID = PRIMITIVE_TEST_IDS.segmented,
  radio = false,
  accessibilityLabel,
}: {
  options: Array<SegmentedControlOption<T>>;
  /** null: nothing chosen yet (a question not answered): no pill. */
  active: T | null;
  onChange: (key: T) => void;
  testID?: string;
  /** A question with one answer (radio group of radios) instead of a view switch (tablist of tabs). */
  radio?: boolean;
  /** Names the group for a screen reader (the question). */
  accessibilityLabel?: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const reduceMotion = useReducedMotion();
  // Each segment reports where it sits; the pill follows the measured box of the chosen one (the segments are not equal widths).
  const [boxes, setBoxes] = useState<Array<{ x: number; width: number } | undefined>>([]);
  const slide = useRef(new Animated.Value(0)).current;
  const placed = useRef(false);
  const found = options.findIndex((option) => option.key === active);
  const index = Math.max(0, found);
  const box = boxes[index];
  const inner = box ? box.width : 0;
  const pillWidth = box ? box.width : 0;
  const target = box ? box.x : 0;

  useEffect(() => {
    if (!inner) return;
    if (!placed.current || reduceMotion) {
      slide.setValue(target);
      placed.current = true;
      return;
    }
    Animated.spring(slide, { toValue: target, ...SPRING.smooth, useNativeDriver: true }).start();
  }, [inner, target, reduceMotion, slide]);

  return (
    <View testID={testID} style={styles.track} accessibilityRole={radio ? 'radiogroup' : 'tablist'} accessibilityLabel={accessibilityLabel}>
      <View style={styles.inner}>
        {inner && found >= 0 ? <Animated.View pointerEvents="none" style={[styles.pill, { width: pillWidth, transform: [{ translateX: slide }] }]} /> : null}
        {options.map((option, i) => {
          const selected = option.key === active;
          return (
            <PressableScale
              key={option.key}
              style={[styles.segment, selected && !inner && styles.segmentSelected]}
              onPress={() => onChange(option.key)}
              onLayout={(event: LayoutChangeEvent) => {
                const { x, width } = event.nativeEvent.layout;
                setBoxes((prev) => (prev[i]?.x === x && prev[i]?.width === width ? prev : Object.assign([], prev, { [i]: { x, width } })));
              }}
              hitSlop={{ top: 2, bottom: 2 }}
              accessibilityRole={radio ? 'radio' : 'tab'}
              accessibilityState={radio ? { checked: selected } : { selected }}
              accessibilityLabel={option.label}
            >
              <AppText style={[styles.label, selected && styles.labelSelected]}>{option.label}</AppText>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    track: { padding: 2, borderRadius: radii.segment, backgroundColor: colors.glass, borderWidth: StyleSheet.hairlineWidth * 1.5, borderColor: colors.glassBorder },
    inner: { flexDirection: 'row' },
    pill: { position: 'absolute', top: 0, bottom: 0, left: 0, borderRadius: radii.segmentInner, backgroundColor: colors.segmentSelected, borderWidth: 1, borderColor: colors.accent },
    segment: { flexGrow: 1, flexShrink: 0, flexBasis: 'auto', minHeight: layout.touchMin, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm, borderRadius: radii.segmentInner },
    segmentSelected: { backgroundColor: colors.segmentSelected, borderWidth: 1, borderColor: colors.accent },
    label: { fontSize: FS.body, fontWeight: '600', color: colors.textSecondary },
    labelSelected: { color: colors.accent, fontWeight: '700' },
  });
}
