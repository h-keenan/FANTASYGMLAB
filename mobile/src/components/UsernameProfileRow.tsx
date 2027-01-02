import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import Surface from './GlassCard';
import { UsernamePopup } from './UsernamePopup';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import { useSettleSource } from '../lib/useSettle';
import { USERNAME_BUTTONS, USERNAME_COPY, nextChangeText, usernameLabel, type UsernameMe } from '../lib/simUsername';
import { fontWeights, spacing, type ThemeColors, FS } from '../theme';

/**
 * Your username on your profile: "@name" with Change, or "Pick a username" when you have none, in the same popup (button "Save"), and when it can
 * be changed next. Shows nothing at all while the feature is off or the service is down. Twin: web-next/src/components/UsernameProfileRow.tsx.
 */
export function UsernameProfileRow() {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [me, setMe] = useState<UsernameMe | null>(null);
  const [open, setOpen] = useState(false);
  const [answered, setAnswered] = useState(false);
  useSettleSource(answered);
  useEffect(() => {
    let live = true;
    api.getMyUsername().then(
      (m) => live && (setMe(m), setAnswered(true)),
      () => live && setAnswered(true),
    );
    return () => {
      live = false;
    };
  }, []);
  if (!me) return null;
  const name = me.hidden ? '' : me.username || '';
  const wait = nextChangeText(me);
  return (
    <Surface testID="username-row">
      <View style={styles.row}>
        <AppText style={styles.name} numberOfLines={1} testID="username-current">
          {name ? usernameLabel(name) : me.hidden ? USERNAME_COPY.hiddenNote : USERNAME_COPY.none}
        </AppText>
        <Button label={name ? USERNAME_COPY.profileChange : USERNAME_COPY.profilePick} variant="secondary" size="sm" disabled={Boolean(name) && me.can_change === false} onPress={() => setOpen(true)} />
      </View>
      {name && wait ? <AppText style={styles.note}>{wait}</AppText> : null}
      <UsernamePopup
        open={open}
        buttonLabel={USERNAME_BUTTONS.save}
        current={me}
        onDone={(saved, next) => {
          setOpen(false);
          if (saved && next) setMe(next);
        }}
      />
    </Surface>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
    name: { flex: 1, minWidth: 0, fontSize: FS.bodySm, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    note: { fontSize: FS.caption, color: colors.textSecondary },
  });
}
