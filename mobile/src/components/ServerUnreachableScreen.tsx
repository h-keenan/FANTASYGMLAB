import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import AppText from './AppText';
import Button from './Button';
import IconCircle from './IconCircle';
import { useThemeMode } from '../context/ThemeModeContext';
import {
  UNREACHABLE_AUTO_NOTE,
  UNREACHABLE_BODY,
  UNREACHABLE_RETRY_LABEL,
  UNREACHABLE_STILL_DOWN,
  UNREACHABLE_TITLE,
} from '../lib/badDayCopy';
import { reportRequestOutcome } from '../lib/connectivity';
import { env } from '../lib/env';
import { isServerUnreachable, subscribeServerReachability, UNREACHABLE_RECHECK_MS } from '../lib/serverReachability';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * The app's full-screen "can't reach FantasyDesk" state. Shown over the app once several requests in a row never got an
 * answer (lib/serverReachability.ts). Plain wording, one cyan "Try again", and it checks GET /health again on its own;
 * any answer clears it and every screen refetches on its next load. Web twin: web-next ServerUnreachableGate.
 */
export default function ServerUnreachableScreen() {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const unreachable = useSyncExternalStore(subscribeServerReachability, isServerUnreachable, () => false);
  const [checking, setChecking] = useState(false);
  const [stillDown, setStillDown] = useState(false);

  const check = useCallback(async () => {
    setChecking(true);
    try {
      await fetch(`${env.apiBaseUrl}/health`, { method: 'GET' });
      reportRequestOutcome({ responded: true });
      setStillDown(false);
    } catch {
      setStillDown(true);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!unreachable) return undefined;
    const timer = setInterval(() => void check(), UNREACHABLE_RECHECK_MS);
    return () => clearInterval(timer);
  }, [unreachable, check]);

  if (!unreachable) return null;
  return (
    <View style={styles.root} accessibilityRole="alert" testID="server-unreachable">
      <IconCircle name={'cloud-offline-outline' as React.ComponentProps<typeof Ionicons>['name']} color={colors.accent} size={64} iconSize={30} />
      <AppText accessibilityRole="header" style={styles.title}>
        {UNREACHABLE_TITLE}
      </AppText>
      <AppText style={styles.body}>{UNREACHABLE_BODY}</AppText>
      <Button label={UNREACHABLE_RETRY_LABEL} onPress={() => void check()} loading={checking} style={styles.button} testID="server-unreachable-retry" />
      <AppText style={styles.note} testID="server-unreachable-note">
        {stillDown && !checking ? UNREACHABLE_STILL_DOWN : UNREACHABLE_AUTO_NOTE}
      </AppText>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: {
      ...StyleSheet.absoluteFillObject,
      zIndex: 1000,
      backgroundColor: colors.background,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.xl,
      gap: spacing.sm,
    },
    title: { fontSize: FS.title, fontWeight: '700', color: colors.textPrimary, textAlign: 'center', marginTop: spacing.md },
    body: { fontSize: FS.body, lineHeight: 22, color: colors.textSecondary, textAlign: 'center', maxWidth: 360 },
    button: { alignSelf: 'stretch', marginTop: spacing.md },
    note: { fontSize: FS.caption, color: colors.textTertiary, textAlign: 'center', marginTop: spacing.sm },
  });
}
