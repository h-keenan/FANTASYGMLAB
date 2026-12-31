import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import GlassCard from './GlassCard';
import { SimFace } from './SimHomeParts';
import RefreshFailedStrip from './RefreshFailedStrip';
import { SimTeamLink, simToneColor, type SimCtx } from './SimGameParts';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import { REFRESH_FAILED_TEXT } from '../lib/loadState';
import type { SimLeagueRosterTeam, SimTeamBlock } from '../lib/simGame';
import { simBestFits, simShoppers } from '../lib/simHomeView';
import { FS, radii, spacing, type ThemeColors } from '../theme';

/**
 * Under the inbox (and in place of the empty screen when there are no offers): who is shopping this week and the best-fit offers the
 * rosters suggest. Tap a team to open the builder with it. Mirrors web SimTradeMarket.
 */
export function SimTradeMarket({ ctx, teams, onOffer }: { ctx: SimCtx; teams: SimLeagueRosterTeam[] | undefined; onOffer: (partner: string, get?: string, give?: string) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [blocks, setBlocks] = useState<SimTeamBlock[]>([]);
  const [blockFailed, setBlockFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const hasBlock = (ctx.game.settings.block_v ?? 0) >= 1 && ctx.caps.block;
  const { gameId, tick } = ctx;
  useEffect(() => {
    if (!hasBlock) return;
    let cancelled = false;
    Promise.resolve(api.getSimBlock(gameId))
      .then((body) => {
        if (cancelled) return;
        if (body && !body.reason) {
          setBlocks(body.league ?? []);
          setBlockFailed(false);
        } else {
          setBlockFailed(true);
        }
      })
      .catch(() => {
        if (!cancelled) setBlockFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, tick, hasBlock, attempt]);
  const shoppers = useMemo(() => {
    const fromBlock = simShoppers(blocks);
    if (fromBlock.length > 0) return fromBlock;
    const synthetic: SimTeamBlock[] = (teams ?? [])
      .filter((t) => !t.is_you && t.needs.length > 0)
      .map((t) => ({ team_id: t.team_id, name: t.name, stance: 'balanced' as const, looking_for: null, needs: t.needs, items: [] }));
    return simShoppers(synthetic);
  }, [blocks, teams]);
  const fits = useMemo(() => simBestFits(teams), [teams]);
  if (shoppers.length === 0 && fits.length === 0 && !blockFailed) return null;
  // Say only what is true: a block read earlier stays up, roster needs stand in for one never read, or there is nothing to show.
  const blockFailedText = blocks.length > 0 ? REFRESH_FAILED_TEXT : shoppers.length > 0 ? "Couldn't read the trade block. These chips come from the rosters." : "Couldn't read the trade block.";
  return (
    <View style={styles.stack} testID="sim-trade-market">
      {blockFailed ? <RefreshFailedStrip text={blockFailedText} onRetry={() => { setBlockFailed(false); setAttempt((n) => n + 1); }} testID="sim-block-read-failed" /> : null}
      {shoppers.length > 0 ? (
        <View style={styles.stack}>
          <AppText style={[styles.eyebrow, { color: colors.textTertiary }]}>Who is shopping</AppText>
          <View style={styles.shopRow}>
            {shoppers.map((s) => (
              <GlassCard open key={s.teamId} compact style={styles.shopper}>
                <SimTeamLink teamId={s.teamId} name={s.name} size="card" hideName />
                <AppText style={styles.shopName}>{s.name}</AppText>
                <Pressable onPress={() => onOffer(s.teamId)} accessibilityRole="button" accessibilityLabel={`${s.chip.label}. Make an offer to ${s.name}`} style={{ minHeight: 44, justifyContent: 'center' }}>
                  <ToneBadge label={s.chip.label} color={simToneColor(s.chip.tone, colors)} />
                </Pressable>
              </GlassCard>
            ))}
          </View>
        </View>
      ) : null}
      {fits.length > 0 ? (
        <GlassCard open>
          <AppText style={[styles.eyebrow, { color: colors.accent }]}>Make an offer {'·'} best fits</AppText>
          {fits.map((f) => (
            <Pressable
              key={f.id}
              accessibilityRole="button"
              accessibilityLabel={`${f.lead} ${f.text}`}
              onPress={() => (f.direction === 'give' ? onOffer(f.teamId, undefined, f.player.id) : onOffer(f.teamId, f.player.id))}
              style={styles.fit}
            >
              <SimTeamLink teamId={null} name={f.teamName} size="card" hideName />
              <AppText style={[styles.fitText, styles.grow]}>
                <AppText style={styles.bold}>{`${f.lead} `}</AppText>
                {f.text}
              </AppText>
              <SimFace player={f.player} size={44} />
            </Pressable>
          ))}
        </GlassCard>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    stack: { gap: spacing.sm },
    grow: { flex: 1, minWidth: 0 },
    eyebrow: { fontSize: FS.label, fontWeight: '800', letterSpacing: 0.8 },
    shopRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    // Two across at most on a phone: three shoppers in a row left each card too narrow for a team name.
    shopper: { flexGrow: 1, flexBasis: '45%', minWidth: 120, alignItems: 'center', gap: 4 },
    shopName: { fontSize: FS.caption, fontWeight: '800', color: colors.textPrimary, textAlign: 'center' },
    bold: { fontWeight: '800', color: colors.textPrimary },
    fit: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.sm, minHeight: 56, borderRadius: radii.md, backgroundColor: colors.glassInset },
    fitText: { fontSize: FS.bodySm, color: colors.textSecondary },
  });
}
