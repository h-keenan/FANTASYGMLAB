import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import ReactionRow from './ReactionRow';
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
} from '../lib/communityTrades';
import { tradeIdeaNamesText } from '../lib/tradeIdeaSummary';
import { abbreviatePlayerName } from '../lib/formatPlayerName';
import { tradeValueDelta, tradeVerdictBadge } from '../lib/tradeOutcomeChips';
import { spacing, type ThemeColors, FS } from '../theme';

function formatDate(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function toAssets(assets: CommunityTradeAsset[]): PresentationAsset[] {
  return assets.map((a) => ({ asset_type: 'player' as const, player_id: a.player_id || undefined, name: a.name, position: a.position, score: a.value_score ?? null }));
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
            footer={<ReactionRow emoji={reactionEmoji} reactions={item.reactions} myReactions={item.my_reactions} onReact={(symbol) => onReact(item.id, symbol)} />}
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
  });
}
