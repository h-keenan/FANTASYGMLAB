import React, { useMemo, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from './AppText';
import { useThemeMode } from '../context/ThemeModeContext';
import { useKeyboardHeight } from '../lib/useKeyboardHeight';
import { FS, fontWeights, spacing, type ThemeColors } from '../theme';

/**
 * The one floating footer: the main button over a soft fade, pinned to the bottom of its (relative) parent. Safe-area aware, lifts above
 * the keyboard, and sits `lift` above a bottom bar when the page has one. It reports its height (`onHeight`) so the content above can
 * pad by that much and the last row is never covered. Use it only where a page has ONE main action: the player pop-up, the welcome
 * steps, the friends league lobby. `note` is the small line above the button (tone "ok" = green), `below` the one under it.
 * Twin: web-next/src/components/ui/FloatingFooter.tsx.
 */
export default function FloatingFooter({
  children,
  note,
  noteTone,
  below,
  lift = 0,
  fade,
  onHeight,
}: {
  children: ReactNode;
  note?: string | null;
  noteTone?: 'ok';
  below?: string | null;
  lift?: number;
  /** The colour the content fades into (the sheet or page background). */
  fade?: string;
  onHeight?: (height: number) => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardHeight();
  const base = fade ?? colors.background;
  const onLayout = (e: LayoutChangeEvent) => onHeight?.(e.nativeEvent.layout.height);
  return (
    <View style={[styles.wrap, { bottom: keyboard > 0 ? keyboard : lift }]} pointerEvents="box-none" onLayout={onLayout}>
      <LinearGradient colors={['transparent', base]} locations={[0, 0.46]} style={[StyleSheet.absoluteFill, { bottom: keyboard > 0 ? 0 : -lift }]} pointerEvents="none" />
      <View style={[styles.body, { paddingBottom: keyboard > 0 || lift > 0 ? spacing.lg : spacing.lg + insets.bottom }]}>
        {note ? <AppText style={[styles.note, noteTone === 'ok' && styles.ok]}>{note}</AppText> : null}
        {children}
        {below ? <AppText style={styles.note}>{below}</AppText> : null}
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { position: 'absolute', left: 0, right: 0 },
    body: { paddingTop: spacing.xxl + spacing.lg, paddingHorizontal: spacing.lg, gap: spacing.sm },
    note: { textAlign: 'center', fontSize: FS.bodySm, fontWeight: fontWeights.semibold, color: colors.textSecondary },
    ok: { color: colors.successText },
  });
}
