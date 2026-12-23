import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import Input from './Input';
import { Sheet } from './Sheet';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import {
  REPORT_CATEGORIES,
  REPORT_COPY,
  REPORT_MAX_LENGTH,
  attachedLine,
  canSendReport,
  reportBody,
  type ReportCategory,
  type ReportContext,
} from '../lib/reportProblem';
import { spacing, type ThemeColors, FS } from '../theme';

type Status = 'idle' | 'sending' | 'sent' | 'failed';

/**
 * "Report a problem": a short sheet with a category, a free-text note and the screen and build attached automatically.
 * Submits to POST /v1/feedback/report (stored as the user's own feedback row, nothing is emailed). Quiet by design:
 * opened from a small row in More. Web twin: web-next/src/components/ReportProblemSheet.tsx; copy: lib/reportProblem.ts.
 */
export default function ReportProblemSheet({ open, onClose, screen }: { open: boolean; onClose: () => void; screen: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [category, setCategory] = useState<ReportCategory>('wrong_data');
  const [message, setMessage] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const ctx: ReportContext = {
    screen,
    platform: Platform.OS === 'android' ? 'android' : 'ios',
    build: Constants.expoConfig?.version ?? 'unknown',
  };

  const close = () => {
    onClose();
    if (status === 'sent') {
      setMessage('');
      setStatus('idle');
    }
  };

  const send = async () => {
    if (!canSendReport(message)) return;
    setStatus('sending');
    try {
      const result = await api.postProblemReport(reportBody(category, message, ctx));
      setStatus(result.ok ? 'sent' : 'failed');
    } catch {
      setStatus('failed');
    }
  };

  return (
    <Sheet open={open} onClose={close} title={REPORT_COPY.title} description={REPORT_COPY.description} size="sm" testID="report-problem-sheet">
      {status === 'sent' ? (
        <View style={styles.stack}>
          <AppText style={styles.thanks}>{REPORT_COPY.thanks}</AppText>
          <Button label="Close" variant="secondary" size="sm" onPress={close} />
        </View>
      ) : (
        <View style={styles.stack}>
          <AppText style={styles.eyebrow}>{REPORT_COPY.categoryLabel}</AppText>
          <View style={styles.chips}>
            {REPORT_CATEGORIES.map((item) => (
              <Button
                key={item.key}
                label={item.label}
                variant="secondary"
                accent={category === item.key}
                size="sm"
                onPress={() => setCategory(item.key)}
              />
            ))}
          </View>
          <AppText style={styles.eyebrow}>{REPORT_COPY.messageLabel}</AppText>
          <Input
            value={message}
            onChangeText={setMessage}
            maxLength={REPORT_MAX_LENGTH}
            multiline
            placeholder={REPORT_COPY.messagePlaceholder}
            accessibilityLabel={REPORT_COPY.messageLabel}
            style={styles.box}
          />
          <AppText style={styles.muted} testID="report-attached">{attachedLine(ctx)}</AppText>
          {status === 'failed' ? <AppText style={styles.secondary}>{REPORT_COPY.failed}</AppText> : null}
          <Button
            label={status === 'sending' ? REPORT_COPY.sending : REPORT_COPY.send}
            variant="primary"
            loading={status === 'sending'}
            disabled={!canSendReport(message)}
            onPress={() => void send()}
          />
        </View>
      )}
    </Sheet>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    stack: { gap: spacing.md },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    eyebrow: { fontSize: FS.label, fontWeight: '700', color: colors.textTertiary },
    box: { minHeight: 96, textAlignVertical: 'top' },
    thanks: { fontSize: FS.bodySm, color: colors.success },
    secondary: { fontSize: FS.bodySm, color: colors.textSecondary },
    muted: { fontSize: FS.caption, color: colors.textTertiary },
  });
}
