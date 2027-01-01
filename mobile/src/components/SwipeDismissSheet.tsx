import { ModalSafeArea } from './ModalSafeArea';
import React, { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { Dimensions, Modal, Platform, ScrollView, StyleSheet, View, type ModalProps, type ScrollViewProps, type StyleProp, type ViewStyle } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView, type NativeGesture } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useReducedMotion,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { useThemeMode } from '../context/ThemeModeContext';
import { BACKDROP_FADE_MS, MOTION_MS, REDUCED_FADE_MS, SPRING } from '../lib/motion';
import { createNestedLayerHost, type NestedLayerHost } from '../lib/nestedLayers';
import { useOverlay } from '../lib/useOverlay';
import { bannerHosts } from '../lib/simBannerHost';
import { popupHosts } from '../lib/popupHosts';
import { BannerSlotContext } from './bannerSlot';
import ToastOutlet from './ToastOutlet';
import { DISMISS_FALLBACK_MS, nativeDismissals } from '../lib/nativeDismissals';
import { SheetClosingContext } from './HoldWhileClosing';
import { SHEET_PROFILE, SHEET_SCROLL_TOP_TOLERANCE_PX, classifySheetGesture, resolveSheetRelease, sheetDragPosition, type SheetGestureProfile } from '../lib/sheetGesture';
import { radii, spacing } from '../theme';

/**
 * Swipe-down-to-dismiss for every mobile pop-up (owner, 2026-10-21: "I
 * would still like a gesture to swipe down out of the PQV, or any other
 * pop-up windows"). One gesture, built on the react-native-gesture-handler
 * and Reanimated the app already ships; the thresholds live in
 * lib/sheetGesture.ts (the shared gesture state machine, twin of web-next's) and match it exactly.
 *
 * Usage:
 *   <SheetModal visible onRequestClose={close} ...>       // instead of <Modal>
 *     <Pressable style={backdrop} onPress={close}>
 *       <SwipeDismissCard onDismiss={close} style={card}>  // instead of <View>
 *         ...<SheetScrollView>...</SheetScrollView>       // instead of <ScrollView>
 *
 * Rules:
 * - A drag can start anywhere on the card, but only when its SheetScrollView
 *   (if any) is scrolled to the top. Scrolling back up inside a long card
 *   never closes it. A touch that starts on the grab bar always drags.
 * - Mostly-horizontal and upward gestures are left alone (8px slop).
 * - The card follows the finger, with rubber-band resistance past the
 *   dismiss distance and when pulled upward.
 * - On release it closes when pulled past a quarter of its height (80 to
 *   160px) or flicked down fast; otherwise it springs back.
 * - Close buttons and Modal onRequestClose (Android back) are untouched.
 */

/** Height of the grab-bar zone at the top of a card: a touch that starts
 * here always drags, even when the content below is scrolled. */
const HANDLE_ZONE = 28;
const CLOSE_MS = MOTION_MS.fast;
/** Snap back (and the entrance) use the gentle spring; a release hands its finger velocity to it. */
const SNAP_BACK_SPRING = SPRING.gentle;

interface SheetScrollContextValue {
  scrollY: SharedValue<number>;
  nativeScroll: NativeGesture;
}

const SheetScrollContext = createContext<SheetScrollContextValue | null>(null);

/**
 * The pan gesture behind every swipe-to-dismiss surface. Exposed (not only
 * used by SwipeDismissCard) so a sheet that already owns its own
 * translateY animation can attach the same gesture to it.
 *
 * `translateY` is the surface's vertical offset. When the release crosses
 * the threshold, `onDismiss` runs; with `slideOut` the hook first animates
 * the surface off-screen, otherwise the caller's own close animation
 * continues from wherever the finger left it.
 */
