import { useOpenExternal } from '../components/useOpenExternal';
import React, { useEffect, useMemo, useState } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { useHeaderHeight } from '@react-navigation/elements';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import AppText from '../components/AppText';
import Button from '../components/Button';
import GlassCard from '../components/GlassCard';
import GridBackground from '../components/GridBackground';
import PressableScale from '../components/PressableScale';
import { useOnboarding } from '../context/OnboardingContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { trackEvent } from '../lib/analytics';
import {
  DEFAULT_OPEN_STEP,
  GUIDE_COPY,
  GUIDE_EVENTS,
  GUIDE_STEPS,
  displayUrl,
  type GuidePlatform,
  type GuideSource,
  type GuideStep,
  type GuideStepKey,
} from '../lib/firstLeagueGuide';
import { PRACTICE_APP_URL } from '../lib/onboardingFlow';
import type { TabIconName } from '../lib/tabIcons';
import { ExpandRow } from '../components/ExpandRow';
import { ValueChip } from '../components/ExpandHeader';
import TabIcon from '../components/TabIcon';
import { useOrbClearance } from '../lib/orbLayout';
import { radii, spacing, typography, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { FOOTER_SCROLL } from '../lib/footerScroll';

type Props = NativeStackScreenProps<RootStackParamList, 'FirstLeagueGuide'>;

const STEP_ICONS: Record<GuideStepKey, TabIconName> = {
  place: 'leagues',
  redraft: 'roster',
  create: 'build',
  people: 'team',
  connect: 'hub',
};

type Styles = ReturnType<typeof createStyles>;

function SourceLinks({ links, styles }: { links: readonly GuideSource[]; styles: Styles }) {
  const openExternal = useOpenExternal();
  return (
    <>
      {links.map((l) => (
        <PressableScale
          key={l.url}
          onPress={() => openExternal(l.url)}
          accessibilityRole="link"
          accessibilityLabel={`${l.label}. ${displayUrl(l.url)}`}
          style={styles.sourceLink}
        >
          <AppText style={styles.sourceText}>{l.label}</AppText>
          <AppText style={styles.caption}>{displayUrl(l.url)}</AppText>
        </PressableScale>
      ))}
    </>
  );
}

function PlatformPicker({ step, styles }: { step: GuideStep; styles: Styles }) {
  const choices = step.platforms ?? [];
  const [active, setActive] = useState<GuidePlatform>(choices[0].key);
  const current = choices.find((c) => c.key === active) ?? choices[0];
  return (
    <>
      <View style={styles.platforms} accessibilityRole="tablist">
        {choices.map((c) => {
          const selected = c.key === active;
          return (
            <PressableScale
              key={c.key}
              onPress={() => setActive(c.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={c.name}
              style={[styles.platform, selected ? styles.platformOn : null]}
              testID={`guide-platform-${c.key}`}
            >
              <View style={styles.platformMark}>
                <AppText style={styles.platformMarkText}>{c.name.charAt(0)}</AppText>
              </View>
              <AppText style={[styles.platformName, selected ? styles.platformNameOn : null]}>{c.name}</AppText>
            </PressableScale>
          );
        })}
      </View>
      <AppText style={styles.body}>{current.text}</AppText>
      <SourceLinks links={current.links} styles={styles} />
    </>
  );
}

function StepBody({ step, styles }: { step: GuideStep; styles: Styles }) {
  return (
    <>
      {step.platforms ? <PlatformPicker step={step} styles={styles} /> : null}
      {step.paragraphs.map((p) => (
        <AppText key={p} style={styles.body}>{p}</AppText>
      ))}
      {step.defaults ? (
        <>
          <View style={styles.defaults} testID="guide-defaults">
            {step.defaults.map((d, i) => (
              <View key={d.label} style={[styles.defaultRow, i > 0 ? styles.defaultDivider : null]}>
                <AppText style={styles.body}>{d.label}</AppText>
                <ValueChip>{d.value}</ValueChip>
              </View>
            ))}
          </View>
          {step.defaultsNote ? <AppText style={styles.caption}>{step.defaultsNote}</AppText> : null}
        </>
      ) : null}
      <SourceLinks links={step.links} styles={styles} />
    </>
  );
}

function GuideStepCard({ step, index, styles, colors }: { step: GuideStep; index: number; styles: Styles; colors: ThemeColors }) {
  return (
    <GlassCard style={styles.stepCard}>
      <ExpandRow
        testID={`guide-step-${step.key}`}
        leading={
          <View style={styles.badge}>
            <AppText style={styles.badgeText}>{String(index + 1)}</AppText>
          </View>
        }
        value={<TabIcon name={STEP_ICONS[step.key]} color={colors.accent} size={16} />}
        title={step.title}
        caption={step.summary}
        label={step.title}
        defaultOpen={step.key === DEFAULT_OPEN_STEP}
        onToggle={(open) => {
          if (open) trackEvent(GUIDE_EVENTS.stepOpened, { step: step.key });
        }}
      >
        <StepBody step={step} styles={styles} />
      </ExpandRow>
    </GlassCard>
  );
}

/** "Start your first league": same content module as the web page (lib/firstLeagueGuide.ts). */
export default function FirstLeagueGuideScreen({ navigation }: Props) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const headerHeight = useHeaderHeight();
  const orbClearance = useOrbClearance();
  const { completeOnboarding } = useOnboarding();

  useEffect(() => {
    trackEvent(GUIDE_EVENTS.viewed);
  }, []);

  const connect = () => {
    trackEvent(GUIDE_EVENTS.connectClicked);
    completeOnboarding();
    navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
  };

  const practice = () => {
    trackEvent(GUIDE_EVENTS.practiceClicked);
    completeOnboarding();
    void Linking.openURL(PRACTICE_APP_URL).catch(() => {});
  };

  return (
    <View style={styles.root}>
      <GridBackground />
      <ScrollView {...FOOTER_SCROLL} contentContainerStyle={[styles.content, { paddingTop: headerHeight + spacing.xl, paddingBottom: orbClearance }]}>
        <AppText style={styles.eyebrow}>{GUIDE_COPY.eyebrow}</AppText>
        <AppText style={styles.title} accessibilityRole="header">{GUIDE_COPY.title}</AppText>
        <AppText style={styles.body}>{GUIDE_COPY.intro}</AppText>

        {GUIDE_STEPS.map((s, i) => (
          <GuideStepCard key={s.key} step={s} index={i} styles={styles} colors={colors} />
        ))}

        <GlassCard style={styles.panel}>
          <AppText style={styles.eyebrow}>{GUIDE_COPY.connectEyebrow}</AppText>
          <AppText style={styles.body}>{GUIDE_COPY.connectBody}</AppText>
          <Button label={GUIDE_COPY.connectCta} onPress={connect} />
          <Button label={GUIDE_COPY.practiceCta} variant="secondary" onPress={practice} />
          <AppText style={styles.caption}>{GUIDE_COPY.practiceNote}</AppText>
        </GlassCard>
      </ScrollView>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' },
    content: { padding: spacing.xl, gap: spacing.md },
    eyebrow: { ...typography.kicker, color: colors.accent },
    title: { fontSize: FS.headline, fontWeight: '700', color: colors.textPrimary },
    body: { fontSize: FS.bodySm, lineHeight: 21, color: colors.textSecondary },
    caption: { fontSize: FS.caption, lineHeight: 17, color: colors.textTertiary },
    panel: { padding: spacing.md, gap: spacing.sm },
    sourceLink: { minHeight: 44, justifyContent: 'center' },
    sourceText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
    defaults: { borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md },
    defaultRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.sm },
    defaultDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    stepCard: { paddingHorizontal: spacing.md, backgroundColor: colors.glassInset },
    badge: { width: 44, height: 44, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accent },
    badgeText: { fontSize: FS.title, fontWeight: '800', color: colors.onAccent },
    platforms: { flexDirection: 'row', gap: spacing.sm },
    platform: { flex: 1, minHeight: 44, alignItems: 'center', gap: 6, paddingVertical: 10, paddingHorizontal: 6, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.glassInset },
    platformOn: { borderColor: colors.accent, backgroundColor: colors.accentMuted },
    platformMark: { width: 36, height: 36, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.accentMuted },
    platformMarkText: { fontWeight: '800', fontSize: FS.body, color: colors.accent },
    platformName: { fontSize: FS.bodySm, fontWeight: '600', color: colors.textSecondary },
    platformNameOn: { color: colors.textPrimary },
  });
}
