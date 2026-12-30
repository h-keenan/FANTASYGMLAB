import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from './AppText';
import { RealInsetsContext } from './ModalSafeArea';
import { useThemeMode } from '../context/ThemeModeContext';
import { BACK_ONLINE_TEXT, OFFLINE_BANNER_CHECKING, OFFLINE_BANNER_RETRY_LABEL, OFFLINE_BANNER_STILL_OFFLINE, OFFLINE_BANNER_TEXT } from '../lib/badDayCopy';
import { isOffline, reportRequestOutcome, subscribeConnectivity } from '../lib/connectivity';
import { env } from '../lib/env';
import { getTodayShownAt, lastUpdatedText, subscribeTodayShownAt } from '../lib/offlineToday';
import { spacing, type ThemeColors, FS } from '../theme';

const RECOVERY_POLL_MS = 10_000;
/** A health check that gets no answer in this long counts as "still offline" (a hung socket must not hold the button for a minute). */
const HEALTH_TIMEOUT_MS = 8_000;

/** Resolves when the server answered GET /health at all (any status); rejects on no answer or after the timeout. */
function probeHealth(): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  return fetch(`${env.apiBaseUrl}/health`, { method: 'GET', signal: controller.signal }).finally(() => clearTimeout(timer));
}

/**
 * The one offline banner (app). Shown while api.ts reports that requests cannot reach the server (lib/connectivity.ts;
 * NetInfo is not installed), and while shown it polls GET /health so it clears itself on recovery. Cached content stays
 * usable underneath. Mounted once in App.tsx. Offline, a second line says how old the Today on screen is (shown-at stamp set by the Today screen from its query's
 * dataUpdatedAt). Web twin: web-next/src/components/OfflineBanner.tsx (sticky, in the page flow).
 * It wraps the app and sits IN the layout flow above it (never over a screen header). While it shows it owns the top safe area, so
 * the screens below see a top inset of 0 and do not pad the status bar a second time.
 */
export default function OfflineBanner({ children }: { children?: React.ReactNode }) {
  const { colors } = useThemeMode();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [offline, setOfflineState] = useState(isOffline());
  const [recovered, setRecovered] = useState(false);
  // The Retry button: "Checking..." while it asks, then "Still offline" when nothing answered (the banner clears itself when it did).
  const [retryNote, setRetryNote] = useState<'checking' | 'still' | null>(null);
  const wasOffline = useRef(offline);
  // When the Today on screen was last current (lib/offlineToday.ts); the age line shows only while offline and only when there is one.
  const shownAt = useSyncExternalStore(subscribeTodayShownAt, getTodayShownAt, () => null);
  const [tick, setTick] = useState(() => Date.now());
  useEffect(() => {
    if (!offline || shownAt === null) return undefined;
    setTick(Date.now());
    const timer = setInterval(() => setTick(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [offline, shownAt]);

  useEffect(
    () =>
      subscribeConnectivity((next) => {
        setOfflineState(next);
        // Each offline episode starts clean: "Still offline" from the last one is never the first thing the next one says.
        setRetryNote(null);
        if (wasOffline.current && !next) {
          setRecovered(true);
          setTimeout(() => setRecovered(false), 3000);
        }
        wasOffline.current = next;
      }),
    [],
  );

  // Any answer from /health proves the server is reachable; the banner and the full-screen state both clear from it.
  const checkNow = () => {
    probeHealth()
      .then(() => reportRequestOutcome({ responded: true }))
      .catch(() => undefined);
  };
  // The Retry button: "Checking..." while it asks, then "Still offline" when nothing answered (the banner clears itself when it did).
  const retry = () => {
    if (retryNote === 'checking') return;
    setRetryNote('checking');
    probeHealth()
      .then(() => {
        setRetryNote(null);
        reportRequestOutcome({ responded: true });
      })
      .catch(() => setRetryNote('still'));
  };

  useEffect(() => {
    if (!offline) return undefined;
    const timer = setInterval(() => {
      checkNow();
    }, RECOVERY_POLL_MS);
    return () => clearInterval(timer);
  }, [offline]);

  const showing = offline || recovered;
  const below = useMemo(() => ({ ...insets, top: showing ? 0 : insets.top }), [insets, showing]);
  const banner = showing ? (
    <View
      style={[styles.bar, offline ? styles.offline : styles.online, { paddingTop: Math.max(insets.top, spacing.xs) }]}
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      testID="offline-banner"
    >
      <AppText style={styles.text}>{offline ? OFFLINE_BANNER_TEXT : BACK_ONLINE_TEXT}</AppText>
      {offline ? (
        <Pressable style={styles.retryTarget} onPress={retry} disabled={retryNote === 'checking'} accessibilityRole="button" accessibilityLabel={OFFLINE_BANNER_RETRY_LABEL} testID="offline-banner-retry">
          <AppText style={styles.retry}>{retryNote === 'checking' ? OFFLINE_BANNER_CHECKING : OFFLINE_BANNER_RETRY_LABEL}</AppText>
        </Pressable>
      ) : null}
      {offline && retryNote === 'still' ? (
        <AppText style={styles.age} accessibilityLiveRegion="polite" testID="offline-banner-still">
          {OFFLINE_BANNER_STILL_OFFLINE}
        </AppText>
      ) : null}
      {offline && shownAt !== null ? (
        <AppText style={styles.age} testID="offline-last-updated">
          {lastUpdatedText(shownAt, Math.max(tick, shownAt))}
        </AppText>
      ) : null}
    </View>
  ) : null;
  return (
    <View style={styles.frame}>
      {banner}
      <RealInsetsContext.Provider value={insets}>
        <SafeAreaInsetsContext.Provider value={below}>
          <View style={styles.body}>{children}</View>
        </SafeAreaInsetsContext.Provider>
      </RealInsetsContext.Provider>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    frame: { flex: 1 },
    body: { flex: 1 },
    bar: { paddingBottom: spacing.xs, paddingHorizontal: spacing.lg, borderBottomWidth: 1 },
    offline: { backgroundColor: colors.surface, borderBottomColor: colors.warning },
    online: { backgroundColor: colors.surface, borderBottomColor: colors.success },
    text: { fontSize: FS.caption, fontWeight: '700', color: colors.textPrimary, textAlign: 'center' },
    retryTarget: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
    retry: { fontSize: FS.caption, fontWeight: '700', color: colors.accent, textAlign: 'center' },
    age: { fontSize: FS.caption, fontWeight: '400', color: colors.textTertiary, textAlign: 'center' },
  });
}
