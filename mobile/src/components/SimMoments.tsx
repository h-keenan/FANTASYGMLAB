import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Animated, Easing, PanResponder, Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from './AppText';
import Button from './Button';
import Icon from './Icon';
import PlayerAvatar from './PlayerAvatar';
import PositionBadge from './PositionBadge';
import { Collapse } from './Presence';
import { NOTICE_ICON, SimPlayerChip, simToneColor } from './SimGameParts';
import { SuccessCheck } from './Motion';
import { Ionicons } from '@expo/vector-icons';
import { useThemeMode } from '../context/ThemeModeContext';
import type { SimDraftPick } from '../lib/simGame';
import { SIM_BANNER_FADE_MS, simNoticeAnnouncement, simNoticeStore, simBannerAnnouncement, simBannerDismissVisible, simBannerEyebrow, simBannerMoreCount, simBannerRemainingMs, simBannerSwipedUp, simBoardRows, simMomentShortName, simPickBoardNote, simPickMomentGrade, simWeekStamp, type SimBannerNotice, type SimMomentTone } from '../lib/simMoments';
import { bannerDrawnBy, bannerHosts, bannerTopOffset } from '../lib/simBannerHost';
import { useReducedMotion } from '../lib/useMotion';
import { useSimCelebrations } from '../lib/useSimCelebrationsNative';
import { radii, spacing, type ThemeColors, FS } from '../theme';

function toneColor(colors: ThemeColors, tone: SimMomentTone): string {
  return tone === 'good' ? colors.success : tone === 'warm' ? colors.warning : colors.textSecondary;
}

type BannerProps = { queue: SimDraftPick[]; board: SimDraftPick[]; onQueue: (next: SimDraftPick[]) => void };

// The banner draws at the app root (SimPickBannerHost, mounted in App.tsx), not inside the Sim screen: that screen is a ScrollView,
// and a card positioned in it would scroll away with the board. The draft publishes its props here and renders nothing itself.
let bannerProps: BannerProps | null = null;
const bannerListeners = new Set<() => void>();
function publishBanner(next: BannerProps | null) {
  bannerProps = next;
  if (next === null) pickHeight = null;
  bannerListeners.forEach((l) => l());
}
// The pick banner's measured height (it grows when expanded), so the notice banner sits under it instead of at a guessed offset.
let pickHeight: number | null = null;
function publishPickHeight(next: number | null) {
  if (pickHeight === next) return;
  pickHeight = next;
  bannerListeners.forEach((l) => l());
}

const subscribeBanner = (l: () => void) => {
  bannerListeners.add(l);
  return () => {
    bannerListeners.delete(l);
  };
};

/**
 * The draft-pick banner (Celebrations on, your pick only). Not a dialog and not a Modal: it registers nothing on the overlay
 * stack, takes no scroll lock and no focus, so the board under it stays scrollable and tappable. `queue` is newest first. See
 * SimPickBannerCard for the behaviour; the web twin is SimPickBanner in web-next/src/components/SimMoments.tsx.
 */
export function SimPickBanner(props: BannerProps) {
  useEffect(() => {
    publishBanner(props);
  });
  useEffect(() => () => publishBanner(null), []);
  return null;
}

/**
 * The banner layer: the draft-pick banner and the notice banner, drawn by exactly one surface (lib/simBannerHost.ts): the app root
 * when no pop-up is shown, otherwise the topmost shown pop-up (SheetModal mounts one inside its Modal), so a banner is never hidden
 * under a sheet or the recap story and never drawn twice.
 */
