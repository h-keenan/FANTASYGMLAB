import React from 'react';
import { Pressable, StyleSheet } from 'react-native';

/**
 * The tap-outside layer of every pop-up (Sheet, ModalFormCard): a full-size press target BEHIND the card, drawn after the scrim. One
 * piece so the close behaviour is the same everywhere. `enabled={false}` keeps the layer (a tap never falls through to the page under
 * the pop-up) but closes nothing: a form with typed text does not throw it away on a stray tap.
 */
export default function PopupBackdrop({ onPress, label, enabled = true }: { onPress: () => void; label: string; enabled?: boolean }) {
  return <Pressable style={StyleSheet.absoluteFill} onPress={enabled ? onPress : undefined} accessibilityLabel={label} accessibilityRole="button" />;
}
