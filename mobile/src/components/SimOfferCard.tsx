import React, { useMemo, useState } from 'react';
import { Icon } from './Icon';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import AppText from './AppText';
import Button from './Button';
import Delta from './Delta';
import { Collapse } from './Presence';
import GlassCard from './GlassCard';
import { PlayerBadge } from './PlayerBadge';
import { SimFaceTile } from './SimHomeParts';
import { SimTeamLink, simToneColor } from './SimGameParts';
import Tag from './Tag';
import ToneBadge from './ToneBadge';
import { TradeAssetCard, type TradeCardAsset } from './TradeCompactCard';
import { useThemeMode } from '../context/ThemeModeContext';
import { TRADES_AI_TAG } from '../lib/simFriendTrades';
import { simIsPick, simPickShortLabel, simPickViaLine, type SimGamePlayer, type SimInboxItem, type SimLeagueRosterTeam, type SimPickAsset, type SimTradeAsset } from '../lib/simGame';
import { simFaceMeta, simOfferChips, simOfferExpiry, simOfferSideLine } from '../lib/simHomeView';
import { simOfferButtonState } from '../lib/simOfferButtons';
import { FS, radii, spacing, type ThemeColors } from '../theme';

/** A pick keeps the shared pick row. The label is the short "2027 Round 1 · Early" so it never clips; "via" goes on the detail line. */
function pickAsset(p: SimTradeAsset): TradeCardAsset {
  const pick = p as SimPickAsset;
  return { key: pick.id, pickLabel: simPickShortLabel(pick), pickDetail: simPickViaLine(pick), pickId: pick.id };
}