export function useSheetDismissGesture({
  translateY,
  sheetHeight,
  onDismiss,
  enabled = true,
  slideOut = true,
  handleOnly = false,
  profile = SHEET_PROFILE,
}: {
  translateY: SharedValue<number>;
  sheetHeight: SharedValue<number>;
  onDismiss: () => void;
  enabled?: boolean;
  slideOut?: boolean;
  /** Only a touch that starts on the grab bar may drag — for cards whose
   * scrolling content can't be a SheetScrollView (e.g. a SectionList), so
   * scrolling it can never be mistaken for a dismiss. */
  handleOnly?: boolean;
  /** Threshold bundle (lib/sheetGesture.ts). Default: the standard sheet rules; the recap story passes STORY_PROFILE. */
  profile?: SheetGestureProfile;
}): { gesture: ReturnType<typeof Gesture.Pan>; scrollContext: SheetScrollContextValue } {
  const scrollY = useSharedValue(0);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const startedOnHandle = useSharedValue(false);
  // Scroll offset when the finger went down: a drag may only start from content that was ALREADY at its top then.
  // (Reading the live offset let a scroll-up that merely reached the top carry straight on into a dismiss.)
  const startScrollY = useSharedValue(0);

  // Stable JS callback for runOnJS, always calling the latest onDismiss.
  const onDismissRef = useRef(onDismiss);
  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);
  const dismiss = useCallback(() => onDismissRef.current(), []);

  const nativeScroll = useMemo(() => Gesture.Native(), []);
  // Reduced motion (OS setting): it still follows the finger and dismisses, but no slide-out and no spring.
  const reduceMotion = useReducedMotion();

  const gesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(enabled)
        .manualActivation(true)
        .simultaneousWithExternalGesture(nativeScroll)
        .onTouchesDown((event) => {
          const touch = event.allTouches[0];
          if (!touch) return;
          startX.value = touch.absoluteX;
          startY.value = touch.absoluteY;
          startedOnHandle.value = touch.y <= HANDLE_ZONE;
          startScrollY.value = scrollY.value;
        })
        .onTouchesMove((event, manager) => {
          const touch = event.allTouches[0];
          if (!touch || event.numberOfTouches > 1) {
            manager.fail();
            return;
          }
          // Content that started scrolling after the touch began (a fling still settling) is not ours.
          const contentAtTop = startScrollY.value <= SHEET_SCROLL_TOP_TOLERANCE_PX && scrollY.value <= SHEET_SCROLL_TOP_TOLERANCE_PX;
          const decision = classifySheetGesture({
            dx: touch.absoluteX - startX.value,
            dy: touch.absoluteY - startY.value,
            canStartDrag: startedOnHandle.value || (!handleOnly && contentAtTop),
            profile,
          });
          if (decision === 'drag') manager.activate();
          else if (decision === 'ignore') manager.fail();
        })
        .onUpdate((event) => {
          translateY.value = sheetDragPosition({ base: 0, delta: event.translationY, stops: [0], height: sheetHeight.value, profile });
        })
        .onEnd((event) => {
          // Gesture handler reports px/s; the shared rules use px/ms.
          const release = resolveSheetRelease({
            position: translateY.value,
            velocity: event.velocityY / 1000,
            height: sheetHeight.value,
            stops: [0],
            profile,
          });
          if (release.type !== 'dismiss') {
            translateY.value = reduceMotion ? withTiming(0, { duration: 0 }) : withSpring(0, { ...SNAP_BACK_SPRING, velocity: event.velocityY });
            return;
          }
          if (!slideOut || reduceMotion) {
            runOnJS(dismiss)();
            return;
          }
          translateY.value = withTiming(sheetHeight.value + 48, { duration: CLOSE_MS }, (finished) => {
            if (finished) runOnJS(dismiss)();
          });
        }),
    [enabled, slideOut, reduceMotion, handleOnly, profile, nativeScroll, dismiss, scrollY, startX, startY, startedOnHandle, startScrollY, translateY, sheetHeight],
  );

  const scrollContext = useMemo(() => ({ scrollY, nativeScroll }), [scrollY, nativeScroll]);
  return { gesture, scrollContext };
}

const NestedLayerContext = createContext<NestedLayerHost | null>(null);

