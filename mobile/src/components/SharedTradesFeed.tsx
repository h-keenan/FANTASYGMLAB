import ConfirmInPlace from './ConfirmInPlace';
import { toneColor } from '../lib/verdictToneTheme';
import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AccentCard from './AccentCard';
import AppText from './AppText';
import Button from './Button';
import ToneBadge from './ToneBadge';
import { AnonymousTeamPair } from './TradeOutcomeHeader';
import type { SharedCommunityTrade } from '../lib/api';
import { assetLabel, gradeTone } from '../lib/sharedTrades';
import { COMMUNITY_REACT_FAILED, COMMUNITY_REPORT_FAILED } from '../lib/communityTrades';
import ReactionRow from './ReactionRow';
import { useThemeMode } from '../context/ThemeModeContext';
import { spacing, type ThemeColors, FS } from '../theme';

function formatDate(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * Opt-in shared trades (mirrors web-next SharedTradesFeed). Renders nothing
 * when the storage is not set up (`available` false).
 */
export default function SharedTradesFeed({
  available,
  trades,
  onDelete,
  onReport,
  reactions,
  reactError = false,
}: {
  available: boolean;
  trades: SharedCommunityTrade[];
  onDelete: (id: string) => void | boolean | Promise<unknown>;
  /** Resolves false when the server did not take the report: the trade then stays, with a notice. */
  onReport: (id: string) => Promise<boolean | void> | boolean | void;
  /** The emoji to show and the tap handler (the screen applies it optimistically). Omit, or pass no emoji, for no reaction buttons. */
  reactions?: { emoji: string[]; onReact: (tradeId: string, emoji: string) => void };
  /** A reaction did not save and was undone: say so once, plainly. */
  reactError?: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [reported, setReported] = useState<Set<string>>(new Set());
  const [sending, setSending] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState<Set<string>>(new Set());
  if (!available) return null;

  // Hide the trade only once the server has taken the report; a failed one stays on the card with a plain notice.
  const report = async (id: string) => {
    if (sending.has(id)) return;
    setSending((prev) => new Set(prev).add(id));
    setFailed((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    let ok = false;
    try {
      ok = (await onReport(id)) !== false;
    } catch {
      ok = false;
    }
    setSending((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    if (ok) setReported((prev) => new Set(prev).add(id));
    else setFailed((prev) => new Set(prev).add(id));
  };

  const visible = trades.filter((trade) => !reported.has(trade.id));

  return (
    <View style={styles.section}>
      <AppText style={styles.heading}>Shared by users</AppText>
      {reactError ? <AppText style={styles.why} accessibilityLiveRegion="polite">{COMMUNITY_REACT_FAILED}</AppText> : null}
      {visible.length === 0 ? <AppText style={styles.muted}>Nothing shared yet.</AppText> : null}
      {visible.map((trade) => (
        <AccentCard key={trade.id} accent={toneColor(colors, gradeTone(trade.grade))} compact>
          <View style={styles.headerRow}>
            <AnonymousTeamPair color={toneColor(colors, gradeTone(trade.grade))} />
            <View style={styles.headerText}>
              <AppText style={styles.name} numberOfLines={1}>
                {trade.display_name}
              </AppText>
              {formatDate(trade.created_at) ? <AppText style={styles.muted}>{formatDate(trade.created_at)}</AppText> : null}
            </View>
            <ToneBadge label={trade.band || trade.grade} color={toneColor(colors, gradeTone(trade.grade))} />
          </View>
          {trade.why ? <AppText style={styles.why}>{trade.why}</AppText> : null}
          <AppText style={styles.sideLabel}>Received</AppText>
          {trade.receive.map((asset, index) => (
            <AppText key={`r-${index}`} style={styles.asset}>
              {assetLabel(asset)}
            </AppText>
          ))}
          <AppText style={styles.sideLabel}>Sent</AppText>
          {trade.send.map((asset, index) => (
            <AppText key={`s-${index}`} style={styles.asset}>
              {assetLabel(asset)}
            </AppText>
          ))}
          {!trade.mine && failed.has(trade.id) ? (
            <AppText style={styles.why} accessibilityLiveRegion="polite">{COMMUNITY_REPORT_FAILED}</AppText>
          ) : null}
          <View style={styles.actions}>
            {reactions && reactions.emoji.length > 0 ? (
              <ReactionRow
                emoji={reactions.emoji}
                reactions={trade.reactions ?? {}}
                myReactions={trade.my_reactions ?? []}
                onReact={(symbol) => reactions.onReact(trade.id, symbol)}
              />
            ) : null}
            <View style={styles.action}>
              {trade.mine ? (
                <ConfirmInPlace
                  variant="row"
                  mode="ask"
                  label="Delete"
                  prompt="Delete this shared trade?"
                  confirmLabel="Delete"
                  errorText="Could not delete it. Try again."
                  onConfirm={async () => {
                    const result = await onDelete(trade.id);
                    return result === false ? false : undefined;
                  }}
                />
              ) : (
                <Button label="Report" variant="ghost" loading={sending.has(trade.id)} onPress={() => void report(trade.id)} />
              )}
            </View>
          </View>
        </AccentCard>
      ))}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    section: { gap: spacing.md, marginTop: spacing.lg },
    heading: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary },
    card: { padding: spacing.md, gap: spacing.xs },
    headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    headerText: { flexShrink: 1, flexGrow: 1 },
    name: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary },
    muted: { fontSize: FS.label, color: colors.textTertiary },
    why: { fontSize: FS.bodySm, color: colors.textSecondary },
    sideLabel: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary, marginTop: spacing.xs },
    asset: { fontSize: FS.bodySm, color: colors.textPrimary },
    actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: spacing.xs },
    action: { marginLeft: 'auto' },
  });
}
