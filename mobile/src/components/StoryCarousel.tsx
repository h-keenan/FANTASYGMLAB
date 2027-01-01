import React, { useContext, useEffect, useId, useMemo, useReducer, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Reanimated, { useAnimatedStyle, useReducedMotion, useSharedValue } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from './AppText';
import AppBackground from './AppBackground';
import PressableScale from './PressableScale';
import { SheetModal, SheetScrollProvider, useSheetDismissGesture } from './SwipeDismissSheet';
import { SheetClosingContext } from './HoldWhileClosing';
import { useThemeMode } from '../context/ThemeModeContext';
import { EASE, MOTION_MS } from '../lib/motion';
import { overlayStack } from '../lib/overlayStack';
import { STORY_PROFILE } from '../lib/sheetGesture';
import { storyInitial, storyIsLast, storyReducer, storySegmentFill, storySwipeAction, storyTapAction } from '../lib/storyCarousel';
import { spacing, type ThemeColors, FS, radii } from '../theme';
import Icon from './Icon';

export interface StoryHeader {
  eyebrow: string;
  /** Heavy ~30px title; wraps to a second line, never ellipsized. */
  title: string;
  subtitle?: string | null;
}

export interface StoryPage {
  key: string;
  /** Short kicker above the page ("Result", "Around the league"). */
  label: string;
  /** Optional big page header (eyebrow + bold title + one-line subtitle) in the fixed top zone; replaces the small kicker. */
  header?: StoryHeader;
  /** The page itself: a hero number and at most three supporting items. No scrolling. */
  content: ReactNode;
  /** Page footer (a CTA). The last page's footer is the story's finish action. */
  footer?: ReactNode;
  /** Optional tinted background for this page: two dark-theme colors, top-left to bottom-right (blended toward the app background in light mode). The plain story look when unset. */
  tint?: readonly [string, string];
}

function mixHex(a: string, b: string, t: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  const out = [0, 1, 2].map((i) => Math.round(ch(a, i) * t + ch(b, i) * (1 - t)));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * The shared full-screen story carousel, twin of web-next's components/ui/StoryCarousel.tsx: one glanceable
 * page at a time, progress segments on top, a close X, swipe or tap the left/right of the screen. A full-screen
 * Modal, safe-area aware, a short slide that is off under reduced motion. `hidden` hides the modal (the
 * caller keeps the page state) while a player card is up: iOS cannot present two native modals, so the
 * card shows alone and the story comes back on the same page when it closes. See docs/ui-patterns.md.
 */
export default function StoryCarousel({
  title,
  pages,
  onClose,
  initialIndex = 0,
  testID = 'story-carousel',
  accent,
  sentenceCase = false,
  layer = null,
}: {
  title: string;
  pages: StoryPage[];
  /** DISMISS: the X, a swipe down, Android back. Always leaves the story; never wire it to "next". Advancing (a footer CTA) belongs to the page's own `footer`. */
  onClose: () => void;
  initialIndex?: number;
  testID?: string;
  /** Progress fill color, for a sport with its own accent. Defaults to the app accent. */
  accent?: string;
  /** Keep the eyebrow and kicker in sentence case instead of small caps. */
  sentenceCase?: boolean;
  /** A pop-up drawn INSIDE the story's Modal, above the page (a player card): it nests as a layer (lib/nestedLayers.ts), so the story is never hidden, never remounted, and closing it shows the same page. */
  layer?: ReactNode;
}) {
  const { colors, isDark } = useThemeMode();
  const styles = useMemo(() => createStyles(colors, accent, sentenceCase), [colors, accent, sentenceCase]);
  const insets = useSafeAreaInsets();
  const reduceMotion = useReducedMotion();
  const [state, dispatch] = useReducer(storyReducer, undefined, () => storyInitial(pages.length, initialIndex));
  const slide = useRef(new Animated.Value(1)).current;
  const id = useId();
  const widthRef = useRef(0);
  const stateRef = useRef(state);
  stateRef.current = state;

  // THE overlay stack (lib/overlayStack.ts): one pop-up at a time. A player card opened from a page hides this
  // Modal (iOS cannot present two) and its Back returns to the same page: the page state lives here, not in the Modal.
  // This entry is the story's ONLY one (the SheetModal below is `unmanaged`): a second, Modal-owned entry would sit under
  // this one, count as "hidden behind a newer sheet", and dismiss the recap a moment after it appeared.
  useSyncExternalStore(overlayStack.subscribe, overlayStack.version, overlayStack.version);
  // The dismiss callback is read through a ref: callers pass a fresh arrow every render, and a changed dependency here would
  // close and re-open the entry each time, sending it to the top of the stack and hiding any pop-up opened in the meantime.
  const dismissRef = useRef(onClose);
  dismissRef.current = onClose;
  // An owner that dropped the story holds it until its Modal reports the native dismissal (HoldWhileClosing): while held it is no longer an open pop-up.
  const closing = useContext(SheetClosingContext)?.closing === true;
  useEffect(() => {
    if (closing) return;
    overlayStack.open({ id, kind: 'sheet', title, dismiss: () => dismissRef.current() });
    return () => overlayStack.close(id);
  }, [id, title, closing]);
  const hidden = overlayStack.isHidden(id);

  useEffect(() => {
    dispatch({ type: 'count', count: pages.length });
  }, [pages.length]);

  useEffect(() => {
    if (state.direction === 'none' || reduceMotion) return;
    slide.setValue(0);
    Animated.timing(slide, { toValue: 1, duration: MOTION_MS.base, easing: Easing.bezier(...EASE.out), useNativeDriver: true }).start();
  }, [state.index, state.direction, reduceMotion, slide]);

  // Swipe down to leave, like every sheet (shared gesture, lib/sheetGesture.ts): the whole card follows the finger,
  // shrinks and fades, then closes through the same path as the X (overlayStack.closeAll). It only claims a vertical
  // pull; the horizontal page swipe and the tap zones are untouched. Pages never scroll, so there is no content to
  // conflict with.
  const pullY = useSharedValue(0);
  const screenHeight = useSharedValue(0);
  const { gesture: pullGesture, scrollContext } = useSheetDismissGesture({ translateY: pullY, sheetHeight: screenHeight, onDismiss: () => overlayStack.closeAll(), enabled: !hidden, profile: STORY_PROFILE });
  // Pulling the card down must show the page beneath, never a white window: the Modal is transparent, this backdrop is the app's own
  // dark base (opaque while the card is still) and fades out as the card leaves, and the card carries the shared animated background.
  const backdropStyle = useAnimatedStyle(() => {
    const progress = screenHeight.value > 0 ? Math.min(1, Math.max(0, pullY.value / screenHeight.value)) : 0;
    return { opacity: 1 - Math.min(1, progress * 3) };
  });
  const pullStyle = useAnimatedStyle(() => {
    const progress = screenHeight.value > 0 ? Math.min(1, Math.max(0, pullY.value / screenHeight.value)) : 0;
    return { opacity: 1 - 0.55 * progress, transform: [{ translateY: pullY.value }, { scale: 1 - 0.1 * progress }] };
  });

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 12 && Math.abs(g.dx) > Math.abs(g.dy),
        onPanResponderRelease: (_e, g) => {
          const swipe = storySwipeAction(g.dx, g.dy);
          if (swipe) dispatch({ type: swipe });
        },
      }),
    [],
  );

  const page = pages[Math.min(state.index, pages.length - 1)];
  if (!page) return null;
  const last = storyIsLast(state);
  const dir = state.direction === 'prev' ? -1 : 1;
  const translateX = slide.interpolate({ inputRange: [0, 1], outputRange: [28 * dir, 0] });

  return (
    <SheetModal unmanaged visible={!hidden} transparent animationType="fade" onRequestClose={() => overlayStack.back?.() ?? onClose()} statusBarTranslucent>
      <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]} testID="story-backdrop" />
      <GestureDetector gesture={pullGesture}>
      <Reanimated.View
        style={[styles.root, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, spacing.md) }, pullStyle]}
        testID={testID}
        accessibilityViewIsModal
        onLayout={(e) => (screenHeight.value = e.nativeEvent.layout.height)}
      >
        <AppBackground />
        {page.tint ? (
          <LinearGradient
            pointerEvents="none"
            colors={[mixHex(page.tint[0], colors.background, isDark ? 1 : 0.18), mixHex(page.tint[1], colors.background, isDark ? 1 : 0.18)]}
            start={{ x: 0.2, y: 0 }}
            end={{ x: 0.8, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        ) : null}
        <View style={styles.top}>
          <View style={styles.progress} accessibilityRole="progressbar" accessibilityLabel={`Page ${state.index + 1} of ${state.count}`}>
            {pages.map((p, i) => (
              <PressableScale key={p.key} style={styles.segHit} onPress={() => dispatch({ type: 'goto', index: i })} accessibilityRole="button" accessibilityLabel={`Go to ${p.label}`}>
                <View style={styles.seg}>
                  <View style={[styles.segFill, { opacity: storySegmentFill(i, state.index) }]} />
                </View>
              </PressableScale>
            ))}
          </View>
          <PressableScale style={styles.close} onPress={() => overlayStack.closeAll()} accessibilityRole="button" accessibilityLabel={`Close ${title}`} hitSlop={8}>
            <Icon name="close" size="sm" color={colors.textSecondary} />
          </PressableScale>
        </View>
        {page.header ? (
          <Animated.View style={[styles.head, state.direction !== 'none' && !reduceMotion ? { opacity: slide } : null]} testID="story-header">
            <AppText style={styles.eyebrow}>{page.header.eyebrow}</AppText>
            <AppText style={styles.title} accessibilityRole="header" testID="story-title">{page.header.title}</AppText>
            {page.header.subtitle ? <AppText style={styles.subtitle}>{page.header.subtitle}</AppText> : null}
          </Animated.View>
        ) : (
          <AppText style={styles.kicker}>{page.label}</AppText>
        )}
        <View style={styles.stage} {...pan.panHandlers} onLayout={(e) => (widthRef.current = e.nativeEvent.layout.width)} testID="story-stage">
          {/* Tap zones sit under the page: taps on empty space reach them, taps on controls reach the controls. */}
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityRole="button"
            accessibilityLabel="Tap to move between pages"
            onPress={(e) => {
              const zone = storyTapAction(e.nativeEvent.locationX, widthRef.current);
              if (zone === 'prev') dispatch({ type: 'prev' });
              else if (!storyIsLast(stateRef.current)) dispatch({ type: 'next' });
            }}
          />
          <Animated.View style={[styles.page, { opacity: reduceMotion ? 1 : slide, transform: reduceMotion ? [] : [{ translateX }, { scale: slide.interpolate({ inputRange: [0, 1], outputRange: [0.985, 1] }) }] }]} pointerEvents="box-none" key={page.key} testID={`story-page-${page.key}`}>
            <SheetScrollProvider value={scrollContext}>{page.content}</SheetScrollProvider>
          </Animated.View>
        </View>
        {page.footer ? <View style={styles.foot}>{page.footer}</View> : null}
      </Reanimated.View>
      </GestureDetector>
      {layer}
    </SheetModal>
  );
}

