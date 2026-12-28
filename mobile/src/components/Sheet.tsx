import React, { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from './AppText';
import GlassEdges from './GlassEdges';
import FrostedBackdrop from './FrostedBackdrop';
import { SheetModal, SheetScrollView, SwipeDismissCard, useIsNestedSheet } from './SwipeDismissSheet';
import { useThemeMode } from '../context/ThemeModeContext';
import { BACKDROP_FADE_MS, MOTION_MS, REDUCED_FADE_MS } from '../lib/motion';
import { useOverlay } from '../lib/useOverlay';
import { useReducedMotion } from '../lib/useMotion';
import { radii, scrim, spacing, tracking, type ThemeColors, FS } from '../theme';
import { SheetHeader } from './SheetChrome';
import Icon from './Icon';

export type SheetProps = {
  open: boolean;
  onClose: () => void;
  /** The sheet's accessible name and visible heading. */
  title: string;
  /** One line under the title. */
  description?: string;
  children: ReactNode;
  /** Sticky footer (an Apply bar, for example). Sits above the safe area. */
  footer?: ReactNode;
  /** Same prop as web; on phones every size is a full-width bottom sheet. */
  size?: 'sm' | 'md' | 'lg';
  /** Hide the visible heading (the title still names the sheet). */
  hideTitle?: boolean;
  /** Scroll the content to this offset when the sheet is open (the symbol key jumps to the tapped symbol). */
  scrollToY?: number | null;
  testID?: string;
};

/**
 * The one sheet (twin of web-next's components/ui/Sheet.tsx, same props). A
 * bottom sheet with a grab bar, swipe-down to dismiss, a scrim you can tap,
 * Android back to close, safe-area aware. It composes SheetModal /
 * SwipeDismissCard / SheetScrollView, which already own the gesture.
 *
 * Overlay rule (lib/overlayStack.ts, same as web): one pop-up at a time. Opening a
 * second sheet REPLACES the first on screen (React Native cannot present two Modals
 * reliably), the newer one shows "‹ Back to <first>", Android back returns to the
 * first, and the X closes everything. A hidden sheet's children are unmounted by
 * the Modal, so keep anything that must survive in the CALLER's state, not inside
 * the sheet.
 */
export function Sheet({ open, onClose, title, description, children, footer, hideTitle = false, scrollToY = null, testID }: SheetProps) {
  const scrollRef = useRef<ScrollView>(null);
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();

  // Inside another pop-up's Modal it is a layer of that Modal and hides nothing (lib/nestedLayers.ts).
  const nested = useIsNestedSheet();
  const overlay = useOverlay({ title, onClose, kind: nested ? 'dialog' : 'sheet', enabled: open });
  const hidden = overlay.hidden;
  const backTitle = overlay.backTitle;

  // Motion: the Modal itself does not animate (animationType "none"). The card springs up from the bottom (gentle), the scrim fades
  // 180ms, and on close the card slides back down while the sheet stays mounted with the last content it showed.
  // A swipe-dismiss already slid the card off screen, so it skips the exit.
  const [mounted, setMounted] = useState(open);
  const [leaving, setLeaving] = useState(false);
  const swiped = useRef(false);
  const kept = useRef({ title, description, children, footer, hideTitle, backTitle });
  if (open) kept.current = { title, description, children, footer, hideTitle, backTitle };
  const scrimOpacity = useSharedValue(open ? 0 : 1);
  useEffect(() => {
    if (open) {
      swiped.current = false;
      setMounted(true);
      setLeaving(false);
      scrimOpacity.value = withTiming(1, { duration: reduced ? REDUCED_FADE_MS : BACKDROP_FADE_MS });
      return;
    }
    if (!mounted) return;
    if (swiped.current || reduced) {
      setMounted(false);
      return;
    }
    setLeaving(true);
    scrimOpacity.value = withTiming(0, { duration: BACKDROP_FADE_MS });
    const timer = setTimeout(() => {
      setMounted(false);
      setLeaving(false);
    }, MOTION_MS.fast);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, reduced]);
  useEffect(() => {
    if (open && scrollToY != null) scrollRef.current?.scrollTo({ y: scrollToY, animated: false });
  }, [open, scrollToY]);
  const scrimStyle = useAnimatedStyle(() => ({ opacity: scrimOpacity.value }));
  if (!open && !mounted) return null;
  const shown = open ? { title, description, children, footer, hideTitle, backTitle } : kept.current;

  return (
    <SheetModal unmanaged visible={!hidden} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.backdrop}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.scrim, scrimStyle]} />
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={`Close ${shown.title}`} accessibilityRole="button" />
        {/* iOS: lift the card above the keyboard (a sheet with a search field used to be covered by it); Android's window resizes itself. */}
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.avoid} pointerEvents="box-none">
        <SwipeDismissCard
          style={styles.sheet}
          onDismiss={() => {
            swiped.current = true;
            onClose();
          }}
          testID={testID}
          enterFromBottom
          exiting={leaving}
        >
          <FrostedBackdrop topRadius={radii.sheet} />
          <GlassEdges radius={radii.sheet} />
          {shown.backTitle ? (
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={`Back to ${shown.backTitle}`} style={styles.back} hitSlop={8} testID="overlay-back">
              <AppText style={styles.backText}><Icon name="chevron-left" size="sm" color={colors.accent} /> Back to {shown.backTitle}</AppText>
            </Pressable>
          ) : null}
          <View style={styles.header} accessibilityViewIsModal>
            <SheetHeader title={shown.title} subtitle={shown.description} hideTitle={shown.hideTitle} onClose={overlay.closeAll} />
          </View>
          <SheetScrollView
            innerRef={scrollRef}
            contentContainerStyle={[styles.content, !shown.footer && { paddingBottom: spacing.xl + insets.bottom }]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {shown.children}
          </SheetScrollView>
          {shown.footer ? <View style={[styles.footer, { paddingBottom: spacing.md + insets.bottom }]}>{shown.footer}</View> : null}
        </SwipeDismissCard>
        </KeyboardAvoidingView>
      </View>
    </SheetModal>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    backdrop: { flex: 1, justifyContent: 'flex-end' },
    scrim: { backgroundColor: scrim },
    avoid: { flex: 1, justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: 'transparent', // the FrostedBackdrop paints the fill
      borderTopLeftRadius: radii.sheet,
      borderTopRightRadius: radii.sheet,
      borderWidth: 1,
      borderBottomWidth: 0,
      borderColor: colors.glassBorder,
      maxHeight: '88%',
    },
    header: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.xs },
    back: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xs, minHeight: 44, justifyContent: 'center' },
    backText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
    headerText: { flex: 1, minWidth: 0 },
    title: { fontSize: FS.title, fontWeight: '800', letterSpacing: tracking.tight, color: colors.textPrimary },
    description: { fontSize: FS.label, color: colors.textTertiary, marginTop: 2 },
    srOnly: { position: 'absolute', width: 1, height: 1, opacity: 0 },
    close: {
      width: 32,
      height: 32,
      borderRadius: radii.pill,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.glassBorder,
      backgroundColor: colors.glassInset,
    },
    content: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.md },
    footer: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
      backgroundColor: colors.surface,
    },
  });
}
