import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import AppText from './AppText';

import { calculateAge, isAgeBlocked, MINIMUM_AGE, setAgeBlocked, setPassedAgeGate } from '../lib/ageGate';
import { AGE_BLOCKED_MESSAGE } from '../lib/ageBlock';
import { useThemeMode } from '../context/ThemeModeContext';
import { spacing, typography, type ThemeColors, FS } from '../theme';
import Button from './Button';
import Input from './Input';
import { useAnnounce } from '../lib/useAnnounce';
import KeyboardAvoid from './KeyboardAvoid';

/**
 * Neutral date-of-birth gate shown once per device before LoginScreen's
 * actual sign-in/sign-up UI — deliberately a DOB entry, not an "I am 13 or
 * older" checkbox, which the FTC treats as coaching the answer rather than
 * a real age check. Blocks every auth path uniformly (email, Apple,
 * Google, guest all live behind the same LoginScreen), since none of them
 * otherwise collect an age at all.
 *
 * An under-13 result keeps only the time it was given, on this device (lib/ageBlock.ts):
 * no date of birth, no account, no network call. A pass just sets a plain local boolean flag
 * (see lib/ageGate.ts) so a returning adult isn't asked again.
 */
export default function AgeGate({ onPassed }: { onPassed: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [month, setMonth] = useState('');
  const [day, setDay] = useState('');
  const [year, setYear] = useState('');
  // Null until this device's earlier answer is read, so the form never flashes in front of a standing block.
  const [blocked, setBlocked] = useState<boolean | null>(null);
  useEffect(() => {
    void isAgeBlocked().then(setBlocked);
  }, []);
  const [error, setError] = useState<string | null>(null);
  // Set only by an answer given on this screen: a block read back from an earlier launch is old content and is not announced.
  const [blockedNow, setBlockedNow] = useState(false);
  useAnnounce(blockedNow ? AGE_BLOCKED_MESSAGE : null);

  const submit = () => {
    setError(null);
    const m = Number(month);
    const d = Number(day);
    const y = Number(year);
    if (!m || !d || !y || m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > new Date().getFullYear()) {
      setError('Enter a valid date of birth.');
      return;
    }
    const birthDate = new Date(y, m - 1, d);
    if (birthDate.getMonth() !== m - 1 || birthDate.getDate() !== d) {
      setError('Enter a valid date of birth.');
      return;
    }
    const age = calculateAge(birthDate);
    if (age < MINIMUM_AGE) {
      void setAgeBlocked();
      setBlocked(true);
      setBlockedNow(true);
      return;
    }
    void setPassedAgeGate();
    onPassed();
  };

  if (blocked === null) return <View style={styles.root} />;
  if (blocked) {
    return (
      <View style={styles.root}>
        <View style={styles.card}>
          <AppText style={styles.title}>Age Requirement</AppText>
          <AppText style={styles.body}>{AGE_BLOCKED_MESSAGE}</AppText>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <KeyboardAvoid>
        <View style={styles.card}>
          <AppText style={styles.title}>Before you continue</AppText>
          <AppText style={styles.body}>Please enter your date of birth.</AppText>
          <View style={styles.row}>
            <Input
              style={[styles.input, styles.inputSmall]}
              placeholder="MM"
              accessibilityLabel="Month of birth, two digits"
              autoComplete="birthdate-month"
              placeholderTextColor={colors.textTertiary}
              keyboardType="number-pad"
              maxLength={2}
              value={month}
              onChangeText={setMonth}
            />
            <Input
              style={[styles.input, styles.inputSmall]}
              placeholder="DD"
              accessibilityLabel="Day of birth, two digits"
              autoComplete="birthdate-day"
              placeholderTextColor={colors.textTertiary}
              keyboardType="number-pad"
              maxLength={2}
              value={day}
              onChangeText={setDay}
            />
            <Input
              style={[styles.input, styles.inputLarge]}
              placeholder="YYYY"
              accessibilityLabel="Year of birth, four digits"
              autoComplete="birthdate-year"
              placeholderTextColor={colors.textTertiary}
              keyboardType="number-pad"
              maxLength={4}
              value={year}
              onChangeText={setYear}
            />
          </View>
          {error ? <AppText style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="assertive">{error}</AppText> : null}
          <Button label="Continue" onPress={submit} disabled={!month || !day || !year} />
        </View>
      </KeyboardAvoid>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' },
    card: { width: '100%', maxWidth: 360, paddingHorizontal: spacing.xl },
    title: { ...typography.title, fontSize: FS.headline, color: colors.textPrimary, textAlign: 'center', marginBottom: spacing.sm },
    body: { fontSize: FS.bodyLg, color: colors.textSecondary, textAlign: 'center', marginBottom: spacing.lg, lineHeight: 22 },
    row: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
    input: { textAlign: 'center' },
    inputSmall: { flex: 1 },
    inputLarge: { flex: 1.6 },
    error: { color: colors.danger, textAlign: 'center', marginBottom: spacing.sm },
  });
}
