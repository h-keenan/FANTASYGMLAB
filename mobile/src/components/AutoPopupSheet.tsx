import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Icon from './Icon';
import PressableScale from './PressableScale';
import { SheetModal, SwipeDismissCard } from './SwipeDismissSheet';
import { useThemeMode } from '../context/ThemeModeContext';
import { autoPopupSlot, localDayKey, mayAutoOpen } from '../lib/autoPopup';
import { autoPopupDismissals, autoPopupLaunches, readHasConnectedLeague } from '../lib/autoPopupStore';
import { pushTapQueue } from '../lib/pushNotifications';
import { radii, scrim, spacing, typography, type ThemeColors } from '../theme';

/** How long the closing fade gets before the native Modal is taken out of the tree. */
const UNMOUNT_AFTER_MS = 400;

/**
 * THE hook for a pop-up that opens by itself (see lib/autoPopup.ts for the rules). `wants` is "this pop-up has
 * something to show right now"; the hook adds the connected-league, first-session, one-per-app-open and closed-today
 * rules. `open` drives <AutoPopupSheet visible>. `openNow` is the manual path (its own card): it ignores every rule.
 */
export function useAutoPopup(kind: string, wants: boolean): { open: boolean; close: () => void; openNow: () => void } {
  const [open, setOpen] = useState(false);
  const [facts, setFacts] = useState<{ hasLeague: boolean | null; launchCount: number | null; dismissedDay: string | null } | null>(null);
  const closedRef = useRef(false);
  const [, forceRender] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [launchCount, hasLeague, dismissedDay] = await Promise.all([
        autoPopupLaunches.bump(),
        readHasConnectedLeague(),
        autoPopupDismissals.get(kind),
      ]);
      if (!cancelled) setFacts({ hasLeague, launchCount, dismissedDay });
    })();
    return () => {
      cancelled = true;
    };
  }, [kind]);

  // A tapped push owns the screen: never cover (or race) the screen it routes to.
  useEffect(() => pushTapQueue.subscribe(() => forceRender((n) => n + 1)), []);
  // A day can roll over while backgrounded: look again on resume.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') forceRender((n) => n + 1);
    });
    return () => subscription.remove();
  }, []);

  const holding = pushTapQueue.isHoldingScreen();
  const dismissedDay = autoPopupDismissals.peek(kind) ?? facts?.dismissedDay ?? null;
  const allowed = facts !== null && mayAutoOpen({ ...facts, dismissedDay, today: localDayKey() });

  useEffect(() => {
    if (open || closedRef.current || !wants || !allowed || holding) return;
    if (autoPopupSlot.claim(kind)) setOpen(true);
  }, [open, wants, allowed, holding, kind]);

  return {
    open,
    close: () => {
      closedRef.current = true;
      setOpen(false);
      void autoPopupDismissals.set(kind, localDayKey());
    },
    openNow: () => {
      closedRef.current = false;
      setOpen(true);
    },
  };
}

/**
 * The one pop-up frame for everything that opens by itself: a backdrop that closes on tap, a 44pt X, swipe down, and a
 * visible "Not now". It keeps the native Modal mounted with visible=false for the closing fade before it unmounts it,
 * so iOS is never asked to drop a Modal that is still presented (what left the old games stuck on screen).
 */
export default function AutoPopupSheet({
  visible,
  onClose,
  kicker,
  title,
  testID,
  closeLabel,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  kicker?: string;
  title: string;
  testID: string;
  closeLabel: string;
  children: React.ReactNode;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [mounted, setMounted] = useState(visible);
  useEffect(() => {
    if (visible) {
      setMounted(true);
      return;
    }
    const timer = setTimeout(() => setMounted(false), UNMOUNT_AFTER_MS);
    return () => clearTimeout(timer);
  }, [visible]);
  if (!mounted && !visible) return null;

  return (
    <SheetModal visible={visible} transparent animationType="fade" onRequestClose={onClose} overlayTitle={title}>
      {/* Not an accessibility element: an accessible parent would swallow the X, "Not now" and the answers for VoiceOver. */}
      <Pressable style={styles.backdrop} onPress={onClose} accessible={false}>
        <SwipeDismissCard style={styles.sheet} onDismiss={onClose} testID={testID}>
          <View style={styles.headerRow}>
            <View style={styles.headerText}>
              {kicker ? <AppText style={styles.kicker}>{kicker}</AppText> : null}
              <AppText style={styles.title}>{title}</AppText>
            </View>
            <PressableScale onPress={onClose} accessibilityRole="button" accessibilityLabel={closeLabel} style={styles.closeButton} testID={`${testID}-close`}>
              <Icon name="close" size="md" color={colors.textSecondary} />
            </PressableScale>
          </View>
          {children}
          <PressableScale onPress={onClose} accessibilityRole="button" accessibilityLabel="Not now" style={styles.notNow} testID={`${testID}-not-now`}>
            <AppText style={styles.notNowText}>Not now</AppText>
          </PressableScale>
        </SwipeDismissCard>
      </Pressable>
    </SheetModal>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: scrim, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
    sheet: {
      backgroundColor: colors.sheetBacking,
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.glassBorder,
      padding: spacing.lg,
      width: '100%',
      maxWidth: 420,
      gap: spacing.md,
    },
    headerRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.sm },
    headerText: { flex: 1, gap: 2 },
    kicker: { ...typography.kicker, color: colors.accent },
    title: { ...typography.heading, color: colors.textPrimary },
    // A real 44pt target, pulled into the card's corner so it does not add height.
    closeButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginTop: -spacing.sm, marginRight: -spacing.sm },
    notNow: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    notNowText: { ...typography.body, fontWeight: '600', color: colors.textSecondary },
  });
}
