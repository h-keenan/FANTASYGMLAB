import React, { useMemo } from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import { SimTradesTab } from './SimGameTrades';
import { createSimStyles, type SimCtx } from './SimGameParts';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing } from '../theme';

/** The words above the draft room's trade panel; the website says the same (web-next SimDraftTrade.tsx). */
export const DRAFT_TRADE_WORDS = {
  goToPick: 'Go to my pick',
  title: 'Trade',
  rules: "Trade later picks, future picks and drafted players. The pick on the clock can't be traded.",
} as const;

/**
 * Trading inside the draft room (a game made with draft trades). A strip with the pick clock stays on top so the time is in view while
 * you read an offer; the offers and the builder are the Trades tab's own, so Accept / Counter / Decline and the builder's limits are
 * written once. It is a tab of its own, so it never covers the pick action, and the caller keeps it mounted once opened so a half-built
 * offer survives a trip to the pick. Mirrors web SimDraftTrade.
 */
export function SimDraftTrade({ ctx, onClock, rules = DRAFT_TRADE_WORDS.rules, clockLine, onGoToPick }: { ctx: SimCtx; /** It is your pick now (the button that goes back to it shows). */ onClock: boolean; rules?: string | null; clockLine: string | null; onGoToPick: () => void }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  return (
    <View style={common.stack} testID="draft-trade-panel">
      <View style={[common.tight, { padding: spacing.md, borderRadius: radii.md, backgroundColor: colors.glassInset }]} testID="draft-trade-clock">
        {clockLine ? <AppText style={[common.small, { color: colors.accent, fontWeight: '800' }]}>{clockLine}</AppText> : null}
        {rules ? <AppText style={common.muted}>{rules}</AppText> : null}
        {clockLine && onClock ? <Button size="sm" label={DRAFT_TRADE_WORDS.goToPick} onPress={onGoToPick} /> : null}
      </View>
      <SimTradesTab drafting ctx={ctx} seed={null} onSeedUsed={() => undefined} />
    </View>
  );
}
