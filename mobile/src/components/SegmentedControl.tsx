import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import AppText from './AppText';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { SPRING } from '../lib/motion';
import { PRIMITIVE_TEST_IDS, segmentedPill } from '../lib/uiPrimitives';
import { radii, spacing, type ThemeColors, FS } from '../theme';

export interface SegmentedControlOption<T extends string> {
  key: T;
  label: string;
}

/**
 * Equal-width segmented control (each label stays on one line; it shrinks a little before it would ever wrap) with a sliding neutral fill (Apple segmented control) (batch-1 primitive; twin of web-next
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
  const [inner, setInner] = useState(0);
  const slide = useRef(new Animated.Value(0)).current;
  const placed = useRef(false);
  const found = options.findIndex((option) => option.key === active);
  const index = Math.max(0, found);
  const pill = segmentedPill(options.length, index);
  const pillWidth = (inner * pill.widthPct) / 100;
  const target = (inner * pill.offsetPct) / 100;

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
      <View style={styles.inner} onLayout={(event: LayoutChangeEvent) => setInner(event.nativeEvent.layout.width)}>
        {inner && found >= 0 ? <Animated.View pointerEvents="none" style={[styles.pill, { width: pillWidth, transform: [{ translateX: slide }] }]} /> : null}
        {options.map((option) => {
          const selected = option.key === active;
          return (
            <PressableScale
              key={option.key}
              style={[styles.segment, selected && !inner && styles.segmentSelected]}
              onPress={() => onChange(option.key)}
              hitSlop={{ top: 2, bottom: 2 }}
              accessibilityRole={radio ? 'radio' : 'tab'}
              accessibilityState={radio ? { checked: selected } : { selected }}
              accessibilityLabel={option.label}
            >
              <AppText numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={[styles.label, selected && styles.labelSelected]}>{option.label}</AppText>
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
    segment: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm, borderRadius: radii.segmentInner },
    segmentSelected: { backgroundColor: colors.segmentSelected, borderWidth: 1, borderColor: colors.accent },
    label: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary },
    labelSelected: { color: colors.accent, fontWeight: '700' },
  });
}
