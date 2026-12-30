import React, { useMemo, useState, type ReactNode } from 'react';
import { useRoute } from '@react-navigation/native';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import AccentCard from './AccentCard';
import AppText from './AppText';
import Button from './Button';
import CompactPlayerCard from './CompactPlayerCard';
import PlayerAccordionRow from './PlayerAccordionRow';
import { SkeletonRegion, SkeletonStatusHeader } from './Skeleton';
import { useThemeMode } from '../context/ThemeModeContext';
import { chipsFromStatus } from '../lib/appHeader';
import { useHeaderContext } from '../lib/headerChips';
import {
  statusAttentionAria,
  statusHeaderModel,
  type StatusAttentionItem,
  type StatusHeaderModel,
  type StatusMiniStat,
  type StatusRing,
  type StatusTone,
} from '../lib/statusHeader';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import TextWithArrow from './TextWithArrow';

/**
 * THE players-first status header (docs/ui-patterns.md, "StatusHeader"; twin of web-next/src/components/ui/StatusHeader.tsx):
 * status ring + up to three mini stats, a short "Needs your attention" list of player rows (the shared
 * PlayerIdentityRow, so every row has an avatar), then the one primary action in cyan, then optional CompactModules
 * (`children`). The page hands it a StatusHeaderModel built by lib/statusHeader.ts. Gold is never used here.
 *
 * Navigation: the shared model carries web hrefs; on the app the page puts a route NAME in `href` (e.g. "Matchup") and
 * handles it in `onOpen(href)`.
 */

function toneColor(tone: StatusTone | undefined, colors: ThemeColors): string {
  switch (tone) {
    case 'success': return colors.success;
    case 'danger': return colors.danger;
    case 'warning': return colors.warning;
    case 'accent': return colors.accent;
    case 'muted': return colors.textTertiary;
    default: return colors.textPrimary;
  }
}

