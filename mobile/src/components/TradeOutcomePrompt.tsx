import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';
import AppText from './AppText';

import { api, type PendingTradeOutcome, type TradeOutcomeAnswer } from '../lib/api';
import { trackUse } from '../lib/analytics';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors, scrim, FS } from '../theme';
import { SheetModal, SwipeDismissCard } from './SwipeDismissSheet';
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
  const checking = useRef(false);

  const checkPending = async () => {
    if (checking.current) return;
    checking.current = true;
    try {
      const result = await api.getPendingTradeOutcomes();
      setQueue(result.outcomes);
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
    try {
      await api.answerTradeOutcome(current.id, outcome);
      trackUse('trade_outcome_prompt', 'answered', { props: { result: outcome } });
      setQueue((prev) => prev.slice(1));
    } catch {
      // Leave it in the queue — they'll be asked again next foreground check.
    } finally {
      setAnswering(false);
    }
  };

  // Swipe down = "ask me later": hides it without answering or snoozing it
  // server-side. The next foreground check (above) asks again, same as
  // web's close button hiding it for the session.
  const askLater = () => setQueue([]);

  if (!current) return null;

  const summary = current.trade_summary;
  const partner = current.partner_team_name || summary.partner_team_name || 'your trade partner';

  return (
    <SheetModal visible transparent animationType="fade" onRequestClose={askLater}>
      <Pressable style={styles.backdrop}>
        <SwipeDismissCard style={styles.sheet} onDismiss={askLater}>
          <AppText style={styles.title}>Did this trade happen?</AppText>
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

          {answering ? (
            <ActivityIndicator color={colors.accent} style={styles.spinner} />
          ) : (
            <>
              <View style={styles.row}>
                <PressableScale style={[styles.button, styles.yesButton]} onPress={() => void answer('yes')}>
                  <AppText style={styles.yesButtonText}>Yes, it happened</AppText>
                </PressableScale>
                <PressableScale style={[styles.button, styles.secondaryButton]} onPress={() => void answer('no')}>
                  <AppText style={styles.secondaryButtonText}>No</AppText>
                </PressableScale>
              </View>
              <View style={styles.row}>
                <PressableScale
                  style={[styles.button, styles.secondaryButton]}
                  onPress={() => void answer('still_pending')}
                >
                  <AppText style={styles.secondaryButtonText}>Still pending</AppText>
                </PressableScale>
                <PressableScale
                  style={[styles.button, styles.secondaryButton]}
                  onPress={() => void answer('didnt_send')}
                >
                  <AppText style={styles.secondaryButtonText}>Didn't send</AppText>
                </PressableScale>
              </View>
            </>
          )}
        </SwipeDismissCard>
      </Pressable>
    </SheetModal>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: scrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  sheet: {
    backgroundColor: colors.sheetBacking,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.glassBorder,
    padding: spacing.lg,
    width: '100%',
    maxWidth: 400,
  },
  title: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary, textAlign: 'center' },
  subtitle: {
    fontSize: FS.bodySm,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.xs,
    marginBottom: spacing.md,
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
  button: {
    flex: 1,
    borderRadius: radii.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  yesButton: { backgroundColor: colors.success },
  yesButtonText: { color: colors.onAccent, fontSize: FS.body, fontWeight: '700' },
  secondaryButton: { backgroundColor: colors.surfaceSolid, borderWidth: 1, borderColor: colors.border },
  secondaryButtonText: { color: colors.textSecondary, fontSize: FS.bodySm, fontWeight: '600' },
  spinner: { marginVertical: spacing.md },
  });
}
