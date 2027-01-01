import React, { useCallback, useMemo, useState, type ReactNode } from 'react';
import { AccessibilityInfo, LayoutAnimation, Platform, Pressable, StyleSheet, UIManager, View } from 'react-native';

import AppText from './AppText';
import Money from './Money';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import { PlayerTap } from './PlayerOpenContext';
import PlayerName from './PlayerName';
import RowValue from './RowValue';
import { LetterGrade } from './LetterGrade';
import { PlayerBadges } from './PlayerBadge';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { positionRankLabel, type LineupRole } from '../lib/computedSurface';
import { nextOpenId, PLAYER_ROW_MIN_HEIGHT, PLAYER_ROW_TIER, playerRowModel, type FactTone, type PlayerFact, type PlayerFactsInput } from '../lib/playerAnatomy';
import type { BadgeInput } from '../lib/playerBadges';
import type { SimGradeInput } from '../lib/simGrade';
import { fontWeights, positionBadgeLabel, radii, spacing, type ThemeColors, FS } from '../theme';
import PlayerMetaLine from './PlayerMetaLine';
import { metaPartsFromStrings, positionLeadParts, type MetaPart } from '../lib/playerMetaFit';
import { SkeletonPlayerRow } from './Skeleton';
import { Collapse } from './Presence';

/** His role in the user's lineup model (Starter / Flex / Depth), a small chip beside the name. Tones: success / accent / neutral. */
function RoleChip({ role, colors }: { role: LineupRole; colors: ThemeColors }) {
  const color = role.tone === 'success' ? colors.success : role.tone === 'accent' ? colors.accent : colors.textTertiary;
  return <View testID="row-role-chip"><ToneBadge label={role.label} color={color} /></View>;
}

/** The trailing caption: the label ("VALUE", "PROJ"), or, under a value with a real position rank, that rank as a plain NEUTRAL label ("WR45"). Never graded: a steady WR45 can be a fine starter. */
function TrailingCaption({ fact, position, rank, styles, colors }: { fact: PlayerFact; position?: string | null; rank?: number | null; styles: ReturnType<typeof createStyles>; colors: ThemeColors }) {
  const label = fact.key === 'value' ? positionRankLabel(position, rank) : null;
  if (!label) return <AppText style={styles.label}>{sentenceCase(fact.label)}</AppText>;
  return (
    <View testID="row-rank-chip" accessibilityLabel={`${label} at his position, value`}>
      <AppText style={{ fontSize: FS.caption, fontWeight: '600', color: colors.textTertiary }}>{label}</AppText>
    </View>
  );
}

/** "VALUE" -> "Value": labels are plain sentence case (Apple dark, no small caps). */
function sentenceCase(label: string) {
  return label.charAt(0).toUpperCase() + label.slice(1).toLowerCase();
}

function toneColor(tone: FactTone | undefined, colors: ThemeColors): string {
  switch (tone) {
    case 'success': return colors.success;
    case 'danger': return colors.danger;
    case 'warning': return colors.warning;
    case 'accent': return colors.textPrimary; // numbers are plain text, never blue (Apple dark)
    case 'muted': return colors.textTertiary;
    default: return colors.textPrimary;
  }
}

/** One open row at a time across a list. */
export function usePlayerAccordion() {
  const [openId, setOpenId] = useState<string | null>(null);
  const toggle = useCallback((id: string) => setOpenId((cur) => nextOpenId(cur, id)), []);
  return { openId, toggle, isOpen: (id: string) => openId === id };
}

export type PlayerAccordionRowProps = PlayerFactsInput & {
  /** Always "J. Surname" (the shared PlayerName `short`). */
  shortName?: boolean;
  open: boolean;
  onToggle: () => void;
  badges?: BadgeInput[];
  /** His lineup role chip (Starter / Flex / Depth) from the lineup model, shown beside the name. Omit when there is no lineup data. */
  role?: LineupRole | null;
  /** Replaces the position pill text (a lineup slot such as "FLEX"). */
  positionLabel?: string | null;
  /** The ONE primary action of the expanded tile (the only gold/primary control). */
  primaryAction?: ReactNode;
  onOpenProfile?: () => void;
  children?: ReactNode;
  testID?: string;
  /** Sim: the letter grade, a small tile at the end of the stats line (never a "GRADE" word or the trailing slot). */
  gradeTile?: SimGradeInput | null;
  /** Replaces the TEAM · Age · Bye line (caller's parts with the bye-soon tone and PROJ); fitted by the ladder in lib/playerMetaFit.ts, never ellipsized. */
  metaParts?: { key: string; text: string; tone?: FactTone }[];
  /** Drop the position pill when a slot label column already says it. */
  hidePosition?: boolean;
  /** THE one trailing control (the sim's Move button): a sibling of the row Pressable, never nested in it. */
  trailingAction?: ReactNode;
  /** Opens something other than the default quick view when the avatar or name is tapped. */
  onOpenPlayer?: () => void;
  /** Opt out of the avatar + name tap (the whole row then only expands), with the reason. */
  nonInteractive?: string;
  /** The ONE short reason line under the meta line (News headline, waiver or trade reason). Shown in full: it wraps, it is never clamped. Names never take this slot. */
  headline?: string | null;
  /** ONE extra status line under the meta line, for a row that needs it (the lineup's "Sub: A. Keller Jr." / "Backup: E. Stone"). Rows without one keep their height. */
  note?: ReactNode;
  /** The note in words. The row is one labelled button, so a screen reader never reaches the note itself. */
  noteSpoken?: string;
};

