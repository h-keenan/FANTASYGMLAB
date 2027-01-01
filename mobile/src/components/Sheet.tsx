import React, { useCallback, useContext, useEffect, useId, useMemo, useReducer, useRef, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from './AppText';
import GlassEdges from './GlassEdges';
import FrostedBackdrop from './FrostedBackdrop';
import KeyboardAvoid from './KeyboardAvoid';
import PopupBackdrop from './PopupBackdrop';
import { SheetModal, SheetScrollView, SwipeDismissCard, useIsNestedSheet } from './SwipeDismissSheet';
import { SheetClosingContext } from './HoldWhileClosing';
import { useThemeMode } from '../context/ThemeModeContext';
import { BACKDROP_FADE_MS, MOTION_MS, REDUCED_FADE_MS } from '../lib/motion';
import { DISMISS_FALLBACK_MS, DISMISS_MAX_MS, nativeDismissals } from '../lib/nativeDismissals';
import { sheetPresenceInitial, sheetPresenceReduce, sheetPresented, sheetRenders } from '../lib/sheetPresence';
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
  /**
   * The body scrolls itself (a virtualized list): the sheet is a fixed 88% tall, the body fills the space between the header and
   * the footer, and only the grab bar drags. Never nest a FlatList in the default scroll body.
   */
  fill?: boolean;
  /**
   * Android Back while a step is open INSIDE the sheet (a Filters panel): it goes back one step instead of closing. Only Back may do
   * this. The X, a swipe and a tap outside always close: a swipe has already slid the card off screen, so an `onClose` that keeps the
   * sheet open would leave an empty dimmed page.
   */
  onBack?: () => void;
  /** Before the title (a side's colour dot). */
  leading?: ReactNode;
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
export function Sheet({ open: openProp, onClose, title, description, children, footer, hideTitle = false, scrollToY = null, fill = false, onBack, leading, testID }: SheetProps) {
  const scrollRef = useRef<ScrollView>(null);
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();

  // An owner that simply stops rendering this sheet holds it with HoldWhileClosing (components/HoldWhileClosing.tsx): the held element
  // is unchanged, so the closing signal comes from that context and the sheet slides out like any other close.
  const hold = useContext(SheetClosingContext);
  const open = openProp && hold?.closing !== true;

  // Inside another pop-up's Modal it is a layer of that Modal and hides nothing (lib/nestedLayers.ts).
  const nested = useIsNestedSheet();
  const overlay = useOverlay({ title, onClose, kind: nested ? 'dialog' : 'sheet', enabled: open });
  const hidden = overlay.hidden;
  const backTitle = overlay.backTitle;

  // Motion: the Modal itself does not animate (animationType "none"). The card springs up from the bottom (gentle), the scrim fades
  // 180ms, and on close the card slides back down while the sheet stays mounted with the last content it showed.
  // A swipe-dismiss already slid the card off screen, so it skips the exit. After the slide the Modal is hidden but stays mounted
  // until it reports the native dismissal (lib/sheetPresence.ts), so whatever waits on this pop-up waits on the real signal.
  const [presence, dispatch] = useReducer(sheetPresenceReduce, open, sheetPresenceInitial);
  const { mounted, leaving, retained } = presence;
  const swiped = useRef(false);
  // Pending from the moment it starts closing (not only once its Modal hides), so anything waiting on the pop-ups to be gone also
  // waits out the slide-out; ended by the Modal's real onDismiss.
  const dismissId = useId();
  const kept = useRef({ title, description, children, footer, hideTitle, backTitle, leading });
  if (open) kept.current = { title, description, children, footer, hideTitle, backTitle, leading };
  const scrimOpacity = useSharedValue(open ? 0 : 1);
  useEffect(() => {
    if (open) {
      swiped.current = false;
      nativeDismissals.done(dismissId);
      dispatch({ type: 'open' });
      scrimOpacity.value = withTiming(1, { duration: reduced ? REDUCED_FADE_MS : BACKDROP_FADE_MS });
      return;
    }
    if (!mounted) return;
    if (!nested) nativeDismissals.begin(dismissId, true);
    // A nested sheet is a layer of its host's Modal: there is no Modal of its own to wait for.
    if (swiped.current || reduced) {
      dispatch({ type: 'hide', signal: !nested });
      return;
    }
    dispatch({ type: 'leave' });
    scrimOpacity.value = withTiming(0, { duration: BACKDROP_FADE_MS });
    const timer = setTimeout(() => dispatch({ type: 'hide', signal: !nested }), MOTION_MS.fast);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, reduced]);
  const finished = useCallback(() => {
    nativeDismissals.done(dismissId);
    dispatch({ type: 'dismissed' });
    hold?.dismissed();
  }, [hold, dismissId]);
  useEffect(() => () => nativeDismissals.done(dismissId), [dismissId]);
  // The guard: a Modal that never presented (or whose dismissal never reports, Android has no onDismiss) must not keep this mounted.
  useEffect(() => {
    if (open || mounted) return;
    // A nested sheet has no Modal of its own: nothing will report, it is already gone.
    if (nested) {
      if (hold?.closing) hold.dismissed();
      return;
    }
    if (!retained) return;
    const guard = setTimeout(finished, Platform.OS === 'ios' ? DISMISS_MAX_MS : DISMISS_FALLBACK_MS);
    return () => clearTimeout(guard);
  }, [open, mounted, retained, nested, hold, finished]);
  useEffect(() => {
    if (open && scrollToY != null) scrollRef.current?.scrollTo({ y: scrollToY, animated: false });
  }, [open, scrollToY]);
  const scrimStyle = useAnimatedStyle(() => ({ opacity: scrimOpacity.value }));
  if (!sheetRenders(open, presence)) return null;
  const shown = open ? { title, description, children, footer, hideTitle, backTitle, leading } : kept.current;
  const presented = sheetPresented(open, presence);

  return (
    <SheetClosingContext.Provider value={null}>
    <SheetModal unmanaged visible={presented && !hidden} transparent animationType="none" onRequestClose={onBack ?? onClose} onDismiss={finished} statusBarTranslucent>
      <View style={styles.backdrop}>
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.scrim, scrimStyle]} />
        <PopupBackdrop onPress={onClose} label={`Close ${shown.title}`} />
        {/* Lift the card above the keyboard (a sheet with a search field used to be covered by it), same on both platforms. */}
        <KeyboardAvoid style={styles.avoid} pointerEvents="box-none">
        <SwipeDismissCard
          style={[styles.sheet, fill && styles.sheetFill]}
          handleOnly={fill}
          onDismiss={() => {
            swiped.current = true;
            onClose();
          }}
          testID={testID}
          enterFromBottom
          exiting={leaving}
          onEscape={onBack ?? onClose}
        >
          <FrostedBackdrop topRadius={radii.sheet} />
          <GlassEdges radius={radii.sheet} />
          {shown.backTitle ? (
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={`Back to ${shown.backTitle}`} style={styles.back} hitSlop={8} testID="overlay-back">
              <AppText style={styles.backText}><Icon name="chevron-left" size="sm" color={colors.accent} /> Back to {shown.backTitle}</AppText>
            </Pressable>
          ) : null}
          {/* No accessibilityViewIsModal here: on iOS it hides the SIBLINGS of the view it sits on, which left only the title and X
              reachable. The native Modal already isolates this pop-up from the page behind it. */}
          <View style={styles.header}>
            <SheetHeader title={shown.title} subtitle={shown.description} hideTitle={shown.hideTitle} leading={shown.leading} onClose={overlay.closeAll} />
          </View>
          {fill ? (
            <View style={styles.body}>{shown.children}</View>
          ) : (
            <SheetScrollView
              innerRef={scrollRef}
              contentContainerStyle={[styles.content, !shown.footer && { paddingBottom: spacing.xl + insets.bottom }]}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
            >
              {shown.children}
            </SheetScrollView>
          )}
          {shown.footer ? <View style={[styles.footer, { paddingBottom: spacing.md + insets.bottom }]}>{shown.footer}</View> : null}
        </SwipeDismissCard>
        </KeyboardAvoid>
      </View>
    </SheetModal>
    </SheetClosingContext.Provider>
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
    sheetFill: { height: '88%' },
    body: { flex: 1, minHeight: 0 },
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
