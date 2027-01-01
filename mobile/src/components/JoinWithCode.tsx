import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import Input from './Input';
import { Surface } from './kit';
import { useThemeMode } from '../context/ThemeModeContext';
import { JOIN_LEAGUE_COPY, lobbyCodeReady, lobbyNormalizeCode } from '../lib/simLobby';
import { FS, spacing } from '../theme';

/** THE box for a friend's league code. Every page that takes a code uses it (app twin of web components/JoinWithCode.tsx). */
export default function JoinWithCode({ onFind }: { onFind: (code: string) => void }) {
  const { colors } = useThemeMode();
  const [code, setCode] = useState('');
  const find = () => {
    if (lobbyCodeReady(code)) onFind(lobbyNormalizeCode(code));
  };
  return (
    <Surface open>
      <View style={styles.stack}>
        <AppText style={[styles.label, { color: colors.textSecondary }]}>{JOIN_LEAGUE_COPY.codeLabel}</AppText>
        <Input value={code} maxLength={12} autoCapitalize="characters" autoCorrect={false} placeholder="K7QX2M" accessibilityLabel="League code" returnKeyType="go" onSubmitEditing={find} onChangeText={(t) => setCode(lobbyNormalizeCode(t))} />
        <Button label={JOIN_LEAGUE_COPY.find} variant="secondary" disabled={!lobbyCodeReady(code)} onPress={find} />
      </View>
    </Surface>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md },
  label: { fontSize: FS.caption, fontWeight: '600' },
});