export function SimBannerLayer({ who }: { who: 'root' | string }) {
  const props = useSyncExternalStore(subscribeBanner, () => bannerProps, () => null);
  const heightNow = useSyncExternalStore(subscribeBanner, () => pickHeight, () => null);
  const queue = useSyncExternalStore(simNoticeStore.subscribe, simNoticeStore.get, () => simNoticeStore.get());
  const top = useSyncExternalStore(bannerHosts.subscribe, bannerHosts.top, () => null);
  const insets = useSafeAreaInsets();
  const [surfaceTop, setSurfaceTop] = useState(0);
  const surface = useRef<View>(null);
  const measure = () => surface.current?.measureInWindow((_x, y) => setSurfaceTop(y));
  if (!bannerDrawnBy(top, who) || (!props && queue.length === 0)) return null;
  const base = bannerTopOffset({ insetTop: insets.top, surfaceTop, gap: spacing.sm, pickHeight: null });
  const noticeTop = bannerTopOffset({ insetTop: insets.top, surfaceTop, gap: spacing.sm, pickHeight: props ? heightNow : null });
  return (
    <View ref={surface} onLayout={measure} style={StyleSheet.absoluteFill} pointerEvents="box-none" testID={`banner-layer-${who === 'root' ? 'root' : 'modal'}`}>
      {props ? <SimPickBannerCard {...props} top={base} /> : null}
      {queue.length ? <SimNoticeBannerCard queue={queue} onQueue={(next) => simNoticeStore.set(next)} top={noticeTop} /> : null}
    </View>
  );
}

/**
 * The notice banner card (web twin: SimNoticeBanner in web-next/src/components/SimMoments.tsx): the same pinned frosted card as the
 * pick, for a notice (title, one line, optional player face and action). Not a Modal, no scroll lock, no focus move, polite live
 * region. `queue` is newest first with the "+N more" chip; X clears the visible one, swipe up all; it dismisses itself 6s after the
 * last notice arrived (paused while touched, never past 8s).
 */
function SimNoticeBannerCard({ queue, onQueue, top }: { queue: readonly SimBannerNotice[]; onQueue: (next: SimBannerNotice[]) => void; top: number }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const visible = queue[0] ?? null;
  const id = visible?.id ?? null;
  const [touched, setTouched] = useState(false);
  const shownAt = useRef<number | null>(null);
  const wasPaused = useRef(true);
  const fade = useRef(new Animated.Value(1)).current;
  const clearAllRef = useRef(() => onQueue([]));
  useEffect(() => {
    clearAllRef.current = () => {
      setTouched(false);
      onQueue([]);
    };
  });

  useEffect(() => {
    if (id === null) {
      shownAt.current = null;
      wasPaused.current = true;
      return undefined;
    }
    if (touched) {
      wasPaused.current = true;
      return undefined;
    }
    const now = Date.now();
    if (shownAt.current === null || wasPaused.current) shownAt.current = now;
    wasPaused.current = false;
    const timer = setTimeout(() => clearAllRef.current(), simBannerRemainingMs(now, now, shownAt.current));
    return () => clearTimeout(timer);
  }, [id, touched]);

  useEffect(() => {
    if (id === null) return;
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: SIM_BANNER_FADE_MS, easing: Easing.linear, useNativeDriver: true }).start();
  }, [id, fade]);

  useEffect(() => {
    if (visible) AccessibilityInfo.announceForAccessibility(simNoticeAnnouncement(visible));
  }, [visible]);

  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => g.dy < -8 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderGrant: () => setTouched(true),
        onPanResponderRelease: (_e, g) => {
          setTouched(false);
          if (simBannerSwipedUp(g.dy)) clearAllRef.current();
        },
        onPanResponderTerminate: () => setTouched(false),
      }),
    [],
  );

  if (!visible) return null;
  const more = simBannerMoreCount(queue.length);
  const tint = simToneColor(visible.tone, colors);
  const face = visible.player ? (
    <PlayerAvatar playerId={visible.player.headshot_id ?? null} name={visible.player.name} position={visible.player.pos ?? null} team={visible.player.team ?? null} size={40} />
  ) : visible.tone === 'success' ? (
    <SuccessCheck key={visible.id} size={24} />
  ) : (
    <Ionicons name={NOTICE_ICON[visible.tone]} size={22} color={tint} />
  );
  const body = (
    <>
      {face}
      <View style={{ flex: 1, minWidth: 0 }}>
        <AppText style={styles.noticeTitle}>{visible.title}</AppText>
        {visible.line ? <AppText style={styles.muted}>{visible.line}</AppText> : null}
      </View>
    </>
  );
  const dismissVisible = () => onQueue(simBannerDismissVisible(queue));
  return (
    <View style={[styles.bannerWrap, { top }]} pointerEvents="box-none">
      <View style={[styles.banner, { borderColor: tint }]} testID="notice-banner" accessibilityLiveRegion="polite" role="status" {...swipe.panHandlers}>
        <Animated.View style={[styles.bannerRow, { opacity: fade }]}>
          {visible.onOpen ? (
            <Pressable
              onPress={() => {
                visible.onOpen?.();
                dismissVisible();
              }}
              onPressIn={() => setTouched(true)}
              onPressOut={() => setTouched(false)}
              accessibilityRole="button"
              accessibilityLabel={`Open ${visible.player?.name ?? 'details'}: ${simNoticeAnnouncement(visible)}`}
              style={styles.bannerMain}
            >
              {body}
            </Pressable>
          ) : (
            <View style={styles.bannerMain}>{body}</View>
          )}
          {more ? (
            <View style={styles.moreChip} testID="notice-banner-more">
              <AppText style={{ color: colors.accent, fontSize: FS.caption, fontWeight: '700' }}>{`+${more} more`}</AppText>
            </View>
          ) : null}
          {visible.action ? (
            <Button
              label={visible.action.label}
              size="sm"
              variant="secondary"
              onPress={() => {
                visible.action?.run();
                dismissVisible();
              }}
            />
          ) : null}
          <Pressable onPress={dismissVisible} accessibilityRole="button" accessibilityLabel="Dismiss notice" style={styles.dismiss}>
            <Icon name="close" size="md" />
          </Pressable>
        </Animated.View>
      </View>
    </View>
  );
}

