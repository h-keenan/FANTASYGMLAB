import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import PressableScale from './PressableScale';
import { Ionicons } from '@expo/vector-icons';

import AppText from './AppText';
import Button from './Button';
import { Sheet } from './Sheet';
import { useThemeMode } from '../context/ThemeModeContext';
import {
  DEFAULT_ERROR_TEXT,
  confirmAnnouncement,
  reduceConfirm,
  revertMs,
  splitConfirmPrompt,
  type ConfirmMode,
} from '../lib/confirmInPlace';
import { disabledOpacity, radii, spacing, type ThemeColors, FS } from '../theme';

export type ConfirmInPlaceProps = {
  /** 'button' = text button, 'icon' = icon-only (trash), 'row' = a full-width row action. */
  variant?: 'button' | 'icon' | 'row';
  /** Trigger text (button / row) or accessible name (icon). */
  label: string;
  /** Accessible name for the idle trigger when the visible text is shorter ("Remove" vs "Remove Team 3"). */
  ariaLabel?: string;
  /**
   * 'tap-again': the control keeps its footprint, its label becomes "Tap again to confirm", reverts
   * after 4 s. 'ask': the control is replaced, in place, by "<prompt> [Confirm] [Keep]".
   * Default: tap-again for 'button', ask for 'icon' and 'row'.
   * 'sheet': for a big, permanent action. A bottom pop-up on the shared Sheet: the prompt's question is the title, the rest of the
   * prompt is the one sentence of consequence, then a full-width destructive button and a full-width quiet Keep button. Inside another
   * Sheet it is a layer of that Sheet's Modal (lib/nestedLayers.ts), so it works from a pop-up without a second native Modal.
   */
  mode?: ConfirmMode;
  prompt?: string;
  confirmLabel?: string;
  keepLabel?: string;
  /** Sheet mode only: extra content between the sentence and the buttons (notes, a link). */
  details?: ReactNode;
  /** Runs on the confirming tap. Throw, reject or return false to show the error state. */
  onConfirm: () => void | boolean | Promise<void | boolean>;
  errorText?: string;
  disabled?: boolean;
  buttonVariant?: 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md';
  /** Custom glyph for the icon variant (default: trash). */
  icon?: ReactNode;
  /**
   * The row's own content, shown to the left of the trigger. In 'ask' mode the panel replaces the
   * WHOLE row (content and trigger) at the height the row had, so a list never jumps. React Native
   * cannot paint over siblings, which is why the row is handed in rather than covered
   * (web-next uses `overlay="parent"` for the same effect).
   */
  rowContent?: ReactNode;
  /**
   * Replace the whole idle trigger with the caller's own control, for a destructive action that lives inside something else (a row
   * menu's Delete item). The caller gets `arm`, which opens the same confirm step; the panel, busy and error behaviour are unchanged.
   */
  renderTrigger?: (arm: () => void) => ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
};

/**
 * Twin of web-next's components/ui/ConfirmInPlace.tsx. A destructive control
 * that confirms where it stands: first tap morphs it in place, the second
 * acts. State machine and copy: lib/confirmInPlace.ts.
 *
 * a11y: the polite announcement goes through AccessibilityInfo; the trigger
 * reports `expanded`; the destructive button is never first in reading order
 * (Keep comes first); there is no motion to reduce (changes are instant).
 */
