import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import AppText from '../AppText';
import PressableScale from '../PressableScale';
import { FriendGlyph } from './FriendGlyph';
import { useFriendsCount } from './useFriends';
import { useThemeMode } from '../../context/ThemeModeContext';
import { socialPlaceParams, type Place } from '../../lib/headerPlace';
import { socialBadgeLabel, socialIconLabel } from '../../lib/simSocial';
import type { RootStackParamList } from '../../navigation/RootNavigator';
import { FS, radii, spacing, type ThemeColors } from '../../theme';

type Nav = NativeStackNavigationProp<RootStackParamList>;

/**
 * The people icon in the header, left of search, on every page that shows header actions: ONE count badge (friend requests, league invites
 * and unread chat). Opens Social; with only chat waiting it opens on Chats. Nothing at all while friends is off. Web twin:
 * web-next/src/components/friends/SocialIcon.tsx.
 */
export function SocialIcon({ place }: { place: Place | null }) {
  const { status, count, total } = useFriendsCount();
  const navigation = useNavigation<Nav>();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (status !== 'on') return null;
  const label = socialBadgeLabel(total);
  return (
    <PressableScale
      style={styles.button}
      accessibilityRole="button"
      accessibilityLabel={socialIconLabel(total)}
      testID="social-icon"
      onPress={() => navigation.navigate('Friends', { tab: count > 0 || total === 0 ? 'friends' : 'chats', ...socialPlaceParams(place) })}
    >
      <FriendGlyph name="people" size={20} color={colors.textPrimary} />
      {label ? (
        <View style={styles.badge} testID="social-count" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <AppText style={styles.badgeText} maxFontSizeMultiplier={1}>{label}</AppText>
        </View>
      ) : null}
    </PressableScale>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    button: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill },
    badge: { position: 'absolute', top: 3, right: 3, minWidth: spacing.xl, height: spacing.xl, paddingHorizontal: spacing.xs, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
    badgeText: { fontSize: FS.caption, lineHeight: 14, fontWeight: '800', color: colors.onAccent, fontVariant: ['tabular-nums'] },
  });
}
