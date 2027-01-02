import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import CardFrost from './CardFrost';
import PhotoRow from './PhotoRow';
import PlayerAvatarSlot from './PlayerAvatarSlot';
import PositionBadge from './PositionBadge';
import Tag from './Tag';
import TeamHelmet from './TeamHelmet';
import { useThemeMode } from '../context/ThemeModeContext';
import { HOW_SAMPLE, SAMPLE_LABEL, START_SAMPLE, WELCOME_SAMPLE, WELCOME_SAMPLE_LABEL, findTeam } from '../lib/onboardingFlow';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * The made-up pictures inside the welcome steps (web twin: web-next components/OnboardingSamples.tsx). Every player here is invented,
 * every picture says it is a sample, and the only marks are our own helmets. They sit on the shared glass surface.
 */

/** First card: a three-player sample lineup. */
export function WelcomeSample() {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.wrap} accessibilityLabel={WELCOME_SAMPLE_LABEL} testID="onboarding-welcome-sample">
      <AppText style={styles.label}>{WELCOME_SAMPLE_LABEL}</AppText>
      <View style={[styles.card, styles.cardRows]}>
        <CardFrost radius={radii.lg} />
        {WELCOME_SAMPLE.map((p, i) => (
          <PhotoRow
            key={p.name}
            last={i === WELCOME_SAMPLE.length - 1}
            photo={{ playerId: null, name: p.name, position: p.position, team: p.team }}
            title={p.name}
            metaParts={[
              { key: 'pos', text: p.position, position: p.position },
              { key: 'team', text: p.team },
            ]}
            trailingValue={p.points}
            trailingLabel={p.status}
          />
        ))}
      </View>
    </View>
  );
}

/** "One game becomes your points": one player's Sunday and what it adds up to. */
export function HowSample({ team }: { team: string | null }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const code = findTeam(team)?.code ?? HOW_SAMPLE.defaultTeam;
  return (
    <View style={styles.wrap} accessibilityLabel={`${SAMPLE_LABEL}: ${HOW_SAMPLE.name}'s game`} testID="onboarding-how">
      <AppText style={styles.label}>{SAMPLE_LABEL}</AppText>
      <View style={[styles.card, styles.cardPad]}>
        <CardFrost radius={radii.lg} />
        <View style={styles.head}>
          <PlayerAvatarSlot player={{ id: null, name: HOW_SAMPLE.name, position: HOW_SAMPLE.position, team: code }} nonInteractive="sample player" />
          <View style={styles.who}>
            <AppText style={styles.name}>{HOW_SAMPLE.name}</AppText>
            <View style={styles.metaRow}>
              <PositionBadge position={HOW_SAMPLE.position} />
              <TeamHelmet team={code} size={18} />
              <AppText style={styles.meta}>{code}</AppText>
            </View>
          </View>
          <Tag label={HOW_SAMPLE.badge} tone="accent" />
        </View>
        <AppText style={styles.label}>{HOW_SAMPLE.day}</AppText>
        <View>
          {HOW_SAMPLE.lines.map((line, i) => (
            <View key={line.label} style={[styles.line, i < HOW_SAMPLE.lines.length - 1 ? styles.rule : null]}>
              <AppText style={styles.lineText}>{line.label}</AppText>
              <AppText style={styles.plus}>{line.points}</AppText>
            </View>
          ))}
        </View>
        <View style={styles.total}>
          <View style={styles.totalText}>
            <AppText style={styles.lineText}>{HOW_SAMPLE.totalLabel}</AppText>
            <AppText style={styles.meta}>{HOW_SAMPLE.totalNote}</AppText>
          </View>
          <AppText style={styles.big}>{HOW_SAMPLE.total}</AppText>
        </View>
      </View>
      <View style={styles.spots}>
        <AppText style={styles.meta}>{HOW_SAMPLE.spotsLabel}</AppText>
        {HOW_SAMPLE.spots.map((s) => (
          <PositionBadge key={s} position={s} />
        ))}
      </View>
    </View>
  );
}

/** "Where do you want to start?": one piece of made-up advice, which of two players to start and why. */
export function StartSample() {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { label, question, answer, players, reason } = START_SAMPLE;
  return (
    <View style={styles.wrap} testID="onboarding-start-sample">
      <AppText style={styles.label}>{label}</AppText>
      <View style={[styles.card, styles.cardAdvice]}>
        <CardFrost radius={radii.lg} />
        <AppText style={styles.meta}>{question}</AppText>
        <AppText style={styles.answer}>{answer}</AppText>
        {players.map((p, i) => (
          <PhotoRow
            key={p.name}
            last={i === players.length - 1}
            photo={{ playerId: null, name: p.name, position: p.position, team: p.team }}
            title={p.name}
            metaParts={[
              { key: 'pos', text: p.position, position: p.position },
              { key: 'team', text: p.team },
            ]}
            trailingValue={p.points}
            trailingLabel={p.status}
          />
        ))}
        <AppText style={styles.reason}>{reason}</AppText>
      </View>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { alignSelf: 'stretch', marginTop: spacing.lg, gap: spacing.sm },
    label: { fontSize: FS.label, fontWeight: '600', color: colors.textSecondary },
    card: { alignSelf: 'stretch', backgroundColor: colors.glass, borderRadius: radii.lg, borderWidth: StyleSheet.hairlineWidth * 1.5, borderColor: colors.glassBorder, overflow: 'hidden' },
    cardRows: { paddingHorizontal: spacing.lg },
    cardAdvice: { paddingHorizontal: spacing.lg, paddingVertical: spacing.lg },
    answer: { marginTop: 2, marginBottom: spacing.xs, fontSize: FS.title, fontWeight: '700', color: colors.textPrimary },
    reason: { marginTop: spacing.xs, fontSize: FS.body, color: colors.textPrimary },
    cardPad: { padding: spacing.lg, gap: spacing.md },
    head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    who: { flex: 1, minWidth: 0, gap: 2 },
    name: { fontSize: FS.titleSm, fontWeight: '700', color: colors.textPrimary },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    meta: { fontSize: FS.bodySm, color: colors.textSecondary },
    line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.md, minHeight: 44 },
    rule: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    lineText: { fontSize: FS.bodyLg, color: colors.textPrimary, flexShrink: 1 },
    plus: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.successText },
    total: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, padding: spacing.md, borderRadius: radii.md, backgroundColor: colors.glassInset },
    totalText: { flex: 1, minWidth: 0, gap: 2 },
    big: { fontSize: FS.headline, fontWeight: '700', color: colors.textPrimary },
    spots: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.sm },
  });
}