function SimPickBannerCard({ queue, board, onQueue, top }: BannerProps & { top: number }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const visible = queue[0] ?? null;
  const pickNo = visible?.pick_no ?? null;
  useEffect(() => {
    if (!visible) publishPickHeight(null);
  }, [visible]);
  const [expanded, setExpanded] = useState(false);
  const [touched, setTouched] = useState(false);
  const shownAt = useRef<number | null>(null);
  const wasPaused = useRef(true);
  const fade = useRef(new Animated.Value(1)).current;
  const paused = expanded || touched;
  const clearAll = () => {
    setExpanded(false);
    setTouched(false);
    onQueue([]);
  };
  const clearAllRef = useRef(clearAll);
  useEffect(() => {
    clearAllRef.current = clearAll;
  });

  // The 6s / 8s clock, same rules as the web twin (lib/simMoments.ts simBannerRemainingMs).
  useEffect(() => {
    if (pickNo === null) {
      shownAt.current = null;
      wasPaused.current = true;
      return undefined;
    }
    if (paused) {
      wasPaused.current = true;
      return undefined;
    }
    const now = Date.now();
    if (shownAt.current === null || wasPaused.current) shownAt.current = now;
    wasPaused.current = false;
    const id = setTimeout(() => clearAllRef.current(), simBannerRemainingMs(now, now, shownAt.current));
    return () => clearTimeout(id);
  }, [pickNo, paused]);

  // A newer pick replaces the visible one in place: a short opacity fade (opacity only, so reduced motion keeps the same timing).
  useEffect(() => {
    if (pickNo === null) return;
    fade.setValue(0);
    Animated.timing(fade, { toValue: 1, duration: SIM_BANNER_FADE_MS, easing: Easing.linear, useNativeDriver: true }).start();
  }, [pickNo, fade]);

  // Screen readers: announce politely, never move focus.
  useEffect(() => {
    if (visible) AccessibilityInfo.announceForAccessibility(simBannerAnnouncement(visible));
  }, [visible]);

  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => g.dy < -8 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderGrant: () => setTouched(true),
        onPanResponderRelease: (_e, g) => {
          setTouched(false);
          if (simBannerSwipedUp(g.dy)) clearAllRef.current();
        },
        onPanResponderTerminate: () => setTouched(false),
      }),
    [],
  );

  if (!visible) return null;
  const grade = simPickMomentGrade(visible.value_over_adp);
  const tint = toneColor(colors, grade.tone);
  const more = simBannerMoreCount(queue.length);
  const rows = simBoardRows(board, visible, true);
  return (
    <View style={[styles.bannerWrap, { top }]} pointerEvents="box-none">
      <View style={styles.banner} onLayout={(e: LayoutChangeEvent) => publishPickHeight(Math.round(e.nativeEvent.layout.height))} testID="pick-banner" accessibilityLiveRegion="polite" role="status" {...swipe.panHandlers}>
        <Animated.View style={[styles.bannerRow, { opacity: fade }]}>
          <Pressable
            onPress={() => setExpanded((v) => !v)}
            onPressIn={() => setTouched(true)}
            onPressOut={() => setTouched(false)}
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            accessibilityLabel={`${expanded ? 'Collapse' : 'Expand'} your pick: ${visible.player.name}`}
            style={styles.bannerMain}
          >
            <PlayerAvatar playerId={visible.player.headshot_id ?? null} name={visible.player.name} position={visible.player.pos} team={visible.player.team} size={40} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <AppText style={[styles.label, { color: colors.warning }]} numberOfLines={1}>{simBannerEyebrow(visible)}</AppText>
              <AppText style={styles.bannerName}>{simMomentShortName(visible.player.name)}</AppText>
              <View style={styles.bannerMeta}>
                <PositionBadge position={visible.player.pos} />
                <AppText style={styles.muted} numberOfLines={1}>{visible.player.team ?? ''}</AppText>
                <AppText style={{ color: tint, fontSize: FS.caption, fontWeight: '700' }} numberOfLines={1}>{grade.line}</AppText>
              </View>
            </View>
            {more ? (
              <View style={styles.moreChip} testID="pick-banner-more">
                <AppText style={{ color: colors.accent, fontSize: FS.caption, fontWeight: '700' }}>{`+${more} more`}</AppText>
              </View>
            ) : null}
            <View style={[styles.bannerGrade, { borderColor: tint }]} testID="pick-grade">
              <AppText style={{ color: tint, fontSize: FS.bodySm, fontWeight: '800' }}>{grade.letter}</AppText>
            </View>
          </Pressable>
          <Pressable onPress={() => onQueue(simBannerDismissVisible(queue))} accessibilityRole="button" accessibilityLabel="Dismiss your pick" style={styles.dismiss}>
            <Icon name="close" size="md" />
          </Pressable>
        </Animated.View>
        {!expanded && !more ? <AppText style={[styles.muted, { textAlign: 'center', paddingBottom: spacing.xs }]}>Tap to expand · swipe up to dismiss</AppText> : null}
        <Collapse open={expanded}>
          <View style={styles.bannerBoard} accessibilityLabel="Your board so far">
            <AppText style={styles.label}>YOUR BOARD SO FAR</AppText>
            {rows.map((r) => {
              const g = simPickMomentGrade(r.value_over_adp);
              return (
                <View key={r.pick_no} style={styles.boardRow} testID="board-row">
                  <View style={{ flex: 1 }}>
                    <SimPlayerChip player={r.player} size={32} quick shortName extra={<AppText style={styles.muted}>{`Rd ${r.round}, #${r.pick_no}`}</AppText>} />
                  </View>
                  <View style={{ alignItems: 'center' }}>
                    <View style={[styles.smallGrade, { borderColor: toneColor(colors, g.tone) }]}>
                      <AppText style={{ color: toneColor(colors, g.tone), fontSize: FS.caption, fontWeight: '800' }}>{g.letter}</AppText>
                    </View>
                    <AppText style={styles.muted}>{simPickBoardNote(r.value_over_adp)}</AppText>
                  </View>
                </View>
              );
            })}
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <View style={{ flex: 1 }}>
                <Button label="Collapse" variant="ghost" onPress={() => setExpanded(false)} />
              </View>
              <View style={{ flex: 1 }}>
                <Button label="Continue" variant="primary" onPress={clearAll} />
              </View>
            </View>
          </View>
        </Collapse>
      </View>
    </View>
  );
}

