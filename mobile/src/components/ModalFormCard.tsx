import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import KeyboardAvoid from './KeyboardAvoid';
import PopupBackdrop from './PopupBackdrop';
import { SheetModal, SwipeDismissCard } from './SwipeDismissSheet';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, scrim, spacing, type ThemeColors, FS } from '../theme';

/**
 * The one centered form dialog (rename a league, add a league, create an
 * account): scrim backdrop, a swipe-down-to-dismiss card, and the shared
 * title / hint / Cancel + confirm rows. Replaces the per-screen
 * rename and guestUpgrade style copies in Home and More.
 */
export default function ModalFormCard({
  visible,
  onClose,
  handleOnly = false,
  dirty = false,
  onBack,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  /** Only the grab bar may drag (for cards with scrolling content). */
  handleOnly?: boolean;
  /**
   * The person has typed or changed something here. A tap outside closes the card like it closes a Sheet, except when this is true:
   * then it does nothing (swipe down, Back, the X and Cancel still close), so typed text is never thrown away by a stray tap.
   */
  dirty?: boolean;
  /** Android's Back button. A form with steps goes one step back here; without it the button closes the card like the X. */
  onBack?: () => void;
  children: React.ReactNode;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <SheetModal visible={visible} animationType="fade" transparent onRequestClose={onBack ?? onClose}>
      {/* A Modal is not resized for the keyboard: lift the card (a form here used to sit under it). */}
      <KeyboardAvoid style={styles.backdrop}>
        <PopupBackdrop onPress={onClose} enabled={!dirty} label="Close" />
        <SwipeDismissCard style={styles.card} onDismiss={onClose} handleOnly={handleOnly}>
          {children}
        </SwipeDismissCard>
      </KeyboardAvoid>
    </SheetModal>
  );
}

export function ModalFormTitle({ children }: { children: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return <AppText style={styles.title}>{children}</AppText>;
}

export function ModalFormHint({ children }: { children: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return <AppText style={styles.hint}>{children}</AppText>;
}

/** Cancel (ghost) + confirm (primary, spinner while `loading`) row. */
export function ModalFormActions({
  onCancel,
  cancelLabel = 'Cancel',
  cancelDisabled = false,
  confirmLabel,
  onConfirm,
  confirmDisabled = false,
  confirmLoading = false,
  confirmLoadingLabel,
}: {
  /** Omit when the card's header has an X (and steps have Back): a Cancel beside Back is two ways to leave. */
  onCancel?: () => void;
  cancelLabel?: string;
  cancelDisabled?: boolean;
  confirmLabel: string;
  onConfirm: () => void;
  confirmDisabled?: boolean;
  confirmLoading?: boolean;
  /** Words beside the spinner while it works (Button `loadingLabel`). */
  confirmLoadingLabel?: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.actions}>
      {onCancel ? <Button label={cancelLabel} variant="ghost" onPress={onCancel} disabled={cancelDisabled} /> : null}
      <Button label={confirmLabel} onPress={onConfirm} disabled={confirmDisabled} loading={confirmLoading} loadingLabel={confirmLoadingLabel} />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: scrim, justifyContent: 'center', padding: spacing.xl },
    card: {
      backgroundColor: colors.backgroundElevated,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.cardBorder,
      padding: spacing.lg,
    },
    title: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary, marginBottom: spacing.xs },
    hint: { fontSize: FS.label, color: colors.textSecondary, marginBottom: spacing.md, lineHeight: 18 },
    actions: {
      flexDirection: 'row',
      justifyContent: 'flex-end',
      gap: spacing.sm,
      marginTop: spacing.md,
    },
  });
}
