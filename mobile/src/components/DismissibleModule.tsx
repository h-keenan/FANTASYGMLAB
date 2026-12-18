import React, { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';

import { useThemeMode } from '../context/ThemeModeContext';
import { MOTION_MS, SPRING } from '../lib/motion';
import { SWIPE_LOCK_SLOP } from '../lib/swipeTabs';
import { TODAY_DISMISS_COPY, decideDismiss, dismissModule, dismissedIds, restoreDismissed, restoreLabel, subscribeDismissed } from '../lib/todayDismiss';
import { FS, radii, spacing } from '../theme';
import AppText from './AppText';
import { Presence } from './Presence';

/** The dismissed module ids for a league (in-memory per session, lib/todayDismiss.ts; an app relaunch brings everything back). */
function useDismissed(leagueId: string): readonly string[] {
  return useSyncExternalStore(subscribeDismissed, () => dismissedIds(leagueId), () => dismissedIds(leagueId));
}

/**
 * A Today module the person can swipe left to dismiss, for this session only (nothing is stored). The pan only activates on
 * a leftward move and fails on vertical movement, so scrolling and taps inside the card are untouched. Leaving plays the
 * shared Presence collapse after a short slide off the left edge (no slide under Reduce Motion). With a screen reader on, a
 * real "Dismiss" button appears above the card, so a swipe is never the only way. Twin of web-next's DismissibleModule.
 */
export function DismissibleModule({ leagueId, id, label, children }: { leagueId: string; id: string; label: string; children: ReactNode }) {
  const { colors } = useThemeMode();
  const dismissed = useDismissed(leagueId).includes(id);
  const reduceMotion = useReducedMotion();
  const x = useSharedValue(0);
  const [width, setWidth] = useState(0);
  const [screenReader, setScreenReader] = useState(false);

  useEffect(() => {
    let live = true;
    AccessibilityInfo.isScreenReaderEnabled?.()
      .then((v) => live && setScreenReader(Boolean(v)))
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener?.('screenReaderChanged', setScreenReader);
    return () => {
      live = false;
      sub?.remove?.();
    };
  }, []);

  // Restoring brings the card back at rest, not off the left edge.
  useEffect(() => {
    if (!dismissed) x.value = 0;
  }, [dismissed, x]);

  const commit = (dx: number, dy: number, vx: number) => {
    if (!decideDismiss(dx, dy, vx)) {
      x.value = reduceMotion ? 0 : withSpring(0, SPRING.gentle);
      return;
    }
    if (reduceMotion) {
      dismissModule(leagueId, id);
      return;
    }
    x.value = withTiming(-Math.max(width, 1), { duration: MOTION_MS.fast });
    setTimeout(() => dismissModule(leagueId, id), MOTION_MS.fast);
  };

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX(-SWIPE_LOCK_SLOP)
        .failOffsetY([-SWIPE_LOCK_SLOP, SWIPE_LOCK_SLOP])
        .onUpdate((e) => {
          x.value = Math.min(0, e.translationX);
        })
        .onEnd((e) => {
          runOnJS(commit)(e.translationX, e.translationY, e.velocityX / 1000);
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [width, reduceMotion, leagueId, id],
  );
  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  return (
    <Presence show={!dismissed} variant="collapse" testID={`today-module-${id}`}>
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {screenReader ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${TODAY_DISMISS_COPY.action} ${label}`}
            onPress={() => dismissModule(leagueId, id)}
            hitSlop={8}
            style={[styles.srButton, { backgroundColor: colors.backgroundElevated, borderColor: colors.border }]}
          >
            <AppText style={{ color: colors.textPrimary, fontSize: FS.label, fontWeight: '700' }}>{TODAY_DISMISS_COPY.action}</AppText>
          </Pressable>
        ) : null}
        <GestureDetector gesture={pan}>
          <Animated.View
            style={slide}
            accessibilityActions={[{ name: 'dismiss', label: `${TODAY_DISMISS_COPY.action} ${label}` }]}
            onAccessibilityAction={(e) => {
              if (e.nativeEvent.actionName === 'dismiss') dismissModule(leagueId, id);
            }}
          >
            {children}
          </Animated.View>
        </GestureDetector>
      </View>
    </Presence>
  );
}

/** The quiet line at the bottom of Today: "Show N dismissed". Renders nothing while everything is showing. */
export function TodayRestoreLine({ leagueId }: { leagueId: string }) {
  const { colors } = useThemeMode();
  const label = restoreLabel(useDismissed(leagueId).length);
  if (!label) return null;
  return (
    <Pressable accessibilityRole="button" onPress={() => restoreDismissed(leagueId)} hitSlop={8} style={styles.restore} testID="today-restore-dismissed">
      <AppText style={{ color: colors.textTertiary, fontSize: FS.label, textDecorationLine: 'underline' }}>{label}</AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  srButton: { alignSelf: 'flex-end', borderWidth: StyleSheet.hairlineWidth, borderRadius: radii.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, marginBottom: spacing.xs },
  restore: { alignSelf: 'center', paddingVertical: spacing.sm },
});
