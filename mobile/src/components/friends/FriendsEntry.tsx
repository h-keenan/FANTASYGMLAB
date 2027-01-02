import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import AppText from '../AppText';
import PressableScale from '../PressableScale';
import Tag from '../Tag';
import { Surface } from '../kit';
import { FriendGlyph } from './FriendGlyph';
import { useFriendsCount } from './useFriends';
import { useThemeMode } from '../../context/ThemeModeContext';
import { useSettleSource } from '../../lib/useSettle';
import { SOCIAL_TITLE, socialIconLabel } from '../../lib/simSocial';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { FS, radii, spacing, type ThemeColors } from '../../theme';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/** The Social row on the profile. Nothing while friends are off. */
export function FriendsProfileRow() {
  const { status, total } = useFriendsCount();
  // The screen waits for this row (on, off or failed all count as an answer) so it never pushes the rows below it down when it lands.
  useSettleSource(status !== 'pending');
  const navigation = useNavigation<Nav>();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (status !== 'on') return null;
  return (
    <Surface padding="md" testID="friends-row">
      <PressableScale style={styles.row} accessibilityRole="button" accessibilityLabel={socialIconLabel(total)} onPress={() => navigation.navigate('Friends')}>
        <FriendGlyph name="people" size={22} color={colors.textPrimary} />
        <AppText style={styles.rowText}>{SOCIAL_TITLE}</AppText>
        {total > 0 ? <Tag label={String(total)} tone="accent" count /> : null}
      </PressableScale>
    </Surface>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    icon: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    badge: { position: 'absolute', top: 2, right: 0, minWidth: spacing.xl, height: spacing.xl, paddingHorizontal: spacing.xs, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
    badgeText: { fontSize: FS.caption, fontWeight: '800', color: colors.onAccent, fontVariant: ['tabular-nums'] },
    row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    rowText: { flex: 1, fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
  });
}
