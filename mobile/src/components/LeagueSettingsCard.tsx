import React, { useState } from 'react';
import { StyleSheet } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import GlassCard from './GlassCard';
import RefreshFailedStrip from './RefreshFailedStrip';
import SettingsQuestions from './SettingsQuestions';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import {
  SETTINGS_COPY,
  allAnswered,
  answersBody,
  initialPicks,
  questionRows,
  todayCardSentence,
  type SettingsCheck,
} from '../lib/leagueSettingsCheck';
import { FS, fontWeights, spacing } from '../theme';

/**
 * The one-time "Check your league settings" card on a league's Today screen, above the best move. Save sends the answers, "Not now"
 * sends `later`; either way the card is gone for good (the server stops asking). A failed save keeps the answers and offers Try again.
 * Web twin: components/LeagueSettingsCard.tsx.
 */
export default function LeagueSettingsCard({
  leagueId,
  check,
  onSaved,
  onDone,
}: {
  leagueId: string;
  check: SettingsCheck;
  /** Answers were saved: the screen reads everything that depends on the league again. */
  onSaved: () => void;
  /** The card is finished (saved or not now); `fresh` is the server's new answer. */
  onDone: (fresh: SettingsCheck) => void;
}) {
  const { colors } = useThemeMode();
  const rows = questionRows(check);
  const [picks, setPicks] = useState(() => initialPicks(rows));
  const [busy, setBusy] = useState<'save' | 'later' | null>(null);
  const [failed, setFailed] = useState<'save' | 'later' | null>(null);

  const send = async (mode: 'save' | 'later') => {
    if (busy) return;
    setBusy(mode);
    setFailed(null);
    try {
      const fresh = await api.saveLeagueSettingsCheck(leagueId, mode === 'save' ? { answers: answersBody(rows, picks) } : { answers: {}, later: true });
      if (!fresh) throw new Error('no_answer');
      if (mode === 'save') onSaved();
      onDone(fresh);
    } catch {
      setFailed(mode);
      setBusy(null);
    }
  };

  return (
    <GlassCard variant="primary" padding="lg" style={styles.card} testID="league-settings-card">
      <AppText accessibilityRole="header" style={{ fontSize: FS.titleSm, fontWeight: fontWeights.bold, color: colors.textPrimary }}>
        {SETTINGS_COPY.todayTitle}
      </AppText>
      <AppText style={{ fontSize: FS.bodySm, color: colors.textSecondary }}>{todayCardSentence(check)}</AppText>
      <SettingsQuestions compact rows={rows} picks={picks} onChange={setPicks} disabled={busy !== null} />
      {failed ? <RefreshFailedStrip text={SETTINGS_COPY.saveFailed} onRetry={() => void send(failed)} testID="league-settings-card-failed" /> : null}
      <Button
        label={busy === 'save' ? 'Saving…' : SETTINGS_COPY.save}
        loading={busy === 'save'}
        disabled={!allAnswered(rows, picks) || busy === 'later'}
        onPress={() => void send('save')}
        testID="league-settings-card-save"
      />
      <Button label={SETTINGS_COPY.notNow} variant="ghost" loading={busy === 'later'} disabled={busy === 'save'} onPress={() => void send('later')} testID="league-settings-card-later" />
    </GlassCard>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.md },
});
