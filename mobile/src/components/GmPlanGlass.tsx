import React, { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import AppText from './AppText';
import GlassCard from './GlassCard';
import HeroCard from './HeroCard';
import PressableScale from './PressableScale';
import Tag from './Tag';
import { Collapse } from './Presence';
import { SectionTitle } from './TitleKit';
import { useThemeMode } from '../context/ThemeModeContext';
import type { PlanStep } from '../lib/gmPlanPlan';
import { GM_PLAN_VIEW_COPY, capList, moreCountLabel, seeAllLabel, topOfLabel, type GmPlanHeroView } from '../lib/gmPlanView';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import Icon from './Icon';

/**
 * The GM Plan glass modules (twin of web-next components/GmPlanGlass.tsx; every sentence and figure comes from the
 * identical lib twins lib/gmPlanView.ts and lib/gmPlanPlan.ts): the hero (the one move, evidence behind a "Why"
 * disclosure), the "Your plan" list capped at the top 3 with a "See all N" row, and a shared capped list.
 */

type Styles = ReturnType<typeof createStyles>;

/** The one focal card: stance and window chips, the one move, the evidence line, the one button, and "Why" on demand. */
export function GmPlanHero({ view, why, choices, onPrimary }: { view: GmPlanHeroView; why: ReactNode; /** The three stance choices, inline, while no stance is set. */ choices?: ReactNode; onPrimary?: () => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  return (
    <HeroCard title={view.headline} subtitle={view.sub || undefined} primaryLabel={view.primary?.label} onPrimary={onPrimary} testID="gm-plan-hero">
      {choices}
      {view.chips.length > 0 ? (
        <View style={styles.chips} testID="gm-plan-hero-chips">
          {view.chips.map((chip) => (
            <Tag key={chip.key} label={chip.label} tone={chip.tone} />
          ))}
        </View>
      ) : null}
      <PressableScale
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={open ? GM_PLAN_VIEW_COPY.hideWhy : GM_PLAN_VIEW_COPY.why}
        onPress={() => setOpen((o) => !o)}
        style={styles.whyToggle}
        testID="gm-plan-why-toggle"
      >
        <AppText style={styles.whyLabel}>{open ? GM_PLAN_VIEW_COPY.hideWhy : GM_PLAN_VIEW_COPY.why}</AppText>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={14} color={colors.accent} />
      </PressableScale>
      <Collapse open={open}>
        <View style={styles.whyBody} testID="gm-plan-why">
          {why}
        </View>
      </Collapse>
    </HeroCard>
  );
}

const TAG_TONE = { success: 'positive', accent: 'accent', muted: 'neutral' } as const;

function PlanRow({ step, index, body, preview, divider, styles, colors }: { step: PlanStep; index: number; body: ReactNode; preview?: ReactNode; divider: boolean; styles: Styles; colors: ThemeColors }) {
  const [open, setOpen] = useState(false);
  const expandable = Boolean(body);
  const head = (
    <>
      <View style={styles.num}>
        <AppText style={styles.numText}>{index + 1}</AppText>
      </View>
      <View style={styles.rowMain}>
        <AppText style={styles.rowTitle}>{step.title}</AppText>
        <AppText style={styles.muted}>{step.summary}</AppText>
        {preview}
      </View>
      {step.chip ? <Tag label={step.chip.label} tone={TAG_TONE[step.chip.tone]} /> : null}
      {expandable ? <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={14} /> : null}
    </>
  );
  return (
    <View testID={`plan-step-${step.key}`} style={divider ? styles.rowDivider : undefined}>
      {expandable ? (
        <PressableScale accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${step.title}. ${step.summary}`} onPress={() => setOpen((o) => !o)} style={styles.row}>
          {head}
        </PressableScale>
      ) : (
        <View style={styles.row}>{head}</View>
      )}
      {expandable ? (
        <Collapse open={open}>
          <View style={styles.rowBody}>{body}</View>
        </Collapse>
      ) : null}
    </View>
  );
}

function SeeAllRow({ open, total, noun, onToggle, testID, styles }: { open: boolean; total: number; noun: string; onToggle: () => void; testID: string; styles: Styles }) {
  return (
    <PressableScale onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={seeAllLabel(total, noun, open)} style={styles.expandRow} testID={testID}>
      <AppText style={styles.expandLabel}>{seeAllLabel(total, noun, open)}</AppText>
      <AppText style={styles.muted}>{open ? null : `${moreCountLabel(total)}  `}<Icon name="chevron-right" size="sm" /></AppText>
    </PressableScale>
  );
}

/** "Your plan": the numbered steps, top 3 with a "See all N steps" row that expands the rest in place; each step opens its evidence on tap. */
export function PlanList({ steps, bodyFor, previewFor }: { steps: PlanStep[]; bodyFor: (step: PlanStep) => ReactNode; previewFor?: (step: PlanStep) => ReactNode }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  if (steps.length === 0) return null;
  const { head, rest } = capList(steps);
  return (
    <View style={styles.section} testID="gm-plan-list">
      <SectionTitle icon="plan" topic="plan" right={<AppText style={styles.count}>{topOfLabel(steps.length)}</AppText>}>{GM_PLAN_VIEW_COPY.yourPlan}</SectionTitle>
      <GlassCard padding="sm">
        {head.map((step, i) => (
          <PlanRow key={step.key} step={step} index={i} body={bodyFor(step)} preview={previewFor?.(step)} divider={i < head.length - 1 || open} styles={styles} colors={colors} />
        ))}
        {rest.length > 0 ? (
          <Collapse open={open}>
            {rest.map((step, i) => (
              <PlanRow key={step.key} step={step} index={head.length + i} body={bodyFor(step)} preview={previewFor?.(step)} divider={i < rest.length - 1} styles={styles} colors={colors} />
            ))}
          </Collapse>
        ) : null}
        {rest.length > 0 ? <SeeAllRow open={open} total={steps.length} noun="step" onToggle={() => setOpen((o) => !o)} testID="gm-plan-list-expand" styles={styles} /> : null}
      </GlassCard>
    </View>
  );
}

/** Any GM Plan list: the first 3 rows, then a "See all N" row that expands the rest in place. */
export function CappedList({ items, noun, testID }: { items: readonly ReactNode[]; noun: string; testID: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  const { head, rest } = capList(items);
  return (
    <View style={styles.stack} testID={testID}>
      {head}
      {rest.length > 0 ? <Collapse open={open}><View style={styles.stack}>{rest}</View></Collapse> : null}
      {rest.length > 0 ? (
        <GlassCard padding="sm">
          <SeeAllRow open={open} total={items.length} noun={noun} onToggle={() => setOpen((o) => !o)} testID={`${testID}-expand`} styles={styles} />
        </GlassCard>
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    section: { gap: spacing.sm },
    stack: { gap: spacing.md },
    chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    whyToggle: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    whyLabel: { fontSize: FS.bodySm, fontWeight: '600', color: colors.accent },
    whyBody: { gap: spacing.md, paddingBottom: spacing.xs },
    muted: { fontSize: FS.bodySm, color: colors.textSecondary },
    count: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, paddingHorizontal: spacing.sm, minHeight: 56 },
    rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    rowBody: { paddingHorizontal: spacing.sm, paddingBottom: spacing.md },
    rowMain: { flex: 1, minWidth: 0, gap: 2 },
    rowTitle: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    num: { width: 30, height: 30, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(127,127,127,0.16)' },
    numText: { fontSize: FS.body, fontWeight: '700', color: colors.accent },
    expandRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.sm },
    expandLabel: { fontSize: FS.bodySm, fontWeight: '600', color: colors.accent },
  });
}
