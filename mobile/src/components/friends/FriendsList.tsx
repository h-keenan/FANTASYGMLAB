import React, { useMemo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from '../AppText';
import PressableScale from '../PressableScale';
import SectionHeading from '../SectionHeading';
import { Icon } from '../Icon';
import { ListRow } from '../kit';
import { FriendCrest } from './FriendCrest';
import { useThemeMode } from '../../context/ThemeModeContext';
import { friendHandle, friendSubLine, type FriendPerson } from '../../lib/simFriends';
import { disabledOpacity, FS, radii, spacing, type ThemeColors } from '../../theme';

/** One person: crest, @username and their line, with whatever buttons the row has. Web twin: PersonRow in FriendsPage.tsx. */
export function PersonRow({ person, line, trailing, onPress, label, divider }: { person: FriendPerson; line?: string; trailing?: ReactNode; onPress?: () => void; label?: string; divider?: boolean }) {
  return (
    <ListRow
      avatar={<FriendCrest person={person} />}
      title={friendHandle(person.username)}
      subtitle={line ?? friendSubLine(person)}
      trailing={trailing}
      chevron={Boolean(onPress) && !trailing}
      onPress={onPress}
      accessibilityLabel={label}
      divider={divider}
    />
  );
}

export function SectionBlock({ title, count, children, testID }: { title: string; count?: string; children: ReactNode; testID?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.section} testID={testID} accessibilityLabel={title}>
      <SectionHeading title={title} right={count ? <AppText style={styles.count}>{count}</AppText> : undefined} />
      {children}
    </View>
  );
}

/** A round icon button (the X of a request, the share button of the find row). */
export function RoundIconButton({ name, label, onPress, disabled, testID }: { name: 'close' | 'share'; label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <PressableScale style={[styles.round, disabled && styles.disabled]} accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} testID={testID}>
      <Icon name={name} size="md" color={colors.textSecondary} />
    </PressableScale>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    section: { gap: spacing.sm },
    count: { fontSize: FS.bodySm, fontWeight: '800', color: colors.accent },
    round: { width: 44, height: 44, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.glassInputBorder, backgroundColor: colors.glassInput },
    disabled: { opacity: disabledOpacity },
  });
}
