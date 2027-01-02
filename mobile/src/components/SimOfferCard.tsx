import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import Delta from './Delta';
import { PlayerBadge } from './PlayerBadge';
import { SimFaceTile } from './SimHomeParts';
import { SimTeamLink, simToneColor } from './SimGameParts';
import Tag from './Tag';
import ToneBadge from './ToneBadge';
import TradeCard, { TradeAssetCard, type TradeCardAsset } from './TradeCard';
import { tradeJoin } from '../lib/tradeCard';
import { simScaleAsset } from '../lib/tradeScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { TRADES_AI_TAG } from '../lib/simFriendTrades';
import { simIsPick, simPickShortLabel, simPickViaLine, type SimGamePlayer, type SimInboxItem, type SimLeagueRosterTeam, type SimPickAsset, type SimTradeAsset } from '../lib/simGame';
import { simFaceMeta, simOfferChips, simOfferExpiry, simOfferMessage } from '../lib/simHomeView';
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

/** One sim player or pick as a trade card row (the face, "KC · Proj 14.2", a tap that opens the sim's player sheet). */
export function simTradeCardAsset(p: SimTradeAsset, onOpenPlayer?: (p: SimGamePlayer) => void): TradeCardAsset {
  if (simIsPick(p)) return pickAsset(p);
  const a = simScaleAsset(p);
  return { key: a.key, player: a.player, detail: a.detail, onPress: onOpenPlayer ? () => onOpenPlayer(p as SimGamePlayer) : undefined };
}

/**
 * One offer in Fantasy Sim, solo and friends leagues (the same component serves both): the shared trade card (components/TradeCard.tsx)
 * with who is asking (crest, name, when it ends), the two sides (you get first), their note and the chips that say what it does to your
 * roster, then Accept / Counter / Decline. The sim shows no hidden value, so there is no verdict and no number. Mirrors web SimOfferCard.
 */
export function SimOfferCard({ item, week, me, partner, busy, busyAction = null, canTrade, roomSpots = 0, onRespond, onCounter, onOpenPlayer }: { item: SimInboxItem; week: number; me?: SimLeagueRosterTeam; partner?: SimLeagueRosterTeam; busy: boolean; /** Which button was tapped, so only that one spins; every button is blocked while `busy`. */ busyAction?: 'accept' | 'decline' | null; canTrade: boolean; /** Open roster spots accepting needs and you lack. */ roomSpots?: number; onRespond: (item: SimInboxItem, action: 'accept' | 'decline') => void; onCounter: (item: SimInboxItem) => void; onOpenPlayer: (p: SimGamePlayer) => void; /** Kept for callers that pass it; the card always shows both sides. */ defaultOpen?: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  // An offer made in a draft ends by itself when a pick in it is used or a player in it moves: Accept and Counter stop, Decline stays to clear it.
  const ended = item.draft != null && !item.draft.open;
  const btn = { ...simOfferButtonState(busy, busyAction, canTrade && !ended), ...(ended ? { declineDisabled: busy } : {}) };
  const note = ended ? item.draft?.ended_text : item.draft?.ends_text;
  const chips = simOfferChips(item, me, partner);
  const quote = simOfferMessage(item);
  // A person's team has no AI persona: only an AI team (or a solo game's team) shows one.
  const meta = partner && item.from.is_ai !== false ? [partner.persona.label, partner.record ? `#${partner.power_rank}` : null].filter(Boolean).join(' \u00b7 ') : null;
  const line = tradeJoin([item.draft ? null : simOfferExpiry(item.expires_week, week), meta], ' \u00b7 ');
  const hasReason = Boolean(quote) || chips.length > 0 || roomSpots > 0 || Boolean(note);
  return (
    <View testID="sim-offer-card">
      <TradeCard
        testID="sim-offer-trade"
        mode="sim"
        kind="offer"
        partner={
          <View style={styles.head}>
            <SimTeamLink teamId={item.from.team_id} name={item.from.name} size="card" hideName />
            <View style={styles.nameRow}>
              <AppText style={styles.title}>{item.from.name}</AppText>
              {item.from.is_ai ? <Tag label={TRADES_AI_TAG} /> : null}
              {item.kind === 'counter' ? <Tag label="Counter offer" tone="accent" /> : null}
              {item.via_block ? <PlayerBadge kind="block" detail="yours" /> : null}
            </View>
          </View>
        }
        partnerLine={line}
        get={item.you_get.map((a) => simTradeCardAsset(a, onOpenPlayer))}
        send={item.you_give.map((a) => simTradeCardAsset(a, onOpenPlayer))}
        reason={
          hasReason ? (
            <View style={styles.reasonStack}>
              {quote ? <AppText style={styles.note}>{`\u201c${quote}\u201d`}</AppText> : null}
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
              {note ? <AppText style={styles.caption} testID="sim-offer-draft-note" accessibilityRole={ended ? 'alert' : undefined}>{note}</AppText> : null}
            </View>
          ) : null
        }
        actions={
          <View style={styles.buttons}>
            <View style={styles.grow}><Button size="sm" label="Accept" loading={btn.acceptLoading} disabled={btn.acceptDisabled} onPress={() => onRespond(item, 'accept')} /></View>
            <View style={styles.grow}><Button size="sm" variant="secondary" label="Counter" disabled={btn.counterDisabled} onPress={() => onCounter(item)} /></View>
            <View style={styles.grow}><Button size="sm" variant="secondary" label="Decline" loading={btn.declineLoading} disabled={btn.declineDisabled} onPress={() => onRespond(item, 'decline')} /></View>
          </View>
        }
      />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    grow: { flex: 1, minWidth: 0 },
    nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
    head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    title: { fontSize: FS.titleSm, fontWeight: '800', color: colors.textPrimary },
    caption: { fontSize: FS.caption, color: colors.textSecondary },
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
    buttons: { flexDirection: 'row', gap: spacing.sm, width: '100%' },
    reasonStack: { gap: spacing.sm },
  });
}