/** One side of the expanded offer: sized to its content (no stretch), full width so a pick label never clips. */
export function SimOfferSide({ label, tone, assets, onOpenPlayer }: { label: string; tone: 'muted' | 'success'; assets: SimTradeAsset[]; onOpenPlayer: (p: SimGamePlayer) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const players = assets.filter((a) => !simIsPick(a));
  const picks = assets.filter((a) => simIsPick(a));
  return (
    <View style={styles.side} testID={`sim-offer-side-${tone === 'success' ? 'get' : 'give'}`}>
      <AppText style={[styles.eyebrow, { color: tone === 'success' ? colors.success : colors.textTertiary }]}>{label}</AppText>
      {players.length > 0 ? (
        <View style={styles.faces}>
          {players.map((a) => (
            <SimFaceTile key={a.id} player={a as SimGamePlayer} size={56} meta={simFaceMeta(a as SimGamePlayer)} onOpen={onOpenPlayer} />
          ))}
        </View>
      ) : null}
      {picks.map((a) => (
        <TradeAssetCard key={a.id} asset={pickAsset(a)} mode="sim" />
      ))}
    </View>
  );
}

/** One AI offer: who is asking, their note, both sides with faces, the chips for what it does to your roster, Accept / Counter / Decline; compact by default, tap to expand. Mirrors web SimOfferCard. */
export function SimOfferCard({ item, week, me, partner, busy, busyAction = null, canTrade, roomSpots = 0, onRespond, onCounter, onOpenPlayer, defaultOpen = false }: { item: SimInboxItem; week: number; me?: SimLeagueRosterTeam; partner?: SimLeagueRosterTeam; busy: boolean; /** Which button was tapped, so only that one spins; every button is blocked while `busy`. */ busyAction?: 'accept' | 'decline' | null; canTrade: boolean; /** Why trades are closed, shown above the buttons when Accept is disabled for that reason. */ roomSpots?: number; onRespond: (item: SimInboxItem, action: 'accept' | 'decline') => void; onCounter: (item: SimInboxItem) => void; onOpenPlayer: (p: SimGamePlayer) => void; defaultOpen?: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(defaultOpen);
  const btn = simOfferButtonState(busy, busyAction, canTrade);
  const chips = simOfferChips(item, me, partner);
  // A person's team has no AI persona: only an AI team (or a solo game's team) shows one.
  const meta = partner && item.from.is_ai !== false ? [partner.persona.label, partner.record ? `#${partner.power_rank}` : null].filter(Boolean).join(' · ') : null;
  return (
    <GlassCard open testID="sim-offer-card">
      <View style={styles.head}>
        <SimTeamLink teamId={item.from.team_id} name={item.from.name} size="card" hideName />
        <View style={styles.grow}>
          <View style={styles.nameRow}>
            <AppText style={styles.title}>{item.from.name}</AppText>
            {item.from.is_ai ? <Tag label={TRADES_AI_TAG} /> : null}
            {item.kind === 'counter' ? <Tag label="Counter offer" tone="accent" /> : null}
          </View>
          {meta ? <AppText style={styles.caption}>{meta}</AppText> : null}
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <ToneBadge label={simOfferExpiry(item.expires_week, week)} color={colors.warning} />
          {item.via_block ? <PlayerBadge kind="block" detail="yours" /> : null}
        </View>
      </View>
      {item.message ? <AppText style={styles.note}>{`“${item.message}”`}</AppText> : null}
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`Give ${simOfferSideLine(item.you_give)}. Get ${simOfferSideLine(item.you_get)}. ${open ? 'Collapse' : 'Expand'} details`} onPress={() => setOpen((v) => !v)} style={styles.toggle} testID="sim-offer-toggle">
        <View style={styles.grow}>
          <AppText style={styles.line} testID="sim-offer-give-line"><AppText style={[styles.lineLabel, { color: colors.textTertiary }]}>Give </AppText>{simOfferSideLine(item.you_give)}</AppText>
          <AppText style={styles.line} testID="sim-offer-get-line"><AppText style={[styles.lineLabel, { color: colors.success }]}>Get </AppText>{simOfferSideLine(item.you_get)}</AppText>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={colors.textTertiary} />
      </Pressable>
      <Collapse open={open} testID="sim-offer-details">
        <View style={styles.details}>
          <SimOfferSide label="You give" tone="muted" assets={item.you_give} onOpenPlayer={onOpenPlayer} />
          <View style={styles.swap}><Icon name="swap" size="lg" color={colors.accent} /></View>
          <SimOfferSide label="You get" tone="success" assets={item.you_get} onOpenPlayer={onOpenPlayer} />
        </View>
      </Collapse>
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
        <View style={styles.grow}><Button size="sm" label="Accept" loading={btn.acceptLoading} disabled={btn.acceptDisabled} onPress={() => onRespond(item, 'accept')} /></View>
        <View style={styles.grow}><Button size="sm" variant="secondary" label="Counter" disabled={btn.counterDisabled} onPress={() => onCounter(item)} /></View>
        <View style={styles.grow}><Button size="sm" variant="secondary" label="Decline" loading={btn.declineLoading} disabled={btn.declineDisabled} onPress={() => onRespond(item, 'decline')} /></View>
      </View>
    </GlassCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    grow: { flex: 1, minWidth: 0 },
    nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
    head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    title: { fontSize: FS.titleSm, fontWeight: '800', color: colors.textPrimary },
    caption: { fontSize: FS.caption, color: colors.textTertiary, textAlign: 'center' },
    note: { fontSize: FS.bodySm, fontStyle: 'italic', color: colors.textSecondary },
    eyebrow: { fontSize: FS.label, fontWeight: '800', letterSpacing: 0.1 },
    toggle: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44, padding: spacing.md, borderRadius: radii.md, backgroundColor: colors.glassInset },
    line: { fontSize: FS.bodySm, color: colors.textPrimary },
    lineLabel: { fontWeight: '800' },
    details: { gap: spacing.sm },
    side: { minWidth: 0, gap: spacing.sm, padding: spacing.md, borderRadius: radii.md, backgroundColor: colors.glassInset },
    faces: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: spacing.md },
    swap: { alignSelf: 'center' },
    face: { alignItems: 'center', gap: 2 },
    faceName: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary, textAlign: 'center' },
    chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
    roomWarn: { fontSize: FS.caption, fontWeight: '700' },
    buttons: { flexDirection: 'row', gap: spacing.sm },
  });
}
