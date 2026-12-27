import React, { useMemo, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import AppText from '../components/AppText';
import Button from '../components/Button';
import DeskHeader from '../components/desk/DeskHeader';
import DeskScaffold from '../components/desk/DeskScaffold';
import { DeskSkeleton } from '../components/desk/DeskParts';
import GlassCard from '../components/GlassCard';
import Toggle from '../components/Toggle';
import { useThemeMode } from '../context/ThemeModeContext';
import { dragDelta } from '../lib/deskEdit';
import { editableSections, moveActions, moveSection, toggleSection, type DeskLayout } from '../lib/deskSections';
import { MOTION_MS } from '../lib/motion';
import { useDesk } from '../lib/useDesk';
import { fontWeights, spacing, type ThemeColors, FS } from '../theme';

const ROW_HEIGHT = 56;

type EditableRow = ReturnType<typeof editableSections>[number];

function EditRow({
  section,
  index,
  count,
  layout,
  last,
  onToggle,
  onMove,
}: {
  section: EditableRow;
  index: number;
  count: number;
  layout: DeskLayout;
  last: boolean;
  onToggle: (on: boolean) => void;
  onMove: (delta: number) => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const lift = useSharedValue(0);
  const dragging = useSharedValue(0);
  const actions = moveActions(layout, section.id);
  const finish = (translationY: number) => {
    const delta = dragDelta(translationY, ROW_HEIGHT, index, count);
    if (delta !== 0) onMove(delta);
  };
  const pan = Gesture.Pan()
    .activateAfterLongPress(150)
    .onStart(() => {
      dragging.value = 1;
    })
    .onUpdate((e) => {
      lift.value = e.translationY;
    })
    .onEnd((e) => {
      runOnJS(finish)(e.translationY);
    })
    .onFinalize(() => {
      lift.value = withTiming(0, { duration: MOTION_MS.fast });
      dragging.value = 0;
    });
  const rowStyle = useAnimatedStyle(() => ({ transform: [{ translateY: lift.value }], zIndex: dragging.value ? 2 : 0, opacity: dragging.value ? 0.92 : 1 }));
  return (
    <Animated.View
      style={[styles.row, !last && styles.divider, rowStyle]}
      testID={`desk-edit-row-${section.id}`}
      accessible
      accessibilityLabel={`${section.title}, ${section.on ? 'on' : 'off'}`}
      accessibilityActions={[{ name: 'activate', label: section.on ? `Turn ${section.title} off` : `Turn ${section.title} on` }, ...actions.map((a) => ({ name: a.key === 'up' ? 'increment' : 'decrement', label: a.label }))]}
      onAccessibilityAction={(e) => {
        const name = e.nativeEvent.actionName;
        if (name === 'activate') onToggle(!section.on);
        const picked = actions.find((a) => (a.key === 'up' ? 'increment' : 'decrement') === name);
        if (picked) {
          onMove(picked.delta);
          AccessibilityInfo.announceForAccessibility(`${section.title} moved ${picked.key}`);
        }
      }}
    >
      <AppText style={styles.title}>{section.title}</AppText>
      <Toggle value={section.on} onValueChange={onToggle} label={section.title} />
      <GestureDetector gesture={pan}>
        <View style={styles.handle} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID={`desk-edit-handle-${section.id}`}>
          {[0, 1, 2].map((i) => (
            <View key={i} style={styles.bar} />
          ))}
        </View>
      </GestureDetector>
    </Animated.View>
  );
}

/**
 * Edit your Desk (twin of web's DeskEditPage): switches and order on one screen. Drag a row by its handle, or use the Move up and
 * Move down actions (VoiceOver and TalkBack actions menu), so a drag is never the only way. Every change is kept on the device at
 * once (works offline, and with a server that ignores the layout) and saved to the account. "Reset to default" puts it all back.
 * Sections with no real source are not listed.
 */
export default function DeskEditScreen() {
  const navigation = useNavigation<any>();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const desk = useDesk();
  const [, setStatus] = useState('');
  const sections = editableSections(desk.layout);
  return (
    <DeskScaffold testID="desk-edit">
      <View>
        <DeskHeader title="Edit your Desk" summary="Turn things on or off, and move them into order." onEdit={() => navigation.goBack()} editLabel="Done" />
      </View>
      {desk.state === 'loading' && sections.length === 0 ? <DeskSkeleton /> : null}
      <GlassCard padding="none">
        {sections.map((s, i) => (
          <EditRow
            key={s.id}
            section={s}
            index={i}
            count={sections.length}
            layout={desk.layout}
            last={i === sections.length - 1}
            onToggle={(on) => {
              desk.saveLayout(toggleSection(desk.layout, s.id, on, Date.now()));
              setStatus(`${s.title} ${on ? 'on' : 'off'}`);
            }}
            onMove={(delta) => desk.saveLayout(moveSection(desk.layout, s.id, delta, Date.now()))}
          />
        ))}
      </GlassCard>
      <View style={styles.reset}>
        <Button
          label="Reset to default"
          variant="secondary"
          onPress={() => {
            desk.saveLayout('reset');
            AccessibilityInfo.announceForAccessibility('Desk reset to default');
          }}
        />
      </View>
    </DeskScaffold>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { minHeight: ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingLeft: spacing.lg, backgroundColor: colors.surface },
    divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    title: { flex: 1, minWidth: 0, fontSize: FS.bodyLg, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    handle: { width: 48, alignSelf: 'stretch', minHeight: ROW_HEIGHT, alignItems: 'center', justifyContent: 'center', gap: 4 },
    bar: { width: 18, height: 2, borderRadius: 1, backgroundColor: colors.textTertiary },
    reset: { alignItems: 'stretch' },
  });
}
