import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import AppText from '../AppText';
import PressableScale from '../PressableScale';
import Tag from '../Tag';
import { Surface } from '../kit';
import { FriendGlyph } from './FriendGlyph';
import { useFriendsCount } from './useFriends';
import { useThemeMode } from '../../context/ThemeModeContext';
import { friendsCountLabel, friendsIconLabel, FRIENDS_TITLE } from '../../lib/simFriends';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { FS, radii, spacing, type ThemeColors } from '../../theme';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/** The people icon at the top of Fantasy Sim, with the count of what waits (requests plus league invites). Nothing at all while friends are off. */
export function FriendsIcon() {
  const { status, count } = useFriendsCount();
  const navigation = useNavigation<Nav>();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (status !== 'on') return null;
  const label = friendsCountLabel(count);
  return (
    <PressableScale style={styles.icon} accessibilityRole="button" accessibilityLabel={friendsIconLabel(count)} onPress={() => navigation.navigate('Friends')} testID="friends-icon">
      <FriendGlyph name="people" size={24} color={colors.textPrimary} />
      {label ? (
        <View style={styles.badge} testID="friends-count" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <AppText style={styles.badgeText}>{label}</AppText>
        </View>
      ) : null}
    </PressableScale>
  );
}

/** The Friends row on the profile. Nothing while friends are off. */
export function FriendsProfileRow() {
  const { status, count } = useFriendsCount();
  const navigation = useNavigation<Nav>();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (status !== 'on') return null;
  return (
    <Surface padding="md" testID="friends-row">
      <PressableScale style={styles.row} accessibilityRole="button" accessibilityLabel={friendsIconLabel(count)} onPress={() => navigation.navigate('Friends')}>
        <FriendGlyph name="people" size={22} color={colors.textPrimary} />
        <AppText style={styles.rowText}>{FRIENDS_TITLE}</AppText>
        {count > 0 ? <Tag label={String(count)} tone="accent" count /> : null}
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
