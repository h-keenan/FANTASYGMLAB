import React, { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import CompactPlayerCard from './CompactPlayerCard';
import GlassCard from './GlassCard';
import Icon from './Icon';
import OvrGauge from './OvrGauge';
import PickAvatar from './PickAvatar';
import PlayerAvatar from './PlayerAvatar';
import { PickTap } from './PlayerOpenContext';
import { SkeletonTradeCard } from './Skeleton';
import { Collapse, PresenceSwap } from './Presence';
import TradeResolvedRow from './TradeResolvedRow';
import { useThemeMode } from '../context/ThemeModeContext';
import { AVATAR_BASE_SIZE, type PlayerMode, type PlayerRef } from '../lib/playerAnatomy';
import {
  TRADE_CARD,
  tradeListRowText,
  tradeListValue,
  tradeSideLabels,
  tradeSideTotal,
  tradeValueLine,
  tradeVerdictWords,
  type TradeKind,
  type TradeSideLabels,
  type ValueTone,
} from '../lib/tradeCard';
import { fontWeights, radii, spacing, type ThemeColors, FS } from '../theme';

export interface TradeCardAsset {
  key: string;
  player?: PlayerRef;
  pickLabel?: string;
  detail?: string | null;
  /** Desk only. */
  value?: number | null;
  /** Desk only. */
  ovr?: number | null;
  /** Overrides the default tap (the shared opener: Desk quick view, or the sim's sheet inside Fantasy Sim). */
  onPress?: () => void;
  /** A pick: its id (the sim pick sheet), detail line and an override opener. */
  pickId?: string;
  pickDetail?: string | null;
  onOpenPick?: () => void;
  /** Opt out of the tap, with the reason (a picker row that selects). */
  nonInteractive?: string;
  /** Rendered under the card (an injury timing note on the Trade Analyzer). */
  footer?: ReactNode;
}

/** One asset as a compact player card (avatar included, tap opens the sheet) or a pick row with the round pick avatar. Shared by the trade card and the builder. */
export function TradeAssetCard({
  asset: a,
  mode,
  stacked = false,
  row = false,
}: {
  asset: TradeCardAsset;
  mode: PlayerMode;
  /** Narrow two-column sides: name / pick label on one line, badge or detail left and ring + value right-aligned below. */
  stacked?: boolean;
  /** The module 3 row the trade card uses: photo 44, full name, 64 high, the value at the right. */
  row?: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (a.player) {
    return (
      <CompactPlayerCard
        player={a.player}
        shortName={!row}
        stacked={stacked}
        compact={!row}
        onOpen={a.onPress}
        nonInteractive={a.nonInteractive}
        detail={a.detail}
        trailing={
          mode === 'desk' && (a.value != null || (a.ovr != null && !row)) ? (
            <>
              {a.ovr != null && !row ? <OvrGauge rating={a.ovr} size="sm" /> : null}
              {a.value != null ? <AppText style={row ? styles.valueRow : styles.value}>{Math.round(a.value).toLocaleString('en-US')}</AppText> : null}
            </>
          ) : undefined
        }
      />
    );
  }
  const value = mode === 'desk' && a.value != null ? Math.round(a.value).toLocaleString('en-US') : null;
  if (row) {
    return (
      <PickTap label={a.pickLabel ?? ''} id={a.pickId} detail={a.pickDetail} onOpen={a.onOpenPick} nonInteractive={a.nonInteractive}>
        <View style={styles.pickRowFull} testID="trade-pick-row">
          <PickAvatar label={a.pickLabel} size={TRADE_CARD.photo} />
          <View style={styles.pickText}>
            <AppText style={styles.pickName}>{a.pickLabel}</AppText>
            <AppText style={styles.pickDetail}>{a.pickDetail || 'Draft pick'}</AppText>
          </View>
          {value ? <AppText style={styles.valueRow}>{value}</AppText> : null}
        </View>
      </PickTap>
    );
  }
  return (
    <PickTap label={a.pickLabel ?? ''} id={a.pickId} detail={a.pickDetail} onOpen={a.onOpenPick} nonInteractive={a.nonInteractive}>
      {stacked ? (
        <View style={styles.pickStack} testID="trade-pick-row">
          <View style={[styles.pickRow, styles.pickRowTight]}>
            <PickAvatar label={a.pickLabel} size={AVATAR_BASE_SIZE.row} />
            <AppText style={[styles.pick, styles.pickFlex]} numberOfLines={1}>{a.pickLabel}</AppText>
          </View>
          <View style={styles.pickFoot}>
            <AppText style={[styles.pickDetail, styles.pickFlex]} numberOfLines={1}>{a.pickDetail ?? ''}</AppText>
            {value ? <AppText style={styles.value}>{value}</AppText> : null}
          </View>
        </View>
      ) : (
        <View style={styles.pickRow} testID="trade-pick-row">
          <PickAvatar label={a.pickLabel} size={AVATAR_BASE_SIZE.row} />
          <View style={styles.pickText}>
            <AppText style={styles.pick} numberOfLines={1}>{a.pickLabel}</AppText>
            {a.pickDetail ? <AppText style={styles.pickDetail} numberOfLines={1}>{a.pickDetail}</AppText> : null}
          </View>
          {value ? <AppText style={styles.value}>{value}</AppText> : null}
        </View>
      )}
    </PickTap>
  );
}

function valueColor(tone: ValueTone, colors: ThemeColors): string {
  return tone === 'positive' ? colors.successText : tone === 'neutral' ? colors.textSecondary : colors.textTertiary;
}

/** One side of a deal: the label (green for what you get) with its total at the right, then the module 3 rows. Used by the card, and by every place that shows the two sides without a verdict. */
export function TradeSide({ label, assets, mode = 'desk', tone, emptyText = 'None selected' }: { label: string; assets: TradeCardAsset[]; mode?: PlayerMode; tone: 'get' | 'send'; emptyText?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const total = mode === 'desk' ? tradeSideTotal(assets.map((a) => a.value)) : null;
  const color = tone === 'get' ? colors.successText : colors.textSecondary;
  return (
    <View testID={`trade-side-${label.toLowerCase().replace(/\s+/g, '-')}`}>
      <View style={styles.sideHead}>
        <AppText style={[styles.sideLabel, { color }]}>{label}</AppText>
        {total ? <AppText style={[styles.sideLabel, { color }]} testID="trade-side-total">{total}</AppText> : null}
      </View>
      {assets.length === 0 ? <AppText style={styles.empty}>{emptyText}</AppText> : null}
      {assets.map((a, i) => (
        <View key={a.key} style={i > 0 ? styles.divided : undefined}>
          <TradeAssetCard asset={a} mode={mode} row />
          {a.footer ? <View style={styles.footer}>{a.footer}</View> : null}
        </View>
      ))}
    </View>
  );
}

/**
 * THE trade card (twin of web-next/src/components/ui/TradeCard.tsx; facts in lib/tradeCard.ts). Every place that draws one deal uses it:
 * a trade idea, an offer, a Fantasy Sim offer (solo and friends leagues), a counter, a past trade. Top: the other team (`partner`, the
 * caller's own tap target for the team sheet) and one muted line. Title: the verdict in words (22, from the server's band only), under it
 * "+400 value for you" (green) or "-60 value for you" (muted, never red) or "Even value"; a missing number leaves the line out. Then
 * "You get" first with its total, "You send" under it, the plain reason, one quiet note, the buttons of the page (`actions`, 44) and
 * "Details" when the page has more to show. No bars, no scale, no colour stripe. `bare` drops the glass surface for a card inside another.
 */
export default function TradeCard({
  partner,
  partnerLine,
  title,
  verdict,
  kind = 'idea',
  net,
  get,
  send,
  labels,
  mode = 'desk',
  reason,
  note,
  actions,
  children,
  defaultOpen = false,
  detailsLabel = 'Details',
  testID = 'trade-card',
  bare = false,
  resolved,
}: {
  partner?: ReactNode;
  /** One muted line under the team name (record and need, or when an offer ends). Only when the data exists. */
  partnerLine?: string | null;
  /** The words of the title when the page has its own ("Their counter"); otherwise the verdict band is put into words. */
  title?: string | null;
  verdict?: string | null;
  kind?: TradeKind;
  /** The server's net value for the deal (positive = you win). Null or missing: no value line. */
  net?: number | null;
  get: TradeCardAsset[];
  send: TradeCardAsset[];
  labels?: TradeSideLabels;
  mode?: PlayerMode;
  reason?: ReactNode;
  note?: string | null;
  /** The buttons of the page (share, accept, counter). The card adds "Details" beside them when it has children. */
  actions?: ReactNode;
  children?: ReactNode;
  defaultOpen?: boolean;
  detailsLabel?: string;
  testID?: string;
  bare?: boolean;
  /** The card was answered (accepted / declined): it collapses into one `TradeResolvedRow`. */
  resolved?: { kind: 'accepted' | 'declined'; label: string } | null;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(defaultOpen);
  const words = title ?? tradeVerdictWords(verdict, kind);
  const value = tradeValueLine(net);
  const side = labels ?? tradeSideLabels();
  const hasBody = children != null && children !== false;
  const inner = (
    <PresenceSwap swapKey={resolved ? 'resolved' : 'open'} style={{ gap: spacing.md }}>
      {resolved ? <TradeResolvedRow kind={resolved.kind} label={resolved.label} /> : <>
      {partner || partnerLine ? (
        <View style={styles.partnerBlock} testID="trade-card-partner">
          {partner}
          {partnerLine ? <AppText style={styles.partnerLine} testID="trade-card-meta">{partnerLine}</AppText> : null}
        </View>
      ) : null}
      {words || value ? (
        <View style={styles.titleBlock}>
          {words ? <AppText style={styles.title} accessibilityRole="header" testID="trade-card-title">{words}</AppText> : null}
          {value ? <AppText style={[styles.valueLine, { color: valueColor(value.tone, colors) }]} testID="trade-card-value">{value.text}</AppText> : null}
        </View>
      ) : null}
      <View style={{ gap: spacing.xs }}>
        {/* A deal between other teams has no "yours": both labels are neutral. */}
        <TradeSide label={side.get} assets={get} mode={mode} tone={labels ? 'send' : 'get'} />
        <TradeSide label={side.send} assets={send} mode={mode} tone="send" />
      </View>
      {reason ? (typeof reason === 'string' ? <AppText style={styles.reason} testID="trade-card-reason">{reason}</AppText> : <View testID="trade-card-reason">{reason}</View>) : null}
      {note ? <AppText style={styles.note} testID="trade-card-note">{note}</AppText> : null}
      {actions || hasBody ? (
        <View style={styles.actions} testID="trade-card-actions">
          {actions}
          {hasBody ? <Button label={open ? 'Hide details' : detailsLabel} variant="secondary" size="sm" expanded={open} onPress={() => setOpen((v) => !v)} style={styles.actionFlex} /> : null}
        </View>
      ) : null}
      {hasBody ? (
        <Collapse open={open}>
          <View style={{ gap: spacing.md }}>{children}</View>
        </Collapse>
      ) : null}
      </>}
    </PresenceSwap>
  );
  if (bare) return <View testID={testID}>{inner}</View>;
  return (
    <GlassCard padding="lg" testID={testID}>
      {inner}
    </GlassCard>
  );
}

export interface TradeListItem {
  key: string;
  /** The main player you get: his photo leads the row. A pick (`pickLabel`) leads with the round badge. */
  lead: PlayerRef | null;
  pickLabel?: string | null;
  get: readonly (string | null | undefined)[];
  send: readonly (string | null | undefined)[];
  team?: string | null;
  net: number | null | undefined;
  /** The full card, shown in place under the row when it is tapped. */
  card: ReactNode;
  /** A note that stays visible under the row. */
  below?: ReactNode;
  defaultOpen?: boolean;
}

/**
 * One row of a list of deals (More ideas, All trades, finder results): the main player's photo (48), "Get X", "Send Y, Z", the team,
 * the value and a chevron; a tap opens the full `TradeCard` in place. A list that scrolls row by row (a FlatList) gives each row its
 * `place` so the rows together read as ONE glass card (`first` / `middle` / `last`, or `only`).
 */
export function TradeListRow({ item, place = 'only' }: { item: TradeListItem; place?: 'first' | 'middle' | 'last' | 'only' }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(Boolean(item.defaultOpen));
  const text = tradeListRowText(item.get, item.send);
  const value = tradeListValue(item.net);
  const top = place === 'first' || place === 'only';
  const bottom = place === 'last' || place === 'only';
  return (
    <View style={[styles.listRow, top && styles.listTop, bottom && styles.listBottom, !top && styles.listDivider]} testID="trade-list-row">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={[text.get, text.send, item.team].filter(Boolean).join('. ')}
        onPress={() => setOpen((v) => !v)}
        style={styles.listPress}
      >
        {item.lead ? (
          <PlayerAvatar playerId={item.lead.id ?? undefined} tier={item.lead.tier ?? undefined} name={item.lead.name} position={item.lead.position} team={item.lead.team} size={TRADE_CARD.listPhoto} />
        ) : (
          <PickAvatar label={item.pickLabel ?? undefined} size={TRADE_CARD.listPhoto} />
        )}
        <View style={styles.listText}>
          {text.get ? <AppText style={styles.listGet} testID="trade-list-get">{text.get}</AppText> : null}
          {text.send && !open ? <AppText style={styles.listSend} testID="trade-list-send">{text.send}</AppText> : null}
          {item.team && !open ? <AppText style={styles.listTeam}>{item.team}</AppText> : null}
        </View>
        {value ? (
          <View style={styles.listValue} testID="trade-list-value">
            <AppText style={[styles.listValueText, { color: valueColor(value.tone, colors) }]}>{value.text}</AppText>
            <AppText style={styles.listValueCap}>value</AppText>
          </View>
        ) : null}
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size="sm" color={colors.textTertiary} />
      </Pressable>
      {item.below ? <View style={styles.listBelow}>{item.below}</View> : null}
      <Collapse open={open}>
        <View style={styles.listCard}>{item.card}</View>
      </Collapse>
    </View>
  );
}

/** A short list of deals as ONE glass card of rows (every row in view at once). For a FlatList, render `TradeListRow` per item with its `place`. */
export function TradeListCard({ items, testID = 'trade-list' }: { items: TradeListItem[]; testID?: string }) {
  if (items.length === 0) return null;
  return (
    <View testID={testID}>
      {items.map((item, i) => (
        <TradeListRow key={item.key} item={item} place={items.length === 1 ? 'only' : i === 0 ? 'first' : i === items.length - 1 ? 'last' : 'middle'} />
      ))}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    partnerBlock: { gap: 2 },
    partnerLine: { fontSize: FS.label, color: colors.textTertiary },
    titleBlock: { gap: 2 },
    title: { fontSize: TRADE_CARD.title, lineHeight: 28, fontWeight: '700', color: colors.textPrimary },
    valueLine: { fontSize: FS.body, fontWeight: '600', fontVariant: ['tabular-nums'] },
    reason: { fontSize: FS.body, lineHeight: 22, color: colors.textPrimary },
    note: { fontSize: FS.label, color: colors.textTertiary },
    actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    actionFlex: { flexGrow: 1, flexBasis: 120 },
    sideHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm, minHeight: 28 },
    sideLabel: { fontSize: FS.body, fontWeight: '600', fontVariant: ['tabular-nums'] },
    empty: { fontSize: FS.label, color: colors.textTertiary, paddingVertical: spacing.sm },
    divided: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    footer: { paddingBottom: spacing.sm },
    pickRowFull: { minHeight: TRADE_CARD.rowMin, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    pickName: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    valueRow: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    value: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    pickRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
    pickText: { flex: 1, minWidth: 0 },
    pickRowTight: { minHeight: 0 },
    pickFlex: { flex: 1, minWidth: 0 },
    pickStack: { gap: 2, paddingVertical: 2 },
    pickFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    pick: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    pickDetail: { fontSize: FS.caption, color: colors.textSecondary },
    listRow: { backgroundColor: colors.glass, borderColor: colors.glassBorder, borderLeftWidth: 1, borderRightWidth: 1, paddingHorizontal: spacing.md },
    listTop: { borderTopWidth: 1, borderTopLeftRadius: radii.lg, borderTopRightRadius: radii.lg },
    listBottom: { borderBottomWidth: 1, borderBottomLeftRadius: radii.lg, borderBottomRightRadius: radii.lg, marginBottom: spacing.md },
    listDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    listPress: { minHeight: TRADE_CARD.rowMin, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm },
    listText: { flex: 1, minWidth: 0 },
    listGet: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    listSend: { fontSize: FS.label, color: colors.textSecondary },
    listTeam: { fontSize: FS.label, color: colors.textTertiary },
    listValue: { alignItems: 'flex-end' },
    listValueText: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold, fontVariant: ['tabular-nums'] },
    listValueCap: { fontSize: FS.label, color: colors.textTertiary },
    listBelow: { paddingLeft: TRADE_CARD.listPhoto + spacing.md, paddingBottom: spacing.sm },
    listCard: { paddingTop: spacing.xs, paddingBottom: spacing.md },
  });
}

/** The loading silhouette of a `TradeCard` (partner, give and get avatar rows). */
export function TradeCompactCardSkeleton({ assets = 2 }: { assets?: number }) {
  return <SkeletonTradeCard assets={assets} />;
}
