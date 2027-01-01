import { ModalSafeArea } from './ModalSafeArea';
import React, { createContext, useCallback, useContext, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import AppText from './AppText';
import FrostedBackdrop from './FrostedBackdrop';
import Button from './Button';
import { useThemeMode } from '../context/ThemeModeContext';
import { bannerHosts } from '../lib/simBannerHost';
import { popupHosts } from '../lib/popupHosts';
import { useSheetFocus } from '../lib/sheetFocus';
import { radii, scrim, spacing, type ThemeColors, FS } from '../theme';

/**
 * THE dialog (Apple dark look; twin of web-next's components/ui/ConfirmDialog.tsx). Replaces the system `Alert.alert` for
 * decisions: themed, a short title and message, and up to three buttons stacked (the cancel last, a destructive one red).
 * `const dialog = useDialog(); dialog.confirm({ title, message, actions })`. One dialog at a time; a newer one replaces the
 * current. Failures and confirmations that need no button go through `notify` (NoticeToast) instead.
 *
 * One native Modal at a time (lib/nestedLayers.ts): while a pop-up is open the dialog is a LAYER of that pop-up's Modal (above its
 * content, Android Back closes it first); it opens a Modal of its own only when no pop-up is shown.
 */
/** `keepOpen`: the button does its job (e.g. opens a store page) and the dialog stays, so the person can still decide. */
export type DialogAction = { text: string; style?: 'default' | 'cancel' | 'destructive'; onPress?: () => void; keepOpen?: boolean };
export type DialogOptions = { title: string; message?: string; actions: DialogAction[] };
type Dialog = { confirm: (options: DialogOptions) => void };

const DialogContext = createContext<Dialog | null>(null);

export function DialogProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<DialogOptions | null>(null);
  const close = useCallback(() => setCurrent(null), []);
  const api = useMemo<Dialog>(() => ({ confirm: (options) => setCurrent(options) }), []);
  return (
    <DialogContext.Provider value={api}>
      {children}
      <DialogView options={current} onClose={close} />
    </DialogContext.Provider>
  );
}

/** Outside the provider (tests, stories) a call is a no-op rather than a crash. */
export function useDialog(): Dialog {
  return useContext(DialogContext) ?? { confirm: () => {} };
}

function DialogView({ options, onClose }: { options: DialogOptions | null; onClose: () => void }) {
  const { colors } = useThemeMode();
  const { height } = useWindowDimensions();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const layerId = useId();
  const topPopup = useSyncExternalStore(bannerHosts.subscribe, bannerHosts.top, () => null);
  const host = topPopup !== null ? popupHosts.get(topPopup) ?? null : null;
  const cancel = options?.actions.find((a) => a.style === 'cancel');
  const dismiss = () => {
    if (!options) return;
    if (cancel) {
      if (!cancel.keepOpen) onClose();
      cancel.onPress?.();
    } else onClose();
  };
  const body = options ? (
    <View style={styles.backdrop}>
      <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessibilityLabel="Close" accessibilityRole="button" />
      <DialogCard options={options} height={height} onClose={onClose} onEscape={dismiss} styles={styles} />
    </View>
  ) : null;
  const hosted = options !== null && host !== null;
  useLayoutEffect(() => {
    if (!hosted || !host) return;
    host.set({
      id: layerId,
      node: body,
      close: dismiss,
    });
  });
  useLayoutEffect(() => {
    if (!hosted || !host) return;
    return () => host.remove(layerId);
  }, [hosted, host, layerId]);
  if (!options || hosted) return null;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={dismiss} statusBarTranslucent>
      <ModalSafeArea>{body}</ModalSafeArea>
    </Modal>
  );
}

function DialogCard({ options, height, onClose, onEscape, styles }: { options: DialogOptions; height: number; onClose: () => void; onEscape: () => void; styles: ReturnType<typeof createStyles> }) {
  // Focus goes to the title when the dialog opens and back to the control that opened it on close (lib/sheetFocus.ts).
  const titleRef = useRef<Text>(null);
  useSheetFocus(titleRef);
  const cancel = options.actions.find((a) => a.style === 'cancel');
  const others = options.actions.filter((a) => a.style !== 'cancel');
  const run = (a: DialogAction) => {
    if (!a.keepOpen) onClose();
    a.onPress?.();
  };
  // A decision with a destructive button: the safe buttons are not louder than each other, and the cyan primary look is not used
  // for a side action that would outrank Cancel.
  const hasDestructive = others.some((a) => a.style === 'destructive');
  return (
    <View style={styles.card} accessibilityViewIsModal accessibilityRole="alert" onAccessibilityEscape={onEscape} testID="dialog">
      <FrostedBackdrop radius={radii.lg} />
      <AppText ref={titleRef} style={styles.title}>{options.title}</AppText>
      {/* A long message (or a big text size) scrolls inside the card, so the buttons below are always reachable. */}
      {options.message ? (
        <ScrollView style={{ maxHeight: Math.round(height * 0.45), flexGrow: 0 }} showsVerticalScrollIndicator>
          <AppText style={styles.message}>{options.message}</AppText>
        </ScrollView>
      ) : null}
      <View style={styles.actions}>
        {others.map((a) => (
          <Button key={a.text} label={a.text} variant={a.style === 'destructive' ? 'danger' : hasDestructive ? 'secondary' : 'primary'} onPress={() => run(a)} />
        ))}
        {cancel ? <Button label={cancel.text} variant="secondary" onPress={() => run(cancel)} /> : null}
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: scrim, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
    card: { width: '100%', maxWidth: 360, backgroundColor: 'transparent', overflow: 'hidden', borderRadius: radii.lg, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: colors.glassBorder, padding: spacing.lg, gap: spacing.sm },
    title: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary, textAlign: 'center' },
    message: { fontSize: FS.bodySm, color: colors.textSecondary, textAlign: 'center' },
    actions: { gap: spacing.sm, marginTop: spacing.sm },
  });
}