const ROLL_MS = 900;

/**
 * The week moment, under the final score: "Scores rolling in..." while the numbers count up, then the win / loss stamp with the
 * record, the move in the standings and one line on why. Renders nothing when Celebrations is off (the plain result stays).
 */
export function SimWeekStamp({ recap }: { recap: Parameters<typeof simWeekStamp>[0] }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [on] = useSimCelebrations();
  const reduced = useReducedMotion();
  const stamp = simWeekStamp(recap);
  const [rolled, setRolled] = useState(reduced);
  const pop = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) {
      // Reduce motion is read asynchronously: when it arrives after the first render the stamp must show at once, not wait on the roll.
      setRolled(true);
      pop.setValue(1);
      return undefined;
    }
    const id = setTimeout(() => {
      setRolled(true);
      Animated.spring(pop, { toValue: 1, useNativeDriver: true, friction: 5 }).start();
    }, ROLL_MS);
    return () => clearTimeout(id);
  }, [reduced, pop]);
  if (!on || !stamp) return null;
  if (!rolled) return <AppText style={[styles.body, { textAlign: 'center' }]} testID="week-rolling">Scores rolling in...</AppText>;
  return (
    <View style={{ alignItems: 'center', gap: spacing.sm }} testID="week-stamp">
      <Animated.View style={[styles.stamp, { borderColor: toneColor(colors, stamp.tone), transform: [{ scale: pop }] }]} accessibilityLabel={stamp.letter === 'W' ? 'Win' : stamp.letter === 'L' ? 'Loss' : 'Tie'}>
        <AppText style={[styles.stampLetter, { color: toneColor(colors, stamp.tone) }]}>{stamp.letter}</AppText>
      </Animated.View>
      <AppText style={styles.caption}>{stamp.caption}</AppText>
      {stamp.note ? <AppText style={[styles.body, { textAlign: 'center' }]}>{stamp.note}</AppText> : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    bannerWrap: { position: 'absolute', left: spacing.sm, right: spacing.sm, zIndex: 1000, alignItems: 'center' },
    banner: { width: '100%', maxWidth: 480, backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.accent, borderRadius: radii.lg, overflow: 'hidden', shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8 },
    bannerRow: { flexDirection: 'row', alignItems: 'center' },
    bannerMain: { flex: 1, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm, paddingLeft: spacing.md },
    bannerName: { fontSize: FS.bodyLg, fontWeight: '800', color: colors.textPrimary },
    bannerMeta: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    bannerGrade: { width: 36, height: 36, borderRadius: 18, borderWidth: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
    moreChip: { paddingHorizontal: spacing.sm, paddingVertical: 2 },
    dismiss: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    noticeTitle: { fontSize: FS.bodySm, fontWeight: '800', color: colors.textPrimary },
    bannerBoard: { gap: spacing.sm, padding: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
    boardRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    label: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 1, color: colors.textTertiary },
    body: { fontSize: FS.bodySm, color: colors.textSecondary },
    muted: { fontSize: FS.caption, color: colors.textTertiary },
    caption: { fontSize: FS.bodyLg, fontWeight: '800', color: colors.textPrimary },
    smallGrade: { minWidth: 26, height: 26, paddingHorizontal: 6, borderRadius: 13, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
    stamp: { width: 80, height: 80, borderRadius: 40, borderWidth: 4, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
    stampLetter: { fontSize: FS.display, fontWeight: '800' },
  });
}
