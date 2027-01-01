import React from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import SegmentedControl from './SegmentedControl';
import { useThemeMode } from '../context/ThemeModeContext';
import { pickedKey, segmentOptions, withPick, type SettingPicks, type SettingRow } from '../lib/leagueSettingsCheck';
import { FS, fontWeights, spacing } from '../theme';

/**
 * The league settings questions: one plain question and one segmented choice each. Nothing is chosen until the person (or the
 * server's own read) says so. Used by the import step and the one-time Today card; twin of web's SettingsQuestions.
 */
export default function SettingsQuestions({
  rows,
  picks,
  onChange,
  disabled = false,
  compact = false,
}: {
  rows: SettingRow[];
  picks: SettingPicks;
  onChange: (next: SettingPicks) => void;
  disabled?: boolean;
  /** Question and choices only, without the explanations (the Today card, where the page is what people came for). */
  compact?: boolean;
}) {
  const { colors } = useThemeMode();
  return (
    <View style={styles.list} testID="settings-questions">
      {rows.map((row) => {
        const question = row.question?.trim() || row.label;
        return (
          <View key={row.key} style={styles.item}>
            <AppText style={{ fontSize: FS.bodySm, fontWeight: fontWeights.bold, color: colors.textPrimary }}>{question}</AppText>
            {row.help && !compact ? <AppText style={{ fontSize: FS.caption, color: colors.textTertiary }}>{row.help}</AppText> : null}
            <SegmentedControl
              radio
              accessibilityLabel={question}
              testID={`settings-question-${row.key}`}
              options={segmentOptions(row)}
              active={pickedKey(row, picks)}
              onChange={(key) => {
                if (!disabled) onChange(withPick(picks, row, key));
              }}
            />
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: spacing.lg },
  item: { gap: spacing.xs },
});