export function StatusRingMark({ ring, size = 54 }: { ring: StatusRing; size?: number }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const stroke = 5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const center = size / 2;
  return (
    <View style={{ width: size, height: size }} accessible accessibilityRole="image" accessibilityLabel={ring.label} testID="status-ring">
      <Svg width={size} height={size}>
        <Circle cx={center} cy={center} r={r} fill="none" stroke={colors.border} strokeWidth={stroke} />
        {ring.pct != null ? (
          <Circle
            cx={center}
            cy={center}
            r={r}
            fill="none"
            stroke={toneColor(ring.tone, colors)}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${(c * ring.pct) / 100} ${c}`}
            rotation={-90}
            originX={center}
            originY={center}
          />
        ) : null}
      </Svg>
      <View style={[StyleSheet.absoluteFillObject, styles.ringCenter]} pointerEvents="none">
        <AppText style={styles.ringText} numberOfLines={1}>
          {ring.center}
        </AppText>
      </View>
    </View>
  );
}

function MiniStat({ stat, onOpen }: { stat: StatusMiniStat; onOpen?: (href: string) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const body = (
    <>
      <AppText style={styles.statLabel}>
        {stat.label}
      </AppText>
      <AppText style={[styles.statValue, { color: toneColor(stat.tone, colors) }]}>
        {stat.value}
      </AppText>
    </>
  );
  if (stat.href && onOpen) {
    const href = stat.href;
    return (
      <Pressable accessibilityRole="link" accessibilityLabel={`${stat.label}: ${stat.value}`} onPress={() => onOpen(href)} style={styles.stat} testID={`status-stat-${stat.key}`}>
        {body}
      </Pressable>
    );
  }
  return (
    <View style={styles.stat} accessible accessibilityLabel={`${stat.label}: ${stat.value}`} testID={`status-stat-${stat.key}`}>
      {body}
    </View>
  );
}

function AttentionRow({ item, first, onOpen }: { item: StatusAttentionItem; first: boolean; onOpen?: (href: string) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const href = item.href;
  const hasDetail = Boolean(item.detail);
  const player = { id: item.playerId, name: item.name, position: item.position, team: item.team, tier: item.tier };
  const label = hasDetail ? `${statusAttentionAria(item)}. ${open ? 'Collapse' : 'Expand'}` : statusAttentionAria(item);
  // The shared player anatomy: PlayerAccordionRow (avatar slot included) when there is a sentence to expand, otherwise a
  // CompactPlayerCard that opens its href. One key figure (or one grade) sits at the right edge.
  if (hasDetail) {
    const trailingFact = item.grade
      ? { key: 'grade', label: 'GRADE', value: item.grade, tone: 'accent' as const }
      : item.stat
        ? { key: 'stat', label: item.stat.label, value: item.stat.value, tone: item.stat.tone === 'success' ? ('success' as const) : item.stat.tone === 'danger' ? ('danger' as const) : item.stat.tone === 'warning' ? ('warning' as const) : undefined }
        : null;
    return (
      <View style={[styles.attentionRow, !first && styles.attentionDivider]} testID="status-attention-row" accessibilityLabel={label}>
        <PlayerAccordionRow player={player} mode={item.grade ? 'sim' : 'desk'} metaText={item.meta} trailingFact={trailingFact} open={open} onToggle={() => setOpen(!open)}>
          <AppText style={styles.detailText}>{item.detail}</AppText>
          {href && onOpen ? (
            <Pressable accessibilityRole="link" onPress={() => onOpen(href)} style={styles.openLink}>
              <TextWithArrow style={styles.link}>Open</TextWithArrow>
            </Pressable>
          ) : null}
        </PlayerAccordionRow>
      </View>
    );
  }
  const card = (
    <CompactPlayerCard
      player={player}
      detail={item.meta}
      trailing={
        item.grade || item.stat ? (
          <View style={styles.figure}>
            <AppText style={styles.figureValue}>{item.grade ?? item.stat?.value}</AppText>
            <AppText style={styles.figureCaption}>{item.grade ? 'GRADE' : item.stat?.label}</AppText>
          </View>
        ) : undefined
      }
    />
  );
  return (
    <View style={[styles.attentionRow, !first && styles.attentionDivider]} testID="status-attention-row" accessibilityLabel={label}>
      {href && onOpen ? (
        <Pressable accessibilityRole="button" onPress={() => onOpen(href)} style={styles.rowMain}>
          {card}
        </Pressable>
      ) : (
        <View style={styles.rowMain}>{card}</View>
      )}
    </View>
  );
}

export default function StatusHeader({
  model: raw,
  attentionTitle = 'Needs your attention',
  badge,
  lead,
  headerHref,
  onOpen,
  onAction,
  actionLoading = false,
  testID = 'status-header',
  headerChips = true,
  children,
}: {
  model: StatusHeaderModel;
  attentionTitle?: string;
  /** A small pill beside the kicker (archetype, status). */
  badge?: ReactNode;
  /** Team identity shown before the headline (Fantasy Sim Home: the user's team logo). */
  lead?: ReactNode;
  /** Makes the ring + headline block tappable (Today: the matchup). */
  headerHref?: string;
  /** Opens an `href` (a route name on the app). */
  onOpen?: (href: string) => void;
  /** Handles a primary action that has an `actionKey` instead of an href (the sim switches tabs). */
  onAction?: (actionKey: string) => void;
  actionLoading?: boolean;
  testID?: string;
  /** Publish the ring and mini stats to the app header ribbon (default, like web). A page whose body already shows those numbers (the weekly recap) turns it off so they appear once. */
  headerChips?: boolean;
  /** CompactModules that follow the header. */
  children?: ReactNode;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const model = statusHeaderModel(raw);
  // The header's ribbon (twin of web's StatusHeader): the same glanceable facts, kept in view while the page scrolls.
  useHeaderContext(useRoute().key, headerChips ? chipsFromStatus(model) : []);
  const primary = model.primary;
  const top = (
    <>
      {lead}
      {model.ring ? <StatusRingMark ring={model.ring} /> : null}
      <View style={styles.topText}>
        <View style={styles.kickerRow}>
          <AppText style={styles.kicker}>{model.kicker}</AppText>
          {badge}
        </View>
        <AppText style={styles.headline} testID="status-headline">
          {model.headline}
        </AppText>
        {model.context ? (
          <AppText style={styles.context} testID="status-context">
            {model.context}
          </AppText>
        ) : null}
      </View>
    </>
  );
  return (
    <View style={styles.block} testID={testID}>
      <AccentCard accent={colors.accent}>
        {headerHref && onOpen ? (
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={[model.kicker, model.headline, model.context].filter(Boolean).join('. ')}
            onPress={() => onOpen(headerHref)}
            style={styles.top}
          >
            {top}
          </Pressable>
        ) : (
          <View style={styles.top}>{top}</View>
        )}
        {model.stats.length > 0 ? (
          <View style={styles.stats} testID="status-stats">
            {model.stats.map((stat) => (
              <MiniStat key={stat.key} stat={stat} onOpen={onOpen} />
            ))}
          </View>
        ) : null}
        {model.attention.length > 0 ? (
          <View testID="status-attention">
            <AppText style={styles.kickerMuted}>{attentionTitle}</AppText>
            {model.attention.map((item, index) => (
              <AttentionRow key={item.key} item={item} first={index === 0} onOpen={onOpen} />
            ))}
          </View>
        ) : null}
        {primary ? (
          <Button
            label={primary.label}
            variant="primary"
            loading={actionLoading}
            onPress={() => {
              if (primary.href) onOpen?.(primary.href);
              else if (primary.actionKey) onAction?.(primary.actionKey);
            }}
          />
        ) : null}
      </AccentCard>
      {children}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    block: { gap: spacing.md },
    top: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44 },
    topText: { flex: 1, minWidth: 0, gap: 2 },
    kickerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    kicker: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.8, color: colors.accent },
    kickerMuted: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.8, color: colors.textTertiary },
    headline: { fontSize: FS.titleSm, fontWeight: '800', color: colors.textPrimary },
    context: { fontSize: FS.label, color: colors.textSecondary },
    ringCenter: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm },
    ringText: { fontSize: FS.bodySm, fontWeight: '800', color: colors.textPrimary },
    figure: { alignItems: 'flex-end' },
    figureValue: { fontSize: FS.bodyLg, fontWeight: '800', color: colors.textPrimary },
    figureCaption: { fontSize: FS.caption, fontWeight: '800', color: colors.textTertiary },
    stats: { flexDirection: 'row', gap: spacing.sm },
    stat: {
      flex: 1,
      minWidth: 0,
      minHeight: 44,
      justifyContent: 'center',
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    statLabel: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.8, color: colors.textTertiary },
    statValue: { fontSize: FS.bodyLg, fontWeight: '800' },
    attentionRow: { minHeight: 44 },
    attentionDivider: { borderTopWidth: 1, borderTopColor: colors.border },
    rowMain: { flexDirection: 'row' },
    rowFlex: { flex: 1, minWidth: 0 },
    detail: { gap: spacing.xs, paddingBottom: spacing.sm },
    detailText: { fontSize: FS.label, color: colors.textSecondary },
    openLink: { minHeight: 44, justifyContent: 'center' },
    link: { fontSize: FS.label, fontWeight: '700', color: colors.accent },
  });
}

/** The loading silhouette of `StatusHeader` (ring + headline, three stats, attention rows, primary button). */
export function StatusHeaderSkeleton({ label = 'status', rows = 3 }: { label?: string; rows?: number }) {
  return (
    <SkeletonRegion label={label}>
      <SkeletonStatusHeader rows={rows} />
    </SkeletonRegion>
  );
}
