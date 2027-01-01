import React from 'react';
import { Pressable, StyleSheet, type PressableProps } from 'react-native';

/**
 * The tap-outside layer of every pop-up (Sheet, ModalFormCard): a full-size press target BEHIND the card, drawn after the scrim. One
 * piece so the close behaviour is the same everywhere. `enabled={false}` keeps the layer (a tap never falls through to the page under
 * the pop-up) but closes nothing: a form with typed text does not throw it away on a stray tap.
 */
export default function PopupBackdrop({ onPress, label, enabled = true }: { onPress: () => void; label: string; enabled?: boolean }) {
  return <Pressable style={StyleSheet.absoluteFill} onPress={enabled ? onPress : undefined} accessibilityLabel={label} accessibilityRole="button" />;
}

/**
 * The tap-outside wrapper of a hand-built pop-up whose card is a CHILD of the backdrop (the older pop-ups: share previews, Sim sheets,
 * the matchup planner). A Pressable is an accessibility element, and on iOS an accessible parent hides everything inside it, so the
 * card's tabs and actions and its X could not be focused. This one is never an accessibility element; a tap outside the card still
 * closes, and the pop-up's own Close button is the way for a screen reader. New pop-ups use `Sheet` (PopupBackdrop as a sibling).
 */
export function TapOutside(props: Omit<PressableProps, 'accessible'>) {
  return <Pressable {...props} accessible={false} />;
}
