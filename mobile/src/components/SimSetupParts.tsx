import React, { useMemo, type ReactNode } from 'react';
import { PixelRatio, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { setupBarStacks } from '../lib/setupBarLayout';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppText from './AppText';
import GlassCard from './GlassCard';
import { MotionIn } from './Motion';
import SimGlyph from './SimGlyph';
import { topicColor } from '../lib/destinationAccent';
import { TILE_GLYPH, TILE_SIZE } from '../lib/topicColors';
import { IconTileFrame } from './ExpandHeader';
import LeagueCrest from './LeagueCrest';
import { SimTeamLogo } from './SimTeamIdentity';
import { SIM_TEAM_SIZES } from '../lib/simTeamIdentity';
import Toggle from './Toggle';
import { useThemeMode } from '../context/ThemeModeContext';
import { SIM_DIFFICULTY_COPY, type SimDifficulty, type SimGlyphName } from '../lib/simGame';
import { SIM_DIFFICULTY_CARDS, SIM_SETUP_CARDS, SIM_SETUP_STEPS, simSetupStepLabel, type SimSetupCardId } from '../lib/simSetupView';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * Building blocks of the Fantasy Sim "New game" form (twin of web-next/src/components/SimSetupParts.tsx): glass section
 * cards with an icon, title and live one-line summary, labelled fields, switch rows inside a card, difficulty tiles and
 * the live "your league" summary. Shared GlassCard / MotionIn / Toggle and theme tokens only.
 */

function useStyles() {
  const { colors } = useThemeMode();
  return { colors, styles: useMemo(() => createStyles(colors), [colors]) };
}

/** The tinted glyph chip that leads every card and row title (decorative: the text beside it always says the same). */
export function GlyphChip({ glyph, size = TILE_SIZE }: { glyph: SimGlyphName; size?: number }) {
  const { colors } = useThemeMode();
  const color = topicColor(colors, 'sim');
  return (
    <IconTileFrame color={color} size={size} testID="glyph-chip">
      <SimGlyph name={glyph} color={color} size={size === TILE_SIZE ? TILE_GLYPH : Math.round((size * 0.625) / 4) * 4} />
    </IconTileFrame>
  );
}

/** A glass section: glyph chip, bold title, a one-line accent summary that follows the choices, an optional action, then the content. */
export function InfoCard({ glyph, title, summary, testID, summaryTestID, index = 0, count = 1, action, children }: { glyph: SimGlyphName; title: string; summary?: string; testID?: string; summaryTestID?: string; index?: number; count?: number; action?: ReactNode; children?: ReactNode }) {
  const { styles } = useStyles();
  return (
    <MotionIn index={index} count={count}>
      <GlassCard open style={styles.card} testID={testID}>
        <View style={styles.cardHead}>
          <GlyphChip glyph={glyph} />
          <View style={styles.grow}>
            <AppText style={styles.cardTitle} accessibilityRole="header">{title}</AppText>
            {summary ? <AppText style={styles.cardSummary} testID={summaryTestID}>{summary}</AppText> : null}
          </View>
          {action}
        </View>
        {children}
      </GlassCard>
    </MotionIn>
  );
}

/** A solo-setup card: the same InfoCard, its glyph, title and test id from SIM_SETUP_CARDS. */
export function SetupCard({ id, summary, index = 0, count = 1, children }: { id: SimSetupCardId; summary: string; index?: number; count?: number; children: ReactNode }) {
  const card = SIM_SETUP_CARDS[id];
  return (
    <InfoCard glyph={card.glyph} title={card.title} summary={summary} index={index} count={count} testID={`sim-setup-card-${id}`}>
      {children}
    </InfoCard>
  );
}

/** Seats as a bar: one segment a seat, people lit, AI dim. Decorative; the count and the legend are text beside it. */
export function SeatBar({ people, total }: { people: number; total: number }) {
  const { colors } = useThemeMode();
  return (
    <View testID="seat-bar" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', gap: spacing.xs }}>
      {Array.from({ length: Math.max(total, 0) }, (_, i) => (
        <View key={i} testID={i < people ? 'seat-filled' : 'seat-open'} style={{ flex: 1, height: 8, borderRadius: radii.pill, backgroundColor: i < people ? colors.accent : colors.glassInset }} />
      ))}
    </View>
  );
}

export function SetupField({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  const { styles } = useStyles();
  return (
    <View style={styles.field}>
      <AppText style={styles.fieldLabel}>{label}</AppText>
      {children}
      {note ? <AppText style={styles.note}>{note}</AppText> : null}
    </View>
  );
}

export function SetupNote({ children, testID }: { children: ReactNode; testID?: string }) {
  const { styles } = useStyles();
  return <AppText style={styles.note} testID={testID}>{children}</AppText>;
}

export function SetupToggleGroup({ children }: { children: ReactNode }) {
  const { styles } = useStyles();
  return <View style={styles.toggleGroup}>{children}</View>;
}

export function SetupToggleRow({
  label,
  note,
  value,
  onChange,
  first = false,
  glyph,
  disabled = false,
  reason,
}: {
  label: string;
  note: string;
  value: boolean;
  onChange: (next: boolean) => void;
  first?: boolean;
  /** A small glyph chip before the label. */
  glyph?: SimGlyphName;
  disabled?: boolean;
  /** Why the switch is disabled, in a few words, under the note. */
  reason?: string;
}) {
  const { styles } = useStyles();
  return (
    <View style={[styles.toggleRow, first ? null : styles.toggleDivider]}>
      {glyph ? <GlyphChip glyph={glyph} size={32} /> : null}
      <View style={styles.grow}>
        <AppText style={styles.fieldLabel}>{label}</AppText>
        <AppText style={styles.note}>{note}</AppText>
        {disabled && reason ? <AppText style={styles.note}>{reason}</AppText> : null}
      </View>
      <Toggle value={value} onValueChange={onChange} label={label} disabled={disabled} />
    </View>
  );
}

export function DifficultyTiles({ values, active, onSelect }: { values: SimDifficulty[]; active: SimDifficulty; onSelect: (value: SimDifficulty) => void }) {
  const { colors, styles } = useStyles();
  return (
    <View style={styles.tiles} accessibilityRole="radiogroup" accessibilityLabel="Difficulty">
      {values.map((value) => {
        const on = value === active;
        return (
          <Pressable
            key={value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={`${SIM_DIFFICULTY_COPY[value].label}. ${SIM_DIFFICULTY_CARDS[value].detail}`}
            onPress={() => onSelect(value)}
            style={[styles.tile, on ? styles.tileOn : null]}
          >
            <View style={[styles.radio, on ? styles.radioOn : null]}>{on ? <SimGlyph name="check" color={colors.onAccent} size={12} /> : null}</View>
            <View style={styles.grow}>
              <AppText style={styles.fieldLabel}>
                {SIM_DIFFICULTY_COPY[value].label}
                <AppText style={[styles.tagline, on ? styles.taglineOn : null]}>{` · ${SIM_DIFFICULTY_CARDS[value].tagline}`}</AppText>
              </AppText>
              <AppText style={styles.help}>{SIM_DIFFICULTY_CARDS[value].detail}</AppText>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

export function SetupSummaryCard({ headline, chips, detail }: { headline: string; chips: string[]; detail: string }) {
  const { styles } = useStyles();
  return (
    <MotionIn>
      <GlassCard open style={[styles.card, styles.hero]} testID="sim-setup-hero">
        <AppText style={styles.kicker}>Your league</AppText>
        <AppText style={styles.headline} accessibilityLiveRegion="polite">{headline}</AppText>
        <View style={styles.chips}>
          {chips.map((chip) => (
            <View key={chip} style={styles.chip}>
              <AppText style={styles.chipText}>{chip}</AppText>
            </View>
          ))}
        </View>
        <AppText style={styles.note} testID="sim-setup-summary">{detail}</AppText>
      </GlassCard>
    </MotionIn>
  );
}

/** The 3-step setup header (Team, Difficulty, League): numbered glass pills, the lit one is the current step. Every step is tappable. */
export function SetupStepper({ active, onSelect }: { active: number; onSelect: (index: number) => void }) {
  const { styles } = useStyles();
  return (
    <View style={styles.stepper} accessibilityRole="tablist" accessibilityLabel="Setup steps" testID="sim-setup-stepper">
      {SIM_SETUP_STEPS.map((step, index) => {
        const on = index === active;
        return (
          <Pressable
            key={step.id}
            onPress={() => onSelect(index)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={simSetupStepLabel(index)}
            style={[styles.step, on ? styles.stepOn : null]}
          >
            <AppText style={[styles.stepText, on ? styles.stepTextOn : null]}>{`${index + 1}  ${step.title}`}</AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** One selectable row of a pick list (a league, a team): the team logo leads, the check marks the choice. Replaces a stack of equal-weight buttons. */
export function SetupChoiceRow({ label, avatarName, seat, leagueId, selected, onPress }: { label: string; avatarName: string; /** A team's fixed seat (roster id): its shield colour. */ seat?: string | number | null; /** Set for a row that is a league, not a team: it gets the league crest. */ leagueId?: string; selected: boolean; onPress: () => void }) {
  const { colors, styles } = useStyles();
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={label} style={[styles.choice, selected ? styles.tileOn : null]}>
      {leagueId ? <LeagueCrest leagueId={leagueId} name={avatarName} size={SIM_TEAM_SIZES.row} /> : <SimTeamLogo name={avatarName} seat={seat} size="row" />}
      <AppText style={[styles.fieldLabel, styles.grow]} numberOfLines={2}>{label}</AppText>
      {selected ? <SimGlyph name="check" color={colors.accent} size={16} /> : null}
    </Pressable>
  );
}

/** True on a very narrow phone or with large text: the bar then wraps (the start button takes its own row) instead of clipping. */
export function useSetupBarStacked(): boolean {
  const { width } = useWindowDimensions();
  return setupBarStacks(width, PixelRatio.getFontScale());
}

/** Pinned above the home indicator while the form scrolls. */
/** `quiet` is the one secondary action under the row (starting before the last step); the row holds Back and the step's one primary. */
export function SetupStickyBar({ children, warning, quiet }: { children: ReactNode; warning?: string | null; quiet?: ReactNode }) {
  const { styles } = useStyles();
  const insets = useSafeAreaInsets();
  const stacked = useSetupBarStacked();
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, spacing.md) }]} testID="sim-setup-bar">
      {warning ? <AppText style={styles.warning}>{warning}</AppText> : null}
      <View style={[styles.barRow, stacked ? styles.barRowStacked : null]}>{children}</View>
      {quiet ? <View style={styles.barQuiet}>{quiet}</View> : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    grow: { flex: 1, minWidth: 0 },
    barQuiet: { alignItems: 'center' },
    card: { gap: spacing.lg },
    cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    cardTitle: { fontSize: FS.bodyLg, fontWeight: '800', color: colors.textPrimary },
    // Setup notes are read in full: they carry the rules the player is choosing between, so they never collapse to one line.
    note: { fontSize: FS.label, lineHeight: 18, color: colors.textSecondary },
    cardSummary: { fontSize: FS.label, color: colors.accent },
    field: { gap: spacing.sm },
    fieldLabel: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
    help: { fontSize: FS.label, lineHeight: 18, color: colors.textSecondary },
    toggleGroup: { borderRadius: radii.md, borderWidth: StyleSheet.hairlineWidth * 1.5, borderColor: colors.glassBorder, paddingHorizontal: spacing.md, backgroundColor: colors.accentMuted },
    toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.sm, minHeight: 56 },
    toggleDivider: { borderTopWidth: StyleSheet.hairlineWidth * 1.5, borderTopColor: colors.glassDivider },
    stepper: { flexDirection: 'row', gap: spacing.sm },
    step: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm, borderRadius: radii.segment, borderWidth: 1, borderColor: colors.glassBorder },
    stepOn: { borderColor: colors.accent, backgroundColor: colors.accentMuted },
    stepText: { fontSize: FS.label, fontWeight: '800', color: colors.textSecondary, textAlign: 'center' },
    stepTextOn: { color: colors.accent },
    choice: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.glassBorder },
    tiles: { gap: spacing.sm },
    tile: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingVertical: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.glassBorder },
    tileOn: { borderColor: colors.accent, borderWidth: 2 },
    radio: { width: 20, height: 20, borderRadius: radii.sm, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
    radioOn: { borderColor: colors.accent, backgroundColor: colors.accent },
    tagline: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary },
    taglineOn: { color: colors.accent },
    hero: { borderTopWidth: 3, borderTopColor: colors.accent, gap: spacing.md },
    kicker: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1, color: colors.premium },
    headline: { fontSize: FS.titleSm, lineHeight: 24, fontWeight: '800', color: colors.textPrimary },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
    chip: { paddingVertical: spacing.xs, paddingHorizontal: spacing.md,},
    chipText: { fontSize: FS.label, fontWeight: '700', color: colors.accentOnTint },
    bar: { paddingTop: spacing.md, paddingHorizontal: spacing.lg, gap: spacing.sm, backgroundColor: colors.backgroundElevated, borderTopWidth: StyleSheet.hairlineWidth * 1.5, borderTopColor: colors.glassDivider },
    barRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    barRowStacked: { flexWrap: 'wrap' },
    warning: { fontSize: FS.label, color: colors.warning },
  });
}
