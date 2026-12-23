import React, { useMemo } from 'react';
import { Icon } from './Icon';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import Delta from './Delta';
import GlassCard from './GlassCard';
import { PlayerBadge } from './PlayerBadge';
import { SimFaceTile } from './SimHomeParts';
import { SimTeamLink, simToneColor } from './SimGameParts';
import ToneBadge from './ToneBadge';
import { TradeAssetCard, type TradeCardAsset } from './TradeCompactCard';
import { useThemeMode } from '../context/ThemeModeContext';
import { simIsPick, type SimGamePlayer, type SimInboxItem, type SimLeagueRosterTeam, type SimTradeAsset } from '../lib/simGame';
import { simFaceMeta, simOfferChips, simOfferExpiry } from '../lib/simHomeView';
import { simScaleAsset } from '../lib/tradeScale';
import { FS, radii, spacing, type ThemeColors } from '../theme';

/** A pick keeps the shared pick row (round pick avatar and label); players get the big face. */
function pickAsset(p: SimTradeAsset): TradeCardAsset {
  const a = simScaleAsset(p);
  return { key: a.key, player: a.player, pickLabel: a.pickLabel, detail: a.detail, pickId: a.pickLabel ? p.id : undefined };
}

function Side({ label, tone, assets, onOpenPlayer, styles }: { label: string; tone: 'muted' | 'success'; assets: SimTradeAsset[]; onOpenPlayer: (p: SimGamePlayer) => void; styles: ReturnType<typeof createStyles> }) {
  const { colors } = useThemeMode();
  return (
    <View style={styles.side}>
      <AppText style={[styles.eyebrow, { color: tone === 'success' ? colors.success : colors.textTertiary }]}>{label}</AppText>
      {assets.map((a) =>
        simIsPick(a) ? (
          <View key={a.id} style={{ alignSelf: 'stretch' }}>
            <TradeAssetCard asset={pickAsset(a)} mode="sim" stacked />
          </View>
        ) : (
          <SimFaceTile key={a.id} player={a as SimGamePlayer} size={56} meta={simFaceMeta(a as SimGamePlayer)} onOpen={onOpenPlayer} />
        ),
      )}
    </View>
  );
}

/** One AI offer: who is asking, their note, both sides with faces, the chips for what it does to your roster, Accept / Decline. Mirrors web SimOfferCard. */
export function SimOfferCard({ item, week, me, partner, busy, canTrade, roomSpots = 0, onRespond, onOpenPlayer }: { item: SimInboxItem; week: number; me?: SimLeagueRosterTeam; partner?: SimLeagueRosterTeam; busy: boolean; canTrade: boolean; roomSpots?: number; onRespond: (item: SimInboxItem, action: 'accept' | 'decline') => void; onOpenPlayer: (p: SimGamePlayer) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const chips = simOfferChips(item, me, partner);
  const meta = partner ? [partner.persona.label, partner.record ? `#${partner.power_rank}` : null].filter(Boolean).join(' · ') : null;
  return (
    <GlassCard testID="sim-offer-card" style={{ borderLeftWidth: 3, borderLeftColor: colors.accent }}>
      <View style={styles.head}>
        <SimTeamLink teamId={item.from.team_id} name={item.from.name} size="card" hideName />
        <View style={styles.grow}>
          <AppText style={styles.title}>{item.from.name}</AppText>
          {meta ? <AppText style={styles.caption}>{meta}</AppText> : null}
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <ToneBadge label={simOfferExpiry(item.expires_week, week)} color={colors.warning} />
          {item.via_block ? <PlayerBadge kind="block" detail="yours" /> : null}
        </View>
      </View>
      {item.message ? <AppText style={styles.note}>{`“${item.message}”`}</AppText> : null}
      <View style={styles.sides}>
        <Side label="You give" tone="muted" assets={item.you_give} onOpenPlayer={onOpenPlayer} styles={styles} />
        <View style={styles.swap}><Icon name="swap" size="lg" color={colors.accent} /></View>
        <Side label="You get" tone="success" assets={item.you_get} onOpenPlayer={onOpenPlayer} styles={styles} />
      </View>
      {chips.length > 0 ? (
        <View style={styles.chips} testID="sim-offer-chips">
          {chips.map((c) => (c.delta !== undefined ? <Delta key="delta" pill value={c.delta} decimals={1} label="proj / game" testID="sim-offer-delta" /> : <ToneBadge key={c.label} label={c.label} color={simToneColor(c.tone, colors)} />))}
        </View>
      ) : null}
      {roomSpots > 0 ? (
        <AppText style={[styles.roomWarn, { color: colors.warning }]} testID="sim-offer-room">
          {roomSpots === 1 ? 'Your roster is full. Accepting means cutting or moving one player.' : `Accepting needs ${roomSpots} open roster spots. Cut or move ${roomSpots} players first.`}
        </AppText>
      ) : null}
      <View style={styles.buttons}>
        <View style={styles.grow}><Button size="sm" label="Accept" loading={busy} disabled={!canTrade} onPress={() => onRespond(item, 'accept')} /></View>
        <View style={styles.grow}><Button size="sm" variant="secondary" label="Decline" disabled={busy} onPress={() => onRespond(item, 'decline')} /></View>
      </View>
    </GlassCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    grow: { flex: 1, minWidth: 0 },
    head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    title: { fontSize: FS.titleSm, fontWeight: '800', color: colors.textPrimary },
    caption: { fontSize: FS.caption, color: colors.textTertiary, textAlign: 'center' },
    note: { fontSize: FS.bodySm, fontStyle: 'italic', color: colors.textSecondary },
    eyebrow: { fontSize: FS.label, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' },
    sides: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.sm },
    side: { flex: 1, minWidth: 0, alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderRadius: radii.md, backgroundColor: colors.glassInset },
    swap: { alignSelf: 'center', fontSize: FS.title },
    face: { alignItems: 'center', gap: 2 },
    faceName: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary, textAlign: 'center' },
    chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
    roomWarn: { fontSize: FS.caption, fontWeight: '700' },
    buttons: { flexDirection: 'row', gap: spacing.sm },
  });
}
