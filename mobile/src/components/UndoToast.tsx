import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from './AppText';
import FrostedBackdrop from './FrostedBackdrop';
import { Icon } from './Icon';
import { Presence } from './Presence';
import { useThemeMode } from '../context/ThemeModeContext';
import { UNDO_TOAST_MS } from '../lib/confirmInPlace';
import { bannerHosts } from '../lib/simBannerHost';
import { toastDrawnInPlace, toastPortal } from '../lib/toastPortal';
import { radii, shadows, spacing, type ThemeColors, FS } from '../theme';

/**
 * Twin of web-next's components/ui/UndoToast.tsx. The low-stakes alternative
 * to ConfirmInPlace: do the removal in the UI at once, show "Removed X. Undo"
 * for a few seconds, and only then commit it.
 */
export function UndoToast({ message, onUndo, onDone, durationMs = UNDO_TOAST_MS }: { message: string; onUndo: () => void; onDone: () => void; durationMs?: number }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const doneRef = useRef(onDone);
  useEffect(() => {
    doneRef.current = onDone;
  }, [onDone]);
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(`${message} Undo available.`);
    const timer = setTimeout(() => doneRef.current(), durationMs);
    return () => clearTimeout(timer);
  }, [durationMs, message]);
  // A pill (fully round ends) for one line; a wrapped message takes the 20px card radius instead of a bulging capsule.
  const [wrapped, setWrapped] = useState(false);
  const radius = wrapped ? radii.lg : radii.pill;
  return (
    <View style={[styles.toast, { borderRadius: radius }]} accessibilityLiveRegion="polite">
      <FrostedBackdrop radius={radius} />
      <View style={styles.check} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden testID="toast-icon">
        <Icon name="check" size="md" color={colors.success} />
      </View>
      <AppText style={styles.text} numberOfLines={2} onTextLayout={(event) => setWrapped(event.nativeEvent.lines.length > 1)}>
        {message}
      </AppText>
      <Pressable accessibilityRole="button" accessibilityLabel="Undo" onPress={onUndo} style={styles.undo} hitSlop={8}>
        <AppText style={styles.undoText}>Undo</AppText>
      </Pressable>
    </View>
  );
}

/**
 * Where a toast lives (twin of web's ToastSlot): an absolute, centred slot above the bottom chrome that every toast rises
 * into and fades out of (components/Presence.tsx), so a toast never pops in or vanishes between frames. Children are kept
 * on screen during the exit, so pass the toast while it is showing and nothing after.
 */
export function ToastSlot({ show, children }: { show: boolean; children?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const id = useId();
  // While a pop-up is shown its Modal covers this slot: the topmost pop-up draws the toast instead (lib/toastPortal.ts, components/ToastOutlet.tsx).
  const topPopup = useSyncExternalStore(bannerHosts.subscribe, bannerHosts.top, () => null);
  const inPlace = toastDrawnInPlace(topPopup);
  const slot = (
    <Presence show={show} variant="rise" appear style={[slotStyle, { bottom: spacing.lg + insets.bottom + 56 }]} testID="toast-slot">
      {children}
    </Presence>
  );
  useLayoutEffect(() => {
    if (inPlace) toastPortal.remove(id);
    else toastPortal.set({ id, node: slot });
  });
  useLayoutEffect(() => () => toastPortal.remove(id), [id]);
  return inPlace ? slot : null;
}

const slotStyle = { position: 'absolute', left: spacing.lg, right: spacing.lg, alignItems: 'center' } as const;

/**
 * Deferred-commit removal (same contract as web). `schedule(item)` shows the
 * toast (call your own optimistic state update first) and, when it expires,
 * runs `commit(item)`. Undo calls `restore(item)` instead. A newer removal
 * commits the previous one right away; leaving the screen flushes it.
 */
export function useUndoableRemoval<T>({
  message,
  commit,
  restore,
  durationMs = UNDO_TOAST_MS,
}: {
  message: (item: T) => string;
  commit: (item: T) => void | Promise<void>;
  restore: (item: T) => void;
  durationMs?: number;
}): { schedule: (item: T) => void; toast: ReactNode } {
  const [pending, setPending] = useState<{ item: T; seq: number } | null>(null);
  const seqRef = useRef(0);
  const pendingRef = useRef<T | null>(null);
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  }, [commit]);

  const flush = useCallback(() => {
    const item = pendingRef.current;
    pendingRef.current = null;
    if (item !== null) void commitRef.current(item);
  }, []);
  useEffect(() => flush, [flush]);

  const schedule = useCallback(
    (item: T) => {
      flush();
      pendingRef.current = item;
      seqRef.current += 1;
      setPending({ item, seq: seqRef.current });
    },
    [flush],
  );

  const toast = (
    <ToastSlot show={pending !== null}>
      {pending !== null ? (
      <UndoToast
        key={pending.seq}
        message={message(pending.item)}
        durationMs={durationMs}
        onUndo={() => {
          const item = pendingRef.current;
          pendingRef.current = null;
          setPending(null);
          if (item !== null) restore(item);
        }}
        onDone={() => {
          flush();
          setPending(null);
        }}
      />
      ) : null}
    </ToastSlot>
  );

  return { schedule, toast };
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    toast: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      maxWidth: 420,
      paddingLeft: spacing.lg,
      paddingRight: spacing.sm,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.glassBorder,
      backgroundColor: 'transparent', // FrostedBackdrop paints the fill
      overflow: 'hidden',
      ...shadows.resting,
    },
    check: { justifyContent: 'center' },
    text: { flexShrink: 1, fontSize: FS.bodySm, fontWeight: '600', color: colors.textPrimary, paddingVertical: spacing.sm },
    undo: { minHeight: 44, paddingHorizontal: spacing.md, alignItems: 'center', justifyContent: 'center' },
    undoText: { fontSize: FS.bodySm, fontWeight: '800', color: colors.accent },
  });
}
