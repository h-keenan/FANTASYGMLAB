import React, { useEffect, useMemo, useState } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { useHeaderHeight } from '@react-navigation/elements';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import AppText from '../components/AppText';
import Button from '../components/Button';
import GlassPanel from '../components/GlassPanel';
import GridBackground from '../components/GridBackground';
import PressableScale from '../components/PressableScale';
import SegmentedTabBar from '../components/SegmentedTabBar';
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
import { ExpandRow, ExpandRowGroup } from '../components/ExpandRow';
import { useOrbClearance } from '../lib/orbLayout';
import { radii, spacing, typography, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';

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
  return (
    <>
      {links.map((l) => (
        <PressableScale
          key={l.url}
          onPress={() => void Linking.openURL(l.url).catch(() => {})}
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
      <SegmentedTabBar options={choices.map((c) => ({ key: c.key, label: c.name }))} active={active} onChange={setActive} />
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
                <AppText style={styles.defaultValue}>{d.value}</AppText>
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
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: headerHeight + spacing.xl, paddingBottom: orbClearance }]}>
        <AppText style={styles.eyebrow}>{GUIDE_COPY.eyebrow}</AppText>
        <AppText style={styles.title} accessibilityRole="header">{GUIDE_COPY.title}</AppText>
        <AppText style={styles.body}>{GUIDE_COPY.intro}</AppText>

        <ExpandRowGroup accent={colors.accent} testID="guide-steps">
          {GUIDE_STEPS.map((s) => (
            <ExpandRow
              key={s.key}
              testID={`guide-step-${s.key}`}
              icon={STEP_ICONS[s.key]}
              title={s.title}
              caption={s.summary}
              label={s.title}
              defaultOpen={s.key === DEFAULT_OPEN_STEP}
              onToggle={(open) => {
                if (open) trackEvent(GUIDE_EVENTS.stepOpened, { step: s.key });
              }}
            >
              <StepBody step={s} styles={styles} />
            </ExpandRow>
          ))}
        </ExpandRowGroup>

        <GlassPanel style={styles.panel}>
          <AppText style={styles.eyebrow}>{GUIDE_COPY.connectEyebrow}</AppText>
          <AppText style={styles.body}>{GUIDE_COPY.connectBody}</AppText>
          <Button label={GUIDE_COPY.connectCta} onPress={connect} />
          <Button label={GUIDE_COPY.practiceCta} variant="secondary" onPress={practice} />
          <AppText style={styles.caption}>{GUIDE_COPY.practiceNote}</AppText>
        </GlassPanel>
      </ScrollView>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' },
    content: { padding: spacing.xl, gap: spacing.md },
    eyebrow: { ...typography.kicker, color: colors.accent, textTransform: 'uppercase' },
    title: { fontSize: FS.headline, fontWeight: '700', color: colors.textPrimary },
    body: { fontSize: FS.bodySm, lineHeight: 21, color: colors.textSecondary },
    caption: { fontSize: FS.caption, lineHeight: 17, color: colors.textTertiary },
    panel: { padding: spacing.md, gap: spacing.sm },
    sourceLink: { minHeight: 44, justifyContent: 'center' },
    sourceText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
    defaults: { borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md },
    defaultRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingVertical: spacing.sm },
    defaultDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    defaultValue: { flexShrink: 1, textAlign: 'right', fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
  });
}