let reduceMotion = false;
try {
  void Promise.resolve(AccessibilityInfo.isReduceMotionEnabled?.()).then((v) => { reduceMotion = Boolean(v); }).catch(() => {});
} catch {
  /* keep the animation */
}
if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) UIManager.setLayoutAnimationEnabledExperimental(true);

/** Animate the next layout change (a row growing into its tile or collapsing) unless the person asked for reduced motion. */
export function animateRowExpand() {
  if (!reduceMotion) LayoutAnimation.configureNext(LayoutAnimation.create(180, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
}

/**
 * THE player row, native twin of web-next/src/components/ui/PlayerAccordionRow.tsx (logic: lib/playerAnatomy.ts).
 * Compact: avatar, name + position badge, TEAM · age · bye, one trailing key number or letter grade (no chevron: the
 * whole row is the tap target). Tap rule: the avatar and the name line open the player quick view; everything else in the row
 * expands it. Tapped it swells in place into a glass tile with the facts and the actions.
 * `mode="sim"` shows grade / ADP / projection, never OVR or trade value.
 */
export default function PlayerAccordionRow({ open, onToggle, badges = [], role, positionLabel, primaryAction, onOpenProfile, children, testID = 'player-accordion-row', gradeTile, metaParts, hidePosition = false, trailingAction, headline, note, noteSpoken, onOpenPlayer, nonInteractive, shortName = false, ...input }: PlayerAccordionRowProps) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { player } = input;
  const model = playerRowModel(input);
  const rest: MetaPart[] = metaParts ?? metaPartsFromStrings(model.meta);
  // Module 3: the position is the first word of the meta line, bold in its colour (no pill); a lineup slot ("FLEX") stays readable before it.
  const metaLine: MetaPart[] = hidePosition ? rest : [...positionLeadParts(player.position, player.position ? positionBadgeLabel(player.position) : null, positionLabel), ...rest];
  return (
    <View style={open ? styles.tile : styles.row} testID={testID}>
      <View style={styles.headRow}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${player.name}, ${open ? 'hide' : 'show'} details${noteSpoken ? `. ${noteSpoken}` : ''}`} onPress={onToggle} style={styles.head}>
          <PlayerAvatarSlot player={player} tier={PLAYER_ROW_TIER} onOpen={onOpenPlayer} nonInteractive={nonInteractive} />
          <View style={styles.main}>
            <PlayerTap player={player} onOpen={onOpenPlayer} nonInteractive={nonInteractive} minHeight={28}>
              <View style={styles.line}>
                <PlayerName name={player.name} short={shortName} style={styles.name} />
                <PlayerBadges badges={badges} />
                {role ? <RoleChip role={role} colors={colors} /> : null}
              </View>
            </PlayerTap>
            {metaLine.length > 0 || gradeTile ? (
              <PlayerMetaLine parts={metaLine} trailing={gradeTile ? <LetterGrade grade={gradeTile} size="xs" testID="row-grade" /> : null} />
            ) : null}
            {headline ? <AppText style={styles.headline} testID="row-headline">{headline}</AppText> : null}
            {note}
          </View>
          {model.trailing && input.mode !== 'sim' ? (
            <RowValue value={model.trailing.value} tone={model.trailing.tone === 'success' || model.trailing.tone === 'warning' || model.trailing.tone === 'danger' ? model.trailing.tone : 'default'} label={<TrailingCaption fact={model.trailing} position={player.position} rank={input.positionRank} styles={styles} colors={colors} />} />
          ) : null}
        </Pressable>
        {trailingAction ? <View style={styles.action} testID="row-action">{trailingAction}</View> : null}
      </View>
      <Collapse open={open}>
        <View style={styles.body}>
          {model.facts.length > 0 ? (
            <View style={styles.facts}>
              {model.facts.map((fact: PlayerFact) => (
                <View key={fact.key} style={styles.fact}>
                  <AppText style={styles.label}>{sentenceCase(fact.label)}</AppText>
                  <AppText style={[styles.factValue, { color: toneColor(fact.tone, colors) }]}><Money>{fact.value}</Money></AppText>
                </View>
              ))}
            </View>
          ) : null}
          {children}
          {primaryAction || onOpenProfile ? (
            <View style={styles.actions}>
              {primaryAction}
              {onOpenProfile ? (
                <Pressable accessibilityRole="button" onPress={onOpenProfile} style={styles.secondary}>
                  <AppText style={styles.secondaryText}>Open profile</AppText>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </View>
      </Collapse>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    headline: { fontSize: FS.label, lineHeight: 18, color: colors.textSecondary },
    row: { paddingHorizontal: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    tile: { paddingHorizontal: spacing.sm, paddingBottom: spacing.md, marginVertical: spacing.xs, backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.accent, borderRadius: radii.tile },
    headRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    head: { flex: 1, minWidth: 0, minHeight: PLAYER_ROW_MIN_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    action: { flexShrink: 0 },
    main: { flex: 1, minWidth: 0 },
    line: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
    name: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold, color: colors.textPrimary, flexShrink: 1 },
    label: { fontSize: FS.caption, fontWeight: '600', color: colors.textTertiary },
    body: { gap: spacing.sm, paddingTop: spacing.xs },
    facts: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.lg },
    fact: { minWidth: 56 },
    factValue: { fontSize: FS.bodySm, fontWeight: '800' },
    actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' },
    secondary: { minHeight: 44, paddingHorizontal: spacing.md, justifyContent: 'center', borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radii.input },
    secondaryText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
  });
}

/** The loading silhouette of a `PlayerAccordionRow` (same avatar tier, two text lines, trailing number). Use for a list whose players have not arrived. */
export function PlayerAccordionRowSkeleton({ trailing = true }: { trailing?: boolean }) {
  return <SkeletonPlayerRow trailing={trailing} />;
}
