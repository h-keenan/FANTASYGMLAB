import React, { useMemo } from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import { SimTradesTab } from './SimGameTrades';
import { createSimStyles, type SimCtx } from './SimGameParts';
import { useThemeMode } from '../context/ThemeModeContext';
import type { SimDraftState } from '../lib/simGame';
import { radii, spacing } from '../theme';

/** The words above the draft room's trade panel; the website says the same (web-next SimDraftTrade.tsx). */
export const DRAFT_TRADE_WORDS = {
  yourTurn: 'Your pick is on the clock. Your offer is kept here until you come back.',
  goToPick: 'Go to my pick',
  title: 'Trade',
} as const;

/**
 * Trading inside the draft room (a game made with draft trades). A strip with the pick clock stays on top so the time is in view while
 * you read an offer; the offers and the builder are the Trades tab's own, so Accept / Counter / Decline and the builder's limits are
 * written once. It is a tab of its own, so it never covers the pick action, and the caller keeps it mounted once opened so a half-built
 * offer survives a trip to the pick. Mirrors web SimDraftTrade.
 */
export function SimDraftTrade({ ctx, draft, clockLine, onGoToPick }: { ctx: SimCtx; draft: SimDraftState; clockLine: string; onGoToPick: () => void }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const onClock = Boolean(draft.on_the_clock?.is_you) && draft.status === 'in_progress';
  return (
    <View style={common.stack} testID="draft-trade-panel">
      <View style={[common.tight, { padding: spacing.md, borderRadius: radii.md, backgroundColor: colors.glassInset }]} testID="draft-trade-clock">
        <AppText style={[common.small, { color: colors.accent, fontWeight: '800' }]}>{clockLine}</AppText>
        {draft.trade?.rules ? <AppText style={common.muted}>{draft.trade.rules}</AppText> : null}
        {onClock ? (
          <View style={common.tight} testID="draft-trade-turn" accessibilityRole="alert">
            <AppText style={common.small}>{DRAFT_TRADE_WORDS.yourTurn}</AppText>
            <Button size="sm" label={DRAFT_TRADE_WORDS.goToPick} onPress={onGoToPick} />
          </View>
        ) : null}
      </View>
      <SimTradesTab ctx={ctx} seed={null} onSeedUsed={() => undefined} />
    </View>
  );
}
