import React, { useMemo, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import AppText from '../components/AppText';
import Button from '../components/Button';
import DeskWindow from '../components/desk/DeskWindow';
import PressableScale from '../components/PressableScale';
import SegmentedControl from '../components/SegmentedControl';
import { LargeTitle, SectionTitle } from '../components/TitleKit';
import { useExperienceLevel } from '../context/ExperienceLevelContext';
import { isBeginnerMode } from '../lib/desk';
import DeskScaffold from '../components/desk/DeskScaffold';
import { DeskSkeleton } from '../components/desk/DeskParts';
import Toggle from '../components/Toggle';
import { useThemeMode } from '../context/ThemeModeContext';
import { dragDelta } from '../lib/deskEdit';
import { deskSectionTitle, editableSections, moveActions, moveSection, toggleSection, type DeskLayout, type DeskMode } from '../lib/deskSections';
import { MOTION_MS } from '../lib/motion';
import { useDesk } from '../lib/useDeskData';
import { fontWeights, spacing, type ThemeColors, FS } from '../theme';

const ROW_HEIGHT = 56;

type EditableRow = ReturnType<typeof editableSections>[number];

function EditRow({
  section,
  index,
  count,
  layout,
  mode,
  last,
  onToggle,
  onMove,
}: {
  section: EditableRow;
  index: number;
  count: number;
  layout: DeskLayout;
  mode: DeskMode;
  last: boolean;
  onToggle: (on: boolean) => void;
  onMove: (delta: number) => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const lift = useSharedValue(0);
  const dragging = useSharedValue(0);
  const actions = moveActions(layout, section.id);
  const name = deskSectionTitle(section, mode);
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
      accessibilityLabel={`${name}, ${section.on ? 'on' : 'off'}`}
      accessibilityActions={[{ name: 'activate', label: section.on ? `Turn ${name} off` : `Turn ${name} on` }, ...actions.map((a) => ({ name: a.key === 'up' ? 'increment' : 'decrement', label: a.label }))]}
      onAccessibilityAction={(e) => {
        const name = e.nativeEvent.actionName;
        if (name === 'activate') onToggle(!section.on);
        const picked = actions.find((a) => (a.key === 'up' ? 'increment' : 'decrement') === name);
        if (picked) {
          onMove(picked.delta);
          AccessibilityInfo.announceForAccessibility(`${name} moved ${picked.key}`);
        }
      }}
    >
      <AppText style={styles.title}>{name}</AppText>
      <Toggle value={section.on} onValueChange={onToggle} label={name} />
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
 * Desk settings (twin of web's DeskSettingsPage): the one place for the Desk's own options. Mode, which panels show and their
 * order, and Reset to default. Order is set with the drag handle or the Move up and Move down actions (VoiceOver and TalkBack
 * actions menu), so a drag is never the only way; the home screen itself has nothing to drag. Every change is kept on the device
 * at once (works offline, and with a server that ignores the layout) and saved to the account. Only options that do something are
 * listed: background and motion options join this page when they exist.
 */
export default function DeskSettingsScreen() {
  const navigation = useNavigation<any>();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const desk = useDesk();
  const { level, setLevel: setExperienceLevel } = useExperienceLevel();
  const [, setStatus] = useState('');
  const beginner = isBeginnerMode(level);
  const mode: DeskMode = beginner ? 'beginner' : 'advanced';
  const sections = editableSections(desk.layout, mode);
  return (
    <DeskScaffold testID="desk-settings">
      <View style={styles.top}>
        <View style={styles.titleWrap}>
          <LargeTitle>Desk settings</LargeTitle>
        </View>
        <PressableScale onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Done" style={styles.done} testID="desk-settings-done" hitSlop={8}>
          <AppText style={styles.doneText}>Done</AppText>
        </PressableScale>
      </View>
      <View style={styles.group}>
        <SectionTitle>Mode</SectionTitle>
        <DeskWindow>
          <View style={styles.mode} testID="desk-mode-setting">
            <SegmentedControl
              options={[
                { key: 'beginner', label: 'Beginner' },
                { key: 'advanced', label: 'Advanced' },
              ]}
              active={beginner ? 'beginner' : 'advanced'}
              onChange={(next) => {
                if ((next === 'beginner') === beginner) return;
                setExperienceLevel(next).catch(() => {});
              }}
            />
            <AppText style={styles.hint}>Beginner is simpler words and fewer things. Advanced shows every league and lets you choose what shows on your Desk.</AppText>
          </View>
        </DeskWindow>
      </View>
      <View style={styles.group}>
        <SectionTitle>What shows on your Desk</SectionTitle>
        {desk.state === 'loading' && sections.length === 0 ? <DeskSkeleton /> : null}
        <DeskWindow>
          {sections.map((s, i) => (
            <EditRow
              key={s.id}
              section={s}
              index={i}
              count={sections.length}
              layout={desk.layout}
              mode={mode}
              last={i === sections.length - 1}
              onToggle={(on) => {
                desk.saveLayout(toggleSection(desk.layout, s.id, on, Date.now()));
                setStatus(`${deskSectionTitle(s, mode)} ${on ? 'on' : 'off'}`);
              }}
              onMove={(delta) => desk.saveLayout(moveSection(desk.layout, s.id, delta, Date.now(), mode))}
            />
          ))}
        </DeskWindow>
      </View>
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
    top: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
    titleWrap: { flex: 1, minWidth: 0 },
    done: { minHeight: 44, justifyContent: 'center' },
    doneText: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold, color: colors.accent },
    group: { gap: spacing.md },
    mode: { padding: spacing.lg, gap: spacing.md },
    hint: { fontSize: FS.body, color: colors.textSecondary },
  });
}
