import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from './AppText';
import Button from './Button';
import GlassCard from './GlassCard';
import { api, type PushCategory } from '../lib/api';
import {
  claimKeepPrompt,
  keepPromptStorageKey,
  keepPromptTitle,
  KEEP_PROMPT_KEEP_LABEL,
  KEEP_PROMPT_OFF_FAILED,
  KEEP_PROMPT_OFF_LABEL,
} from '../lib/pushKeepPrompt';
import { subscribePushTapCategory } from '../lib/pushKeepPromptStore';
import { useThemeMode } from '../context/ThemeModeContext';
import { spacing, FS, type ThemeColors } from '../theme';

async function readShownDay(prefKey: PushCategory): Promise<string | null> {
  return AsyncStorage.getItem(keepPromptStorageKey(prefKey));
}

async function writeShownDay(prefKey: PushCategory, day: string): Promise<void> {
  await AsyncStorage.setItem(keepPromptStorageKey(prefKey), day);
}

/**
 * "Keep getting injury alerts?" on the screen a push tap opened. Mounted once at the root (RootNavigator, next to
 * TradeOutcomePrompt). At most once per alert type per day on this device, never for a type that is already off;
 * "Turn off" flips the same per-category preference the More screen toggles use. Twin of web's PushKeepPrompt.
 */
export default function PushKeepPrompt() {
  const { colors } = useThemeMode();
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [prefKey, setPrefKey] = useState<PushCategory | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(
    () =>
      subscribePushTapCategory((category) => {
        void claimKeepPrompt({
          category,
          now: new Date(),
          loadCategories: () => api.getPushPreferences().then((result) => result.categories),
          readShownDay,
          writeShownDay,
        }).then((key) => {
          if (key) {
            setFailed(false);
            setPrefKey(key);
          }
        });
      }),
    [],
  );

  if (!prefKey) return null;

  const turnOff = () => {
    api
      .updatePushPreference(prefKey, false)
      .then(() => setPrefKey(null))
      .catch(() => setFailed(true));
  };

  return (
    <View pointerEvents="box-none" style={[styles.slot, { top: insets.top + spacing.sm }]}>
      <GlassCard padding="md" testID="push-keep-prompt">
        <AppText style={styles.title}>{keepPromptTitle(prefKey)}</AppText>
        {failed ? <AppText style={styles.error}>{KEEP_PROMPT_OFF_FAILED}</AppText> : null}
        <View style={styles.row}>
          <Button label={KEEP_PROMPT_KEEP_LABEL} size="sm" onPress={() => setPrefKey(null)} />
          <Button label={KEEP_PROMPT_OFF_LABEL} size="sm" variant="secondary" onPress={turnOff} />
        </View>
      </GlassCard>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    slot: { position: 'absolute', left: spacing.lg, right: spacing.lg, zIndex: 50 },
    title: { color: colors.textPrimary, fontSize: FS.body, fontWeight: '700' },
    error: { color: colors.textTertiary, fontSize: FS.bodySm, marginTop: spacing.xs },
    row: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  });
}