export default function ConfirmInPlace({
  variant = 'button',
  label,
  ariaLabel,
  mode,
  prompt = 'Are you sure?',
  confirmLabel,
  keepLabel = 'Keep',
  details,
  onConfirm,
  errorText = DEFAULT_ERROR_TEXT,
  disabled = false,
  buttonVariant = 'secondary',
  size = 'md',
  icon,
  rowContent,
  renderTrigger,
  style,
  testID,
}: ConfirmInPlaceProps) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const resolvedMode: ConfirmMode = variant === 'icon' ? (mode === 'sheet' ? 'sheet' : 'ask') : (mode ?? (variant === 'button' ? 'tap-again' : 'ask'));
  const sheetMode = resolvedMode === 'sheet';
  // A second tap in the same frame must not run the action twice.
  const inFlight = useRef(false);
  const [phase, dispatch] = useReducer(reduceConfirm, 'idle');
  const [rowHeight, setRowHeight] = useState<number | null>(null);
  const confirmText = confirmLabel ?? label;

  // Announce each phase change once.
  useEffect(() => {
    // A sheet announces itself as a pop-up, so only "Working" and errors are spoken on top of it.
    const text = sheetMode && phase === 'armed' ? '' : confirmAnnouncement(phase, resolvedMode, { label, prompt, confirmLabel: confirmText, keepLabel, errorText });
    if (text) AccessibilityInfo.announceForAccessibility(text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, resolvedMode]);

  // Auto-revert while armed (never mid-request or while showing an error).
  useEffect(() => {
    if (phase !== 'armed' || sheetMode) return;
    const timer = setTimeout(() => dispatch('timeout'), revertMs(resolvedMode));
    return () => clearTimeout(timer);
  }, [phase, resolvedMode, sheetMode]);

  const run = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    dispatch('confirm');
    try {
      const result = await onConfirm();
      dispatch(result === false ? 'failed' : 'succeeded');
    } catch {
      dispatch('failed');
    } finally {
      inFlight.current = false;
    }
  }, [onConfirm]);

  const onTrigger = () => {
    if (phase === 'idle') dispatch('arm');
    else if (resolvedMode === 'tap-again' && phase === 'armed') void run();
  };

  const busy = phase === 'busy';
  const showPanel = !sheetMode && ((resolvedMode === 'ask' && phase !== 'idle') || phase === 'error');
  const sheetOpen = sheetMode && phase !== 'idle';
  const sheetCopy = splitConfirmPrompt(prompt);
  const armedTapAgain = resolvedMode === 'tap-again' && phase === 'armed';

  const defaultTrigger =
    variant === 'icon' ? (
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: disabled || busy, expanded: showPanel || sheetOpen }}
        disabled={disabled || busy}
        onPress={onTrigger}
        style={[styles.icon, (disabled || busy) && styles.dim]}
        testID={testID ? `${testID}-trigger` : undefined}
      >
        {icon ?? <Ionicons name="trash-outline" size={18} color={colors.danger} />}
      </PressableScale>
    ) : resolvedMode === 'tap-again' ? (
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={armedTapAgain ? `Tap again to confirm: ${label}` : (ariaLabel ?? label)}
        accessibilityState={{ disabled: disabled || busy, busy, expanded: armedTapAgain }}
        disabled={disabled || busy}
        onPress={onTrigger}
        style={[
          styles.tapAgain,
          size === 'sm' && styles.tapAgainSm,
          buttonVariant === 'secondary' && styles.tapAgainSecondary,
          buttonVariant === 'ghost' && styles.tapAgainGhost,
          armedTapAgain && styles.tapAgainArmed,
          variant === 'row' && styles.fill,
          (disabled || busy) && styles.dim,
        ]}
        testID={testID ? `${testID}-trigger` : undefined}
      >
        {/* Invisible copy of the longer label holds the width, so arming never resizes the button. */}
        <AppText style={[styles.tapAgainText, styles.sizer]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {label.length > 'Tap again to confirm'.length ? label : 'Tap again to confirm'}
        </AppText>
        <AppText
          style={[styles.tapAgainText, styles.tapAgainVisible, { color: armedTapAgain ? colors.danger : buttonVariant === 'secondary' ? colors.textPrimary : buttonVariant === 'ghost' ? colors.accent : colors.danger }]}
          numberOfLines={1}
        >
          {armedTapAgain ? 'Tap again to confirm' : label}
        </AppText>
      </PressableScale>
    ) : (
      <Button label={label} variant={buttonVariant} size={size} disabled={disabled} onPress={onTrigger} accessibilityLabel={ariaLabel} />
    );

  const trigger = renderTrigger ? renderTrigger(() => dispatch('arm')) : defaultTrigger;

  const panel = (
    <View style={[styles.panel, rowHeight ? { height: rowHeight } : null]} accessibilityLiveRegion={phase === 'error' ? 'assertive' : 'polite'} testID={testID ? `${testID}-panel` : undefined}>
      <AppText style={styles.panelText} numberOfLines={2} accessibilityRole="alert">
        {phase === 'error' ? errorText : prompt}
      </AppText>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel={phase === 'error' ? 'Cancel' : keepLabel}
        disabled={busy}
        onPress={() => dispatch('cancel')}
        style={[styles.keep, busy && styles.dim]}
      >
        <AppText style={styles.keepText}>{phase === 'error' ? 'Cancel' : keepLabel}</AppText>
      </PressableScale>
      <Button label={phase === 'error' ? 'Try again' : confirmText} variant="danger" size="sm" loading={busy} onPress={() => void run()} />
    </View>
  );

  const onLayout = (event: LayoutChangeEvent) => {
    if (!showPanel) setRowHeight(event.nativeEvent.layout.height);
  };

  // A big, permanent action asks in a bottom pop-up on the shared Sheet (a layer of the host Modal when opened from inside one).
  const sheet = sheetMode ? (
    <Sheet
      open={sheetOpen}
      onClose={() => {
        if (phase !== 'busy') dispatch('cancel');
      }}
      title={sheetCopy.title}
      description={sheetCopy.body || undefined}
      size="sm"
      testID={testID ? `${testID}-sheet` : 'confirm-sheet'}
    >
      {details}
      {phase === 'error' ? (
        <AppText style={styles.sheetError} accessibilityRole="alert">
          {errorText}
        </AppText>
      ) : null}
      <View style={styles.sheetActions}>
        <Button label={phase === 'error' ? 'Try again' : confirmText} variant="danger" loading={busy} onPress={() => void run()} testID={testID ? `${testID}-confirm` : undefined} />
        <Button label={phase === 'error' ? 'Cancel' : keepLabel} variant="secondary" disabled={busy} onPress={() => dispatch('cancel')} testID={testID ? `${testID}-keep` : undefined} />
      </View>
    </Sheet>
  ) : null;

  if (rowContent) {
    return (
      <View style={style} testID={testID}>
        {sheet}
        {showPanel ? (
          panel
        ) : (
          <View style={styles.row} onLayout={onLayout}>
            <View style={styles.rowContent}>{rowContent}</View>
            {trigger}
          </View>
        )}
      </View>
    );
  }

  return (
    <View style={style} testID={testID} onLayout={onLayout}>
      {sheet}
      {showPanel ? panel : trigger}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.sm },
    rowContent: { flex: 1, minWidth: 0 },
    icon: {
      minWidth: 44,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.danger,
    },
    tapAgain: {
      minHeight: 44,
      paddingHorizontal: spacing.lg,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.danger,
      alignSelf: 'flex-start',
    },
    tapAgainSm: { paddingHorizontal: spacing.md },
    tapAgainSecondary: { borderColor: colors.borderStrong },
    tapAgainGhost: { borderColor: 'transparent' },
    tapAgainArmed: { borderColor: colors.danger, backgroundColor: colors.dangerMuted },
    fill: { alignSelf: 'stretch' },
    tapAgainText: { fontSize: FS.bodySm, fontWeight: '700' },
    sizer: { opacity: 0 },
    tapAgainVisible: { position: 'absolute', left: 0, right: 0, textAlign: 'center' },
    panel: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingLeft: spacing.md,
      paddingRight: spacing.sm,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.danger,
      backgroundColor: colors.dangerMuted,
    },
    panelText: { flex: 1, minWidth: 0, fontSize: FS.label, fontWeight: '700', color: colors.textPrimary },
    keep: { minHeight: 44, paddingHorizontal: spacing.sm, alignItems: 'center', justifyContent: 'center' },
    keepText: { fontSize: FS.label, fontWeight: '800', color: colors.textSecondary },
    dim: { opacity: disabledOpacity },
    sheetActions: { gap: spacing.sm, marginTop: spacing.sm },
    sheetError: { fontSize: FS.body, color: colors.textPrimary },
  });
}
