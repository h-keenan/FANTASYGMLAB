import React, { useEffect, useMemo, useRef, useState } from 'react';
import { emitTradeOutcomeAnswered } from '../lib/tradeOutcomeAnswered';
import { ActivityIndicator, AppState, StyleSheet, View } from 'react-native';
import Button from './Button';
import AppText from './AppText';

import { api, type PendingTradeOutcome, type TradeOutcomeAnswer } from '../lib/api';
import { trackUse } from '../lib/analytics';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import AutoPopupSheet, { useAutoPopup } from './AutoPopupSheet';
import PlayerLine from './PlayerLine';

/**
 * "Did this trade happen?" — the follow-up half of Trade Outcomes.
 * Mounted once at the root (alongside GmOrb), not per-screen: pending
 * outcomes aren't scoped to whichever league/screen happens to be open, and
 * this should surface the same way regardless of where the app was left.
 * Checked on mount and whenever the app returns to the foreground — not
 * polled continuously, since a stale answer here is harmless (the next
 * foreground check catches it) and continuous polling would just be waste.
 */
export default function TradeOutcomePrompt() {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [queue, setQueue] = useState<PendingTradeOutcome[]>([]);
  const [answering, setAnswering] = useState(false);
  const [answerFailed, setAnswerFailed] = useState(false);
  const checking = useRef(false);
  // Shared rules (lib/autoPopup.ts): a connected league, not the first session, one auto pop-up per app open, closed once = quiet today.
  const popup = useAutoPopup('trade-outcome', queue.length > 0);

  const checkPending = async () => {
    if (checking.current) return;
    checking.current = true;
    try {
      const result = await api.getPendingTradeOutcomes();
      // A table the server could not read says nothing about what is pending: keep what is known, ask again later.
      if (!result.could_not_read) setQueue(result.outcomes);
    } catch {
      // Silent — this is a courtesy prompt, not core functionality.
    } finally {
      checking.current = false;
    }
  };

  useEffect(() => {
    void checkPending();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void checkPending();
    });
    return () => subscription.remove();
  }, []);

  const current = queue[0] ?? null;

  const answer = async (outcome: TradeOutcomeAnswer) => {
    if (!current || answering) return;
    setAnswering(true);
    setAnswerFailed(false);
    try {
      await api.answerTradeOutcome(current.id, outcome);
      trackUse('trade_outcome_prompt', 'answered', { props: { result: outcome } });
      setQueue((prev) => prev.slice(1));
      // A final answer changes Trade History: tell an open one to re-read (a snooze changes nothing).
      if (outcome !== 'still_pending') emitTradeOutcomeAnswered();
    } catch {
      // Leave it in the queue (asked again next foreground check) and say so, so a tap that did nothing is never silent.
      setAnswerFailed(true);
    } finally {
      setAnswering(false);
    }
  };

  // Swipe down = "ask me later": hides it without answering or snoozing it
  // server-side. The next foreground check (above) asks again, same as
  // web's close button hiding it for the session.
  const askLater = () => popup.close();

  if (!current) return null;

  const summary = current.trade_summary;
  const partner = current.partner_team_name || summary.partner_team_name || 'your trade partner';

  return (
    <AutoPopupSheet visible={popup.open} onClose={askLater} title="Did this trade happen?" testID="trade-outcome-prompt" closeLabel="Close trade question">
      <>
          <AppText style={styles.subtitle}>You shared a trade with {partner}</AppText>
          <View style={styles.summaryCard}>
            {[
              { label: 'You send', assets: summary.send },
              { label: 'You get', assets: summary.receive },
            ].map(({ label, assets }) => (
              <View key={label} style={styles.side}>
                <AppText style={styles.summaryLabel}>{label}</AppText>
                {assets.length === 0 ? (
                  <AppText style={styles.summaryValue}>Nothing</AppText>
                ) : (
                  assets.map((asset, i) => (
                    <PlayerLine key={`${asset.player_id ?? asset.name}-${i}`} playerId={asset.player_id} name={asset.name} position={asset.position} />
                  ))
                )}
              </View>
            ))}
          </View>

          {answerFailed && !answering ? (
            <AppText style={styles.subtitle} accessibilityRole="alert" testID="trade-outcome-failed">
              Could not save your answer. Try again.
            </AppText>
          ) : null}
          {answering ? (
            <ActivityIndicator color={colors.accent} style={styles.spinner} />
          ) : (
            <>
              <View style={styles.row}>
                <Button label="Yes, it happened" onPress={() => void answer('yes')} style={styles.button} />
                <Button label="No" variant="secondary" onPress={() => void answer('no')} style={styles.button} />
              </View>
              <View style={styles.row}>
                <Button label="Still pending" variant="secondary" onPress={() => void answer('still_pending')} style={styles.button} />
                <Button label="Didn't send" variant="secondary" onPress={() => void answer('didnt_send')} style={styles.button} />
              </View>
            </>
          )}
      </>
    </AutoPopupSheet>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  subtitle: {
    fontSize: FS.bodySm,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  summaryCard: {
    backgroundColor: colors.background,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    padding: spacing.md,
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  side: { gap: spacing.xs },
  summaryLabel: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary },
  summaryValue: { fontSize: FS.body, color: colors.textPrimary },
  row: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  button: { flex: 1 },
  spinner: { marginVertical: spacing.md },
  });
}