/** True inside another SheetModal: a pop-up there is a layer of that Modal, not a second one (lib/nestedLayers.ts). */
export function useIsNestedSheet(): boolean {
  return useContext(NestedLayerContext) !== null;
}

/**
 * Drop-in for React Native's <Modal> on any pop-up that uses
 * SwipeDismissCard. Modals render outside the app's root
 * GestureHandlerRootView (so gestures inside them do nothing on Android
 * without their own root); this adds one that fills the modal and changes
 * nothing else.
 */
export function SheetModal({
  children,
  overlayTitle,
  unmanaged = false,
  ...modalProps
}: ModalProps & {
  children: React.ReactNode;
  /** Name in the "‹ Back to ..." of a pop-up opened from this one. Defaults to the Modal's accessibilityLabel / "Pop-up". */
  overlayTitle?: string;
  /** The caller registers with the overlay stack itself (the shared `Sheet` does, it needs the Back row). */
  unmanaged?: boolean;
}) {
  // Inside another SheetModal? Then this pop-up is a layer of that Modal (lib/nestedLayers.ts), never a second native Modal.
  const host = useContext(NestedLayerContext);
  const nested = host !== null;
  const ownHost = useRef<NestedLayerHost | null>(null);
  if (ownHost.current === null) ownHost.current = createNestedLayerHost();
  const myHost = ownHost.current;
  const layerId = useId();
  // Held by HoldWhileClosing after its owner dropped it: hidden, but still mounted so its Modal can report the native dismissal.
  const hold = useContext(SheetClosingContext);
  const open = Boolean(modalProps.visible) && !(!nested && hold?.closing === true);

  // One pop-up at a time (lib/overlayStack.ts): opening another top-level Modal hides this one (React Native cannot
  // present two reliably), Android back returns to it, and the X (closeAll) closes everything. A nested layer never
  // hides its host, so it registers as a dialog (sits on top, hides nothing).
  const overlay = useOverlay({
    title: overlayTitle ?? (modalProps as { accessibilityLabel?: string }).accessibilityLabel ?? 'Pop-up',
    onClose: () => modalProps.onRequestClose?.({} as never),
    kind: nested ? 'dialog' : 'sheet',
    enabled: open && !unmanaged,
  });
  const hiddenByStack = !nested && overlay.hidden;
  const wantVisible = open && !hiddenByStack;
  // Never present a Modal while another is still dismissing (UIKit drops the present and leaves a dead touch window), in either
  // order: a covered sheet coming back as the top one leaves, or a new sheet opening as the old one leaves. A Modal that is
  // already on screen is never hidden by this; only a not-yet-shown one waits (lib/nativeDismissals.ts).
  useSyncExternalStore(nativeDismissals.subscribe, nativeDismissals.version, nativeDismissals.version);
  const shown = useRef(false);
  const waiting = wantVisible && !shown.current && nativeDismissals.pending() > 0;
  const visible = wantVisible && !waiting;
  const dismissId = useId();
  // Visible -> not visible: the Modal stays mounted (React Native keeps it rendered on iOS) and reports `onDismiss` when UIKit is done.
  // Unmounted while shown: no JS is left to report, so the tracker's timer stands in.
  useEffect(() => {
    if (nested) return;
    if (!visible && shown.current) {
      nativeDismissals.begin(dismissId, true);
      // Android never reports onDismiss: the short timer stands in (not the 1.5 s stuck-Modal wait), same as HoldWhileClosing.
      if (Platform.OS !== 'ios') {
        const guard = setTimeout(() => nativeDismissals.done(dismissId), DISMISS_FALLBACK_MS);
        shown.current = visible;
        return () => clearTimeout(guard);
      }
    }
    shown.current = visible;
  }, [visible, nested, dismissId]);
  useEffect(
    () => () => {
      if (shown.current) nativeDismissals.begin(dismissId, false);
    },
    [dismissId],
  );
  const BannerSlot = useContext(BannerSlotContext);
  // The Sim's banners draw inside the topmost shown pop-up (lib/simBannerHost.ts); the app root draws them when none is shown.
  useEffect(() => {
    if (nested || !visible) return undefined;
    // The host first: registering tells the dialog and toast hosts to look it up.
    popupHosts.set(layerId, myHost);
    bannerHosts.register(layerId);
    return () => {
      bannerHosts.unregister(layerId);
      popupHosts.delete(layerId);
    };
  }, [nested, visible, layerId, myHost]);
  // Held by an owner that dropped it, but nested: it is a layer of its host's Modal with no Modal (so no onDismiss) of its own, so it is gone at once.
  useEffect(() => {
    if (nested && hold?.closing) hold.dismissed();
  }, [nested, hold]);
  // A sheet that was held back shows as soon as the last dismissal finishes (the tracker's change re-renders it).

  // Nested: hand the content to the host while open; take it back when closed or unmounted.
  const closeRef = useRef(modalProps.onRequestClose);
  closeRef.current = modalProps.onRequestClose;
  useLayoutEffect(() => {
    if (!host || !open) return;
    host.set({ id: layerId, node: children, close: () => closeRef.current?.({} as never) });
  });
  useLayoutEffect(() => {
    if (!host) return;
    return () => host.remove(layerId);
  }, [host, layerId, open]);

  // Host: when this Modal is not showing, its layers go with it.
  useEffect(() => {
    if (!visible) myHost.clear();
  }, [visible, myHost]);
  useSyncExternalStore(myHost.subscribe, myHost.version, myHost.version);
  const layers = myHost.layers();

  if (nested) return null;
  const onModalDismiss = () => {
    nativeDismissals.done(dismissId);
    hold?.dismissed();
    modalProps.onDismiss?.();
  };
  const onRequestClose: NonNullable<ModalProps["onRequestClose"]> = (event) => {
    myHost.back(() => modalProps.onRequestClose?.(event));
  };
  return (
    <Modal {...modalProps} visible={visible} onRequestClose={onRequestClose} onDismiss={onModalDismiss}>
      <ModalSafeArea>
      <NestedLayerContext.Provider value={myHost}>
        <GestureHandlerRootView style={styles.root}>
          {children}
          {BannerSlot ? <BannerSlot who={layerId} /> : null}
          {layers.map((layer) => (
            <View key={layer.id} style={StyleSheet.absoluteFill} pointerEvents="box-none" testID="nested-layer">
              {layer.node as React.ReactNode}
            </View>
          ))}
          {/* Last, so a notice is above the sheet and any nested pop-up (lib/toastPortal.ts). */}
          <ToastOutlet who={layerId} />
        </GestureHandlerRootView>
      </NestedLayerContext.Provider>
      </ModalSafeArea>
    </Modal>
  );
}

