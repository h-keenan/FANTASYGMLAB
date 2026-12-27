import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from '../AppText';
import Menu from '../Menu';
import PressableScale from '../PressableScale';
import { LargeTitle } from '../TitleKit';
import { useThemeMode } from '../../context/ThemeModeContext';
import { fontWeights, spacing, type ThemeColors, FS } from '../../theme';

export interface DeskHeaderLeague {
  id: string;
  name: string;
}

/**
 * The Desk's header: title, one summary line, Edit, and the league switch (twin of web's components/desk/DeskHeader.tsx). A
 * component of its own, apart from the content sections, so a visual header area can be placed here later without touching any
 * section. The switch sets the league Team, Trades and Players act on; it appears only with two or more leagues.
 */
export default function DeskHeader({
  title = 'The Desk',
  summary,
  onEdit,
  editLabel = 'Edit',
  leagues,
  currentLeagueId,
  onPickLeague,
}: {
  title?: string;
  summary?: string;
  onEdit?: () => void;
  /** The action's word: Edit on The Desk, Done on the Edit screen. */
  editLabel?: string;
  leagues?: readonly DeskHeaderLeague[];
  currentLeagueId?: string | null;
  onPickLeague?: (league: DeskHeaderLeague) => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const current = leagues?.find((l) => l.id === currentLeagueId) ?? leagues?.[0];
  const canSwitch = Boolean(leagues && leagues.length > 1 && onPickLeague && current);
  return (
    <View style={styles.head} testID="desk-header">
      <View style={styles.top}>
        <View style={styles.titleWrap}>
          <LargeTitle>{title}</LargeTitle>
          {summary ? <AppText style={styles.summary}>{summary}</AppText> : null}
        </View>
        {onEdit ? (
          <PressableScale onPress={onEdit} accessibilityRole="button" accessibilityLabel={editLabel === 'Edit' ? 'Edit your Desk' : editLabel} style={styles.edit} testID="desk-edit" hitSlop={8}>
            <AppText style={styles.editText}>{editLabel}</AppText>
          </PressableScale>
        ) : null}
      </View>
      {canSwitch && current && leagues ? (
        <Menu
          label="Switch league"
          testID="desk-league-switch"
          trigger={
            <View style={styles.switch}>
              <AppText style={styles.switchText}>{`Team, Trades and Players: ${current.name}`}</AppText>
            </View>
          }
          items={leagues.map((l) => ({ key: l.id, label: l.name, selected: l.id === current.id, onSelect: () => onPickLeague?.(l) }))}
        />
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    head: { gap: spacing.sm },
    top: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: spacing.md },
    titleWrap: { flex: 1, minWidth: 0 },
    summary: { fontSize: FS.bodyLg, lineHeight: 24, color: colors.textSecondary },
    edit: { minHeight: 44, justifyContent: 'center' },
    editText: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold, color: colors.accent },
    switch: { minHeight: 44, justifyContent: 'center' },
    switchText: { fontSize: FS.bodySm, color: colors.accent, fontWeight: fontWeights.semibold },
  });
}
