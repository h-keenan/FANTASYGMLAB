import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, type StyleProp, type TextInputProps, type TextStyle } from 'react-native';

import AppText from './AppText';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * The one text input: web `.glass-input` fill + rim, `radii.input` (web control radius), 44pt minimum
 * height and the theme placeholder color. `invalid` swaps the border to the
 * danger lane. Mirrors web-next's components/Input.tsx.
 */
export default function Input({
  invalid = false,
  style,
  ...rest
}: TextInputProps & { invalid?: boolean; style?: StyleProp<TextStyle>; ref?: React.Ref<TextInput> }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <TextInput
      placeholderTextColor={colors.textTertiary}
      // The name stays after typing: a placeholder is gone once there is text, and Voice Control needs a name to say ("Tap Sleeper username").
      accessibilityLabel={rest.placeholder}
      {...rest}
      style={[styles.input, invalid && styles.invalid, style]}
    />
  );
}

/** A password field with Show / Hide, so a typo is seen before it is sent (web twin: PasswordInput in components/Input.tsx). */
export function PasswordInput({ style, ...rest }: Omit<React.ComponentProps<typeof Input>, 'secureTextEntry'>) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [shown, setShown] = useState(false);
  return (
    <View>
      <Input {...rest} secureTextEntry={!shown} autoCapitalize="none" autoCorrect={false} style={[style, styles.withToggle]} />
      <Pressable style={styles.toggle} onPress={() => setShown((now) => !now)} accessibilityRole="button" accessibilityLabel={shown ? 'Hide password' : 'Show password'}>
        <AppText style={styles.toggleText}>{shown ? 'Hide' : 'Show'}</AppText>
      </Pressable>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    input: {
      minHeight: 44,
      borderWidth: 1,
      borderColor: colors.glassInputBorder,
      borderRadius: radii.input,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      fontSize: FS.titleSm,
      backgroundColor: colors.glassInput,
      color: colors.textPrimary,
    },
    withToggle: { paddingRight: spacing.xxl * 2 },
    toggle: { position: 'absolute', right: 0, top: 0, bottom: 0, minWidth: 64, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    toggleText: { color: colors.accent, fontSize: FS.bodySm, fontWeight: '600' },
    invalid: { borderColor: colors.danger },
  });
}