function createStyles(colors: ThemeColors, accent?: string, sentenceCase = false) {
  const caps = sentenceCase ? ({ textTransform: 'none', letterSpacing: 0 } as const) : null;
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background, overflow: 'hidden' },
    backdrop: { backgroundColor: colors.background },
    top: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xs },
    progress: { flex: 1, flexDirection: 'row', gap: 4 },
    segHit: { flex: 1, paddingVertical: spacing.sm },
    seg: { height: 4, borderRadius: 2, backgroundColor: colors.border, overflow: 'hidden' },
    segFill: { flex: 1, backgroundColor: accent ?? colors.accent },
    close: { width: 40, height: 40, borderRadius: radii.lg, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, backgroundColor: colors.backgroundElevated ?? 'transparent' },
    closeText: { fontSize: FS.title, lineHeight: 24, color: colors.textSecondary },
    head: { paddingHorizontal: spacing.lg, gap: 4 },
    eyebrow: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.8, color: colors.textTertiary, ...caps },
    title: { fontSize: FS.display, lineHeight: 40, fontWeight: '900', color: colors.textPrimary },
    subtitle: { fontSize: FS.body, fontWeight: '600', color: colors.textSecondary },
    kicker: { paddingHorizontal: spacing.lg, fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.8, color: colors.textTertiary, ...caps },
    stage: { flex: 1, minHeight: 0 },
    page: { flex: 1, justifyContent: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
    foot: { gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  });
}
