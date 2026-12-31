import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import { Icon } from './Icon';
import PickerSheet from './PickerSheet';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { BIRTH_MONTH_LABEL, BIRTH_NOTE, BIRTH_TITLE, BIRTH_YEAR_LABEL, birthMonthOptions, birthYearOptions, type BirthPick } from '../lib/simBirth';
import { FS, radii, spacing, type ThemeColors } from '../theme';

/**
 * The "When were you born?" step: month and year, nothing else. One shared piece for league chat and real NFL leagues (web twin:
 * web-next/src/components/SimBirthFields.tsx). It asks neutrally, keeps the pick only in the parent's state, and never logs it.
 */
export function SimBirthFields({ value, onChange, invalid = false }: { value: BirthPick; onChange: (next: BirthPick) => void; invalid?: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [picking, setPicking] = useState<'month' | 'year' | null>(null);
  const [now] = useState(() => Date.now());
  const months = useMemo(() => birthMonthOptions().map((o) => ({ value: String(o.value), label: o.label })), []);
  const years = useMemo(() => birthYearOptions(now).map((o) => ({ value: String(o.value), label: o.label })), [now]);
  const monthLabel = months.find((o) => o.value === String(value.month))?.label ?? '';
  const yearLabel = value.year ? String(value.year) : '';
  return (
    <View style={styles.wrap} testID="birth-fields">
      <AppText style={styles.title}>{BIRTH_TITLE}</AppText>
      <AppText style={styles.note}>{BIRTH_NOTE}</AppText>
      <View style={styles.row}>
        <PressableScale style={[styles.field, invalid && styles.invalid]} accessibilityRole="button" accessibilityLabel={`${BIRTH_MONTH_LABEL}${monthLabel ? `, ${monthLabel}` : ''}`} onPress={() => setPicking('month')} testID="birth-month">
          <AppText style={[styles.fieldText, !monthLabel && styles.placeholder]}>{monthLabel || BIRTH_MONTH_LABEL}</AppText>
          <Icon name="chevron-down" size="sm" color={colors.textSecondary} />
        </PressableScale>
        <PressableScale style={[styles.field, invalid && styles.invalid]} accessibilityRole="button" accessibilityLabel={`${BIRTH_YEAR_LABEL}${yearLabel ? `, ${yearLabel}` : ''}`} onPress={() => setPicking('year')} testID="birth-year">
          <AppText style={[styles.fieldText, !yearLabel && styles.placeholder]}>{yearLabel || BIRTH_YEAR_LABEL}</AppText>
          <Icon name="chevron-down" size="sm" color={colors.textSecondary} />
        </PressableScale>
      </View>
      <PickerSheet open={picking === 'month'} onClose={() => setPicking(null)} title={BIRTH_MONTH_LABEL} options={months} value={value.month ? String(value.month) : null} onPick={(v) => onChange({ ...value, month: Number(v) })} />
      <PickerSheet open={picking === 'year'} onClose={() => setPicking(null)} title={BIRTH_YEAR_LABEL} options={years} value={value.year ? String(value.year) : null} onPick={(v) => onChange({ ...value, year: Number(v) })} />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { gap: spacing.sm },
    title: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    note: { fontSize: FS.bodySm, color: colors.textSecondary, lineHeight: 20 },
    row: { flexDirection: 'row', gap: spacing.sm },
    field: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingHorizontal: spacing.md, borderWidth: 1, borderColor: colors.glassInputBorder, borderRadius: radii.input, backgroundColor: colors.glassInput },
    invalid: { borderColor: colors.danger },
    fieldText: { fontSize: FS.body, color: colors.textPrimary },
    placeholder: { color: colors.textTertiary },
  });
}
