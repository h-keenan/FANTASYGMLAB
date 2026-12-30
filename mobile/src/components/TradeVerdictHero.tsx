import React, { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import PressableScale from './PressableScale';
import CardFrost, { FrostScope } from './CardFrost';
import { Collapse } from './Presence';
import { SurfaceChipPill } from './SurfaceChips';
import { useThemeMode } from '../context/ThemeModeContext';
import type { TradeVerdict } from '../lib/api';
import { impactTiles, scoreChips, signedScore, suggestedAction, tradeScoreOf, type ScoreChip } from '../lib/tradeVerdictHero';
import { shortSummary } from '../lib/verdictText';
import { FS, radii, spacing, type ThemeColors } from '../theme';
import Icon from './Icon';

function chipTone(chip: ScoreChip): 'success' | 'warning' | 'neutral' {
  if (chip.value > 0) return 'success';
  if (chip.value < 0) return 'warning';
  return 'neutral';
}

function actionColor(colors: ThemeColors, tone: TradeVerdict['tone']): string {
  if (tone === 'accept') return colors.success;
  if (tone === 'fair') return colors.textSecondary;
  return colors.warning;
}

/**
 * The one verdict hero: headline from the verdict, the suggested action with its short reason, and ONE explained number (the
 * engine's trade score) with the chips that build it up (Market + Injury + Roster fit = total). Web twin:
 * web-next/src/components/TradeVerdictHero.tsx.
 */
export function TradeVerdictHero({ verdict, headerExtra }: { verdict: TradeVerdict; headerExtra?: ReactNode }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const score = tradeScoreOf(verdict);
  const chips = scoreChips(verdict);
  const color = actionColor(colors, verdict.tone);
  // The short reason is the next move (or the roster impact); the "why" sentence lives in the Why row, never twice.
  const reason = shortSummary(verdict.counter_guidance || verdict.roster_summary || '');
  return (
    <View style={styles.hero} testID="verdict-hero" accessibilityLabel="Trade verdict">
      <CardFrost radius={radii.tile} />
      <FrostScope>
      <AppText style={styles.kicker}>Trade verdict</AppText>
      <AppText style={styles.headline} testID="verdict-headline">{verdict.value_summary || verdict.ui_verdict}</AppText>
      <View style={styles.action} testID="verdict-action">
        <AppText style={[styles.actionText, { color }]}>
          {`Suggest: ${suggestedAction(verdict)}`}
          {reason ? <AppText style={[styles.reason, { color }]}>{`  ${reason}`}</AppText> : null}
        </AppText>
      </View>
      <AppText style={styles.scoreLine} testID="verdict-score-line">
        <AppText style={styles.scoreNumber}>{signedScore(score)}</AppText>
        {` trade score${chips ? ': what the market says, then what injuries and your lineup change.' : '.'}`}
      </AppText>
      {chips ? (
        <View style={styles.chips} testID="score-buildup" accessibilityLabel="How the trade score adds up">
          {chips.map((chip) => (
            <SurfaceChipPill key={chip.key} chip={{ key: chip.key, label: `${chip.label} ${signedScore(chip.value)}`, tone: chipTone(chip) }} testID={`score-chip-${chip.key}`} />
          ))}
        </View>
      ) : null}
      {headerExtra}
      </FrostScope>
    </View>
  );
}

/** This week / Rest of season (with its spread) / Future (value): three plain columns from the lineup model. */
export function ImpactTiles({ verdict }: { verdict: TradeVerdict }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const tiles = impactTiles(verdict);
  if (!tiles) return null;
  return (
    <View style={styles.tiles} testID="impact-tiles">
      {tiles.map((tile) => (
        <View key={tile.key} style={styles.tile} testID={`impact-${tile.key}`}>
          <AppText style={styles.tileKicker} numberOfLines={2}>{tile.kicker}</AppText>
          <AppText
            style={[styles.tileValue, { color: tile.value > 0 ? colors.deltaUp : tile.value < 0 ? colors.deltaDown : colors.deltaFlat }]}
            numberOfLines={1}
          >
            {tile.text}
          </AppText>
          <AppText style={styles.tileCaption}>{tile.caption}</AppText>
        </View>
      ))}
    </View>
  );
}

/** One compact fact row: a label, two lines of text, a chevron; the full detail opens on tap. */
export function FactRow({ label, color, summary, children, testID }: { label: string; color: string; summary: string; children?: ReactNode; testID: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const hasBody = children != null && children !== false;
  return (
    <View style={styles.fact} testID={testID}>
      {hasBody ? (
        <PressableScale
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${summary}`}
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen((v) => !v)}
          style={styles.factHead}
        >
          <AppText style={[styles.factLabel, { color }]}>{label}</AppText>
          <AppText style={styles.factText} numberOfLines={open ? undefined : 3}>{summary}</AppText>
          <Icon name={open ? 'chevron-up' : 'chevron-down'} size="sm" color={colors.textTertiary} />
        </PressableScale>
      ) : (
        // Nothing to open: plain text (never an inert button), and the whole summary shows.
        <View style={styles.factHead} accessible accessibilityLabel={`${label}: ${summary}`}>
          <AppText style={[styles.factLabel, { color }]}>{label}</AppText>
          <AppText style={styles.factText}>{summary}</AppText>
        </View>
      )}
      {hasBody ? (
        <Collapse open={open}>
          <View style={styles.factBody}>{children}</View>
        </Collapse>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    hero: { alignItems: 'flex-start', gap: spacing.sm, padding: spacing.lg, backgroundColor: colors.glass, borderColor: colors.glassBorder, borderWidth: 1, borderRadius: radii.tile, overflow: 'hidden' },
    kicker: { fontSize: FS.label, fontWeight: '600', color: colors.textSecondary },
    headline: { fontSize: FS.headline, fontWeight: '700', color: colors.textPrimary, textAlign: 'left' },
    action: { maxWidth: '100%' },
    actionText: { fontSize: FS.bodySm, fontWeight: '700', textAlign: 'left' },
    reason: { fontSize: FS.label, fontWeight: '600' },
    scoreLine: { fontSize: FS.bodySm, color: colors.textSecondary, textAlign: 'left' },
    scoreNumber: { fontWeight: '700', color: colors.textPrimary },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
    tiles: { flexDirection: 'row', gap: spacing.sm },
    tile: { flex: 1, minWidth: 0, alignItems: 'flex-start', gap: 2, padding: spacing.sm, backgroundColor: colors.glass, borderColor: colors.glassBorder, borderWidth: 1, borderRadius: radii.tile },
    tileKicker: { fontSize: FS.label, fontWeight: '600', color: colors.textSecondary, textAlign: 'left' },
    tileValue: { fontSize: FS.headline, fontWeight: '700', textAlign: 'left', maxWidth: '100%' },
    tileCaption: { fontSize: FS.label, fontWeight: '600', color: colors.textSecondary, textAlign: 'left' },
    fact: { backgroundColor: colors.glass, borderColor: colors.glassBorder, borderWidth: 1, borderRadius: radii.tile },
    factHead: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, minHeight: 44 },
    factLabel: { width: 64, fontSize: FS.label, fontWeight: '600', paddingTop: 1 },
    factText: { flex: 1, minWidth: 0, fontSize: FS.bodySm, color: colors.textPrimary },
    chevron: { fontSize: FS.caption, color: colors.textTertiary },
    factBody: { gap: spacing.sm, paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  });
}