/**
 * The pop-up's card: a drop-in for the card <View> with the grab bar on
 * top and the swipe-down gesture attached. `style` is the card's existing
 * style; nothing about its look changes besides the grab bar.
 */
export function SwipeDismissCard({
  onDismiss,
  enabled = true,
  showHandle = true,
  handleOnly = false,
  enterFromBottom = false,
  exiting = false,
  onEscape,
  style,
  testID,
  children,
}: {
  onDismiss: () => void;
  enabled?: boolean;
  showHandle?: boolean;
  handleOnly?: boolean;
  /** Spring up from the bottom edge when it mounts (the gentle preset; a 120ms fade under Reduce Motion). */
  enterFromBottom?: boolean;
  /** Slides back down (180ms) while true: the caller unmounts it afterwards. */
  exiting?: boolean;
  /** The iOS VoiceOver "escape" gesture (two-finger Z). Defaults to `onDismiss`, the card's own close; pass the X's path where that differs. */
  onEscape?: () => void;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const reduceMotion = useReducedMotion();
  const translateY = useSharedValue(enterFromBottom && !reduceMotion ? Dimensions.get('window').height : 0);
  const sheetHeight = useSharedValue(0);
  const { gesture, scrollContext } = useSheetDismissGesture({ translateY, sheetHeight, onDismiss, enabled, handleOnly });
  const fade = useSharedValue(enterFromBottom && reduceMotion ? 0 : 1);
  useEffect(() => {
    if (!enterFromBottom) return;
    if (reduceMotion) {
      fade.value = withTiming(1, { duration: REDUCED_FADE_MS });
      return;
    }
    // It started fully below the screen (see translateY's initial value); spring up. Opacity stays 1: the surface travels in from the edge.
    translateY.value = withSpring(0, SPRING.gentle);
  }, [enterFromBottom, reduceMotion, translateY, fade]);
  const wasExiting = useRef(false);
  useEffect(() => {
    if (!exiting) {
      // A caller that reuses the card after an exit (exiting back to false) gets it back on screen, not left slid away.
      if (wasExiting.current) {
        wasExiting.current = false;
        if (reduceMotion) fade.value = withTiming(1, { duration: REDUCED_FADE_MS });
        else translateY.value = withSpring(0, SPRING.gentle);
      }
      return;
    }
    wasExiting.current = true;
    if (reduceMotion) fade.value = withTiming(0, { duration: REDUCED_FADE_MS });
    else translateY.value = withTiming(sheetHeight.value + 48, { duration: CLOSE_MS });
  }, [exiting, reduceMotion, translateY, sheetHeight, fade]);
  const animatedStyle = useAnimatedStyle(() => ({ opacity: fade.value, transform: [{ translateY: translateY.value }] }));

  return (
    <SheetScrollContext.Provider value={scrollContext}>
      <GestureDetector gesture={gesture}>
        <Animated.View
          testID={testID}
          style={[style, animatedStyle]}
          onAccessibilityEscape={onEscape ?? onDismiss}
          // Claims taps on the card's own blank space so they never reach a
          // tap-to-close backdrop behind it (what the old inner
          // <Pressable onPress={e => e.stopPropagation()}> did). Buttons
          // inside still win: the deepest touchable responds first.
          onStartShouldSetResponder={() => true}
          onLayout={(event) => {
            sheetHeight.value = event.nativeEvent.layout.height;
          }}
        >
          {showHandle ? <SheetHandle /> : null}
          {children}
        </Animated.View>
      </GestureDetector>
    </SheetScrollContext.Provider>
  );
}

/** Provides a sheet's scroll context to content rendered outside
 * SwipeDismissCard, for sheets that use useSheetDismissGesture directly. */
export const SheetScrollProvider = SheetScrollContext.Provider;

/**
 * ScrollView for content inside a SwipeDismissCard. It reports its offset
 * so a downward drag only closes the card at the top, and runs alongside
 * the card's gesture. No overscroll bounce at the top, so a pull-down there
 * moves the card instead of the content. Outside a card it is a plain
 * Animated ScrollView.
 */
export function SheetScrollView({ innerRef, ...props }: ScrollViewProps & { children?: React.ReactNode; innerRef?: React.Ref<ScrollView> }) {
  const context = useContext(SheetScrollContext);
  const scrollY = context?.scrollY;
  const onScroll = useAnimatedScrollHandler({
    onScroll: (event) => {
      if (scrollY) scrollY.value = event.contentOffset.y;
    },
  });
  const scrollView = (
    <Animated.ScrollView
      {...props}
      ref={innerRef as React.Ref<Animated.ScrollView>}
      onScroll={onScroll}
      scrollEventThrottle={16}
      bounces={false}
      overScrollMode="never"
    />
  );
  if (!context) return scrollView;
  return <GestureDetector gesture={context.nativeScroll}>{scrollView}</GestureDetector>;
}

/** The grab bar: same size and color as the GM orb sheet's handle. */
export function SheetHandle() {
  const { colors } = useThemeMode();
  return (
    <View style={styles.handleRow} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  handleRow: { alignItems: 'center', paddingTop: spacing.xs, paddingBottom: spacing.sm },
  handle: { width: 36, height: 4, borderRadius: radii.pill },
});
