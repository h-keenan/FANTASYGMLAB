import React from 'react';
import { KeyboardAvoidingView, Platform, View, type ViewProps } from 'react-native';

import { useKeyboardHeight } from '../lib/useKeyboardHeight';

/**
 * The one keyboard-aware container: a screen, card or sheet with a text field wraps its content in this, never in a bare
 * KeyboardAvoidingView (lib/keyboardAvoidGuard.test.ts).
 *
 * iOS: React Native's KeyboardAvoidingView in padding mode (unchanged). Android: that component is not enough, because with
 * edge-to-edge on the window is no longer resized for the keyboard (Expo SDK 54 always has it on) and the view then
 * sits under it. Here it pads its own bottom by the keyboard height React Native reports (lib/useKeyboardHeight.ts), so the
 * content rises above the keyboard and a bottom-aligned card or sheet follows it.
 */
export default function KeyboardAvoid({ children, style, ...rest }: ViewProps) {
  const keyboard = useKeyboardHeight(Platform.OS === 'android');
  if (Platform.OS === 'ios') {
    return (
      <KeyboardAvoidingView behavior="padding" style={style} {...rest}>
        {children}
      </KeyboardAvoidingView>
    );
  }
  return (
    <View style={[style, keyboard > 0 ? { paddingBottom: keyboard } : null]} {...rest}>
      {children}
    </View>
  );
}
