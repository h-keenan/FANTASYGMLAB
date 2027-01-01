import React, { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import PressableScale from './PressableScale';
import FrostedBackdrop from './FrostedBackdrop';
import { Icon } from './Icon';
import { ToastSlot } from './UndoToast';
import { useThemeMode } from '../context/ThemeModeContext';
import { noticeDurationMs, noticeText, noticeToneFor, type NoticeTone } from '../lib/notice';
import { radii, shadows, spacing, type ThemeColors, FS } from '../theme';

/**
 * The one in-app notice for failures and confirmations (UI pass 5 D7): replaces the system `Alert.alert` popups
 * ("Could not update Watchlist", "Could not rename league", ...) that ignored the theme and needed a tap. It rises above the
 * bottom pill through the shared ToastSlot / Presence, announces itself to screen readers, and clears itself (errors last
 * longest). A newer notice replaces the current one. It is a rounded pill (a long message wraps and takes a 20px radius instead of a
 * bulging capsule), with a check for success and the info glyph for an error (never a check). Decisions that need a button (delete account, confirms) stay dialogs.
 * `notify(message, tone)`, or `notify.alert(title, detail)` as the drop-in for the old two-argument alert.
 */
type Notify = ((message: string, tone?: NoticeTone, options?: { sticky?: boolean }) => void) & {
  alert: (title: string, detail?: string) => void;
  /** An important failure (a deletion that did not go through): stays until the person taps it away. */
  sticky: (title: string, detail?: string) => void;
};

const NoticeContext = createContext<Notify | null>(null);

export function NoticeProvider({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<{ message: string; tone: NoticeTone; seq: number; sticky: boolean } | null>(null);
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const notify = useMemo<Notify>(() => {
    const show = (message: string, tone: NoticeTone = 'info', options?: { sticky?: boolean }) => {
      seq.current += 1;
      if (timer.current) clearTimeout(timer.current);
      const sticky = Boolean(options?.sticky);
      setNotice({ message, tone, seq: seq.current, sticky });
      AccessibilityInfo.announceForAccessibility(message);
      timer.current = sticky ? null : setTimeout(() => setNotice(null), noticeDurationMs(tone, message));
    };
    const fn = show as Notify;
    fn.alert = (title, detail) => show(noticeText(title, detail), noticeToneFor(title));
    fn.sticky = (title, detail) => show(noticeText(title, detail), 'error', { sticky: true });
    return fn;
  }, []);

  return (
    <NoticeContext.Provider value={notify}>
      <View style={rootStyles.root}>
        {children}
        <ToastSlot show={notice !== null}>{notice ? <NoticeBody message={notice.message} tone={notice.tone} onDismiss={notice.sticky ? () => setNotice(null) : undefined} /> : null}</ToastSlot>
      </View>
    </NoticeContext.Provider>
  );
}

function NoticeBody({ message, tone, onDismiss }: { message: string; tone: NoticeTone; onDismiss?: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const edge = tone === 'error' ? colors.danger : tone === 'success' ? colors.success : colors.glassBorder;
  // A capsule only looks right with one line: a wrapped message takes the 20px card radius.
  const [wrapped, setWrapped] = useState(false);
  const radius = wrapped ? radii.lg : radii.pill;
  return (
    <View style={[styles.toast, { borderColor: edge, borderRadius: radius }]} accessibilityLiveRegion="polite" accessibilityRole="alert" testID="notice-toast">
      <FrostedBackdrop radius={radius} />
      {tone === 'info' ? null : (
        <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden testID="toast-icon">
          <Icon name={tone === 'success' ? 'check' : 'info'} size="md" color={tone === 'success' ? colors.success : colors.danger} />
        </View>
      )}
      <AppText style={styles.text} onTextLayout={(event) => setWrapped(event.nativeEvent.lines.length > 1)}>
        {message}
      </AppText>
      {onDismiss ? (
        <PressableScale accessibilityRole="button" accessibilityLabel="Dismiss" onPress={onDismiss} style={styles.dismiss}>
          <AppText style={styles.dismissText}>Dismiss</AppText>
        </PressableScale>
      ) : null}
    </View>
  );
}

const NOOP: Notify = Object.assign(() => {}, { alert: () => {}, sticky: () => {} });

/** Falls back to a no-op outside the provider (tests, isolated stories) so a screen never throws for want of a toast. */
export function useNotice(): Notify {
  return useContext(NoticeContext) ?? NOOP;
}

const rootStyles = StyleSheet.create({ root: { flex: 1 } });

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    toast: {
      maxWidth: 420,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
      borderRadius: radii.pill,
      borderWidth: 1,
      backgroundColor: 'transparent', // FrostedBackdrop paints the fill
      overflow: 'hidden',
      ...shadows.resting,
    },
    dismiss: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    dismissText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
    text: { flexShrink: 1, fontSize: FS.bodySm, fontWeight: '600', color: colors.textPrimary },
  });
}
