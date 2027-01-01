import React, { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import CompactPlayerCard from './CompactPlayerCard';
import OvrGauge from './OvrGauge';
import { useThemeMode } from '../context/ThemeModeContext';
import PickAvatar from './PickAvatar';
import { PickTap } from './PlayerOpenContext';
import { toneColor } from './FairnessMeterRow';
import { SkeletonTradeCard } from './Skeleton';
import { avatarSize, fairnessMeter, type FairnessMeter, type PlayerMode, type PlayerRef } from '../lib/playerAnatomy';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import { Collapse, PresenceSwap } from './Presence';
import TradeResolvedRow from './TradeResolvedRow';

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
export function TradeAssetCard({ asset: a, mode, stacked = false }: { asset: TradeCardAsset; mode: PlayerMode; /** Narrow two-column sides: name / pick label on one line, badge or detail left and ring + value right-aligned below. */ stacked?: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (a.player) {
    return (
      <CompactPlayerCard
        player={a.player}
        shortName
        stacked={stacked}
        compact
        onOpen={a.onPress}
        nonInteractive={a.nonInteractive}
        detail={a.detail}
        trailing={
          mode === 'desk' && (a.value != null || a.ovr != null) ? (
            <>
              {a.ovr != null ? <OvrGauge rating={a.ovr} size="sm" /> : null}
              {a.value != null ? <AppText style={styles.value}>{Math.round(a.value).toLocaleString('en-US')}</AppText> : null}
            </>
          ) : undefined
        }
      />
    );
  }
  const value = mode === 'desk' && a.value != null ? Math.round(a.value).toLocaleString('en-US') : null;
  return (
    <PickTap label={a.pickLabel ?? ''} id={a.pickId} detail={a.pickDetail} onOpen={a.onOpenPick} nonInteractive={a.nonInteractive}>
      {stacked ? (
        <View style={styles.pickStack} testID="trade-pick-row">
          <View style={[styles.pickRow, styles.pickRowTight]}>
            <PickAvatar label={a.pickLabel} size={avatarSize('row')} />
            <AppText style={[styles.pick, styles.pickFlex]} numberOfLines={1}>{a.pickLabel}</AppText>
          </View>
          <View style={styles.pickFoot}>
            <AppText style={[styles.pickDetail, styles.pickFlex]} numberOfLines={1}>{a.pickDetail ?? ''}</AppText>
            {value ? <AppText style={styles.value}>{value}</AppText> : null}
          </View>
        </View>
      ) : (
        <View style={styles.pickRow} testID="trade-pick-row">
          <PickAvatar label={a.pickLabel} size={avatarSize('row')} />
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

/**
 * Trade card (idea / offer / inbox): compact player cards on a give and a get side, a fairness meter row, and details
 * that expand in place. `mode="sim"` shows plain words, never the hidden value. Twin of web ui/TradeCompactCard.tsx.
 */
export default function TradeCompactCard({
  title,
  give,
  get,
  mode = 'desk',
  verdictLabel,
  netValue,
  meta = [],
  note,
  children,
  defaultOpen = false,
  giveLabel = 'You send',
  getLabel = 'You get',
  testID = 'trade-compact-card',
  meter: meterOverride,
  resolved,
}: {
  title: ReactNode;
  give: TradeCardAsset[];
  get: TradeCardAsset[];
  mode?: PlayerMode;
  verdictLabel?: string | null;
  /** The server's net value for the trade (positive = you win); wins over the asset sums, which can miss pick values. */
  netValue?: number | null;
  meta?: string[];
  /** One short neutral line under the meta line (a trade idea's partner-fit reason). */
  note?: string | null;
  children?: ReactNode;
  defaultOpen?: boolean;
  giveLabel?: string;
  getLabel?: string;
  testID?: string;
  /** Replaces the computed fairness meter; null hides it (a card whose verdict is stated elsewhere, e.g. their counter). */
  meter?: FairnessMeter | null;
  /** The card was answered (accepted / declined): it collapses into one `TradeResolvedRow` instead of vanishing. */
  resolved?: { kind: 'accepted' | 'declined'; label: string } | null;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(defaultOpen);
  const sum = (xs: TradeCardAsset[]) => xs.reduce((n, a) => n + (a.value ?? 0), 0);
  const meter = meterOverride === undefined ? fairnessMeter(sum(give), sum(get), mode, netValue) : meterOverride;
  const hasBody = children != null && children !== false;
  const side = (label: string, assets: TradeCardAsset[]) => (
    <View style={styles.side}>
      <AppText style={styles.kicker}>{label}</AppText>
      {assets.map((a) => (
        <TradeAssetCard key={a.key} asset={a} mode={mode} />
      ))}
    </View>
  );
  return (
    <View style={styles.card} testID={testID}>
      <PresenceSwap swapKey={resolved ? 'resolved' : 'open'} style={{ gap: spacing.sm }}>
      {resolved ? <TradeResolvedRow kind={resolved.kind} label={resolved.label} /> : <>
      <View>{typeof title === 'string' ? <AppText style={styles.title}>{title}</AppText> : title}</View>
      {note ? <AppText style={styles.note} testID="trade-idea-partner-fit">Their side: {note}</AppText> : null}
      {side(giveLabel, give)}
      {side(getLabel, get)}
      {/* ONE plain verdict line: the fairness read in words (green when it favours you, otherwise plain), then the short facts. */}
      {meter || meta.length > 0 ? (
        <AppText style={styles.meta} testID="fairness-meter" accessibilityLabel={meter && verdictLabel && mode === 'desk' ? `${meter.description}. Market read: ${verdictLabel}` : meter?.description}>
          {meter ? <AppText style={[styles.verdict, { color: meter.tone === 'success' ? toneColor('success', colors) : colors.textPrimary }]} testID="fairness-label">{meter.label}</AppText> : null}
          {meta.length > 0 ? `${meter ? ' · ' : ''}${meta.join(' · ')}` : null}
        </AppText>
      ) : null}
      {hasBody ? (
        <>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((v) => !v)} style={styles.toggle}>
            <AppText style={styles.toggleText}>{open ? 'Hide details' : 'Show details'}</AppText>
          </Pressable>
          <Collapse open={open}>
            <View style={{ gap: spacing.md }}>{children}</View>
          </Collapse>
        </>
      ) : null}
      </>}
      </PresenceSwap>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: { gap: spacing.md, padding: spacing.md, backgroundColor: colors.glass, borderColor: colors.glassBorder, borderWidth: 1, borderRadius: radii.tile },
    title: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    meta: { fontSize: FS.label, color: colors.textSecondary },
    verdict: { fontSize: FS.label, fontWeight: '600' },
    note: { fontSize: FS.caption, color: colors.textSecondary },
    side: { gap: 2 },
    kicker: { fontSize: FS.label, fontWeight: '600', color: colors.textSecondary },
    value: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    pickRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
    pickText: { flex: 1, minWidth: 0 },
    pickRowTight: { minHeight: 0 },
    pickFlex: { flex: 1, minWidth: 0 },
    pickStack: { gap: 2, paddingVertical: 2 },
    pickFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    pick: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    pickDetail: { fontSize: FS.caption, color: colors.textSecondary },
    toggle: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
    toggleText: { fontSize: FS.label, fontWeight: '600', color: colors.accent },
  });
}

/** The loading silhouette of a `TradeCompactCard` (title, give and get avatar rows, meter). */
export function TradeCompactCardSkeleton({ assets = 2 }: { assets?: number }) {
  return <SkeletonTradeCard assets={assets} />;
}
