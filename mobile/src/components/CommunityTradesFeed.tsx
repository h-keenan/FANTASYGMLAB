import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import ExchangeSide from './ExchangeSide';
import TradeSummaryRow from './TradeSummaryRow';
import { NetEdgeBar } from './TradeOutcomeHeader';
import { useThemeMode } from '../context/ThemeModeContext';
import type { CommunityTradeAsset, CommunityTradeItem, PresentationAsset } from '../lib/api';
import {
  COMMUNITY_EDGE_LEFT,
  COMMUNITY_EDGE_RIGHT,
  COMMUNITY_SIDE_RECEIVED,
  COMMUNITY_SIDE_SENT,
  COMMUNITY_TRADE_HEADLINE,
  communityVerdictDetail,
  reactionLabel,
} from '../lib/communityTrades';
import { tradeIdeaNamesText } from '../lib/tradeIdeaSummary';
import { abbreviatePlayerName } from '../lib/formatPlayerName';
import { tradeValueDelta, tradeVerdictBadge } from '../lib/tradeOutcomeChips';
import { radii, spacing, type ThemeColors, FS, fontWeights } from '../theme';

function formatDate(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function toAssets(assets: CommunityTradeAsset[]): PresentationAsset[] {
  return assets.map((a) => ({ asset_type: 'player' as const, player_id: a.player_id || undefined, name: a.name, position: a.position, score: a.value_score ?? null }));
}

function ReactionRow({ item, reactionEmoji, onReact }: { item: CommunityTradeItem; reactionEmoji: string[]; onReact: (outcomeId: string, emoji: string) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.reactions}>
      {reactionEmoji.map((emoji) => {
        const count = item.reactions[emoji] ?? 0;
        const active = item.my_reactions.includes(emoji);
        return (
          <Pressable
            key={emoji}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={reactionLabel(emoji, count, active)}
            onPress={() => onReact(item.id, emoji)}
            style={[styles.reaction, active && styles.reactionActive]}
          >
            <AppText style={styles.reactionEmoji}>{emoji}</AppText>
            {count > 0 ? <AppText style={[styles.reactionCount, active && styles.reactionCountActive]}>{count}</AppText> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * One anonymized "craziest trade" card (mirrors web-next CommunityTradeCard): avatars, verdict, value delta and
 * the reaction row up front; the net-edge bar and both sides' player rows under "Show details".
 * Never red: the verdict is a green or muted chip.
 */
export default function CommunityTradesFeed({
  trades,
  reactionEmoji,
  onReact,
}: {
  trades: CommunityTradeItem[];
  reactionEmoji: string[];
  /** Flip the viewer's reaction; the screen applies it optimistically and reverts on failure. */
  onReact: (outcomeId: string, emoji: string) => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.list}>
      {trades.map((item) => {
        const people = (xs: CommunityTradeAsset[], side: string) =>
          xs.map((x, i) => ({ key: `${side}${i}`, playerId: x.player_id || null, name: x.name, position: x.position }));
        const names = (xs: CommunityTradeAsset[]) => tradeIdeaNamesText(xs.map((x) => abbreviatePlayerName(x.name)));
        const sent = names(item.send);
        const received = names(item.receive);
        const netPct = item.value?.net_delta_pct ?? null;
        const detail = communityVerdictDetail(item);
        return (
          <TradeSummaryRow
            key={item.id}
            partner={COMMUNITY_TRADE_HEADLINE}
            send={people(item.send, 's')}
            receive={people(item.receive, 'r')}
            swapText={sent && received ? `${sent} for ${received}` : ''}
            chips={[]}
            verdict={tradeVerdictBadge(item.verdict, item.verdict_label)}
            delta={tradeValueDelta(netPct)}
            date={formatDate(item.occurred_at)}
            footer={<ReactionRow item={item} reactionEmoji={reactionEmoji} onReact={onReact} />}
          >
            {detail ? <AppText style={styles.detail}>{detail}</AppText> : null}
            {netPct !== null ? <NetEdgeBar netPct={netPct} leftLabel={COMMUNITY_EDGE_LEFT} rightLabel={COMMUNITY_EDGE_RIGHT} /> : null}
            <ExchangeSide side="send" label={COMMUNITY_SIDE_SENT} assets={toAssets(item.send)} />
            <ExchangeSide side="get" label={COMMUNITY_SIDE_RECEIVED} assets={toAssets(item.receive)} />
          </TradeSummaryRow>
        );
      })}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    list: { gap: spacing.md },
    detail: { fontSize: FS.bodySm, color: colors.textSecondary },
    reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
    reaction: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      minHeight: 44,
      minWidth: 44,
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.border,
    },
    reactionActive: { borderColor: colors.accent, backgroundColor: colors.accentMuted },
    reactionEmoji: { fontSize: FS.body },
    reactionCount: { fontSize: FS.label, fontWeight: fontWeights.bold, color: colors.textSecondary },
    reactionCountActive: { color: colors.accent },
  });
}
