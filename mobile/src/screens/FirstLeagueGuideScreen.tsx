import React, { useEffect, useMemo, useState } from 'react';
import { Linking, ScrollView, Share, StyleSheet, View } from 'react-native';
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
import { trackUse } from '../lib/analytics';
import {
  DEFAULT_GUIDE_PLATFORM,
  GUIDE_CONTENT,
  GUIDE_COPY,
  GUIDE_FEATURE,
  GUIDE_PLATFORMS,
  GUIDE_PLATFORM_CLICKED_ACTION,
  GUIDE_VIEWED_ACTION,
  INVITE_MESSAGE,
  RECOMMENDED_SETTINGS,
  type GuidePlatform,
} from '../lib/firstLeagueGuide';
import { useOrbClearance } from '../lib/orbLayout';
import { radii, spacing, typography, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'FirstLeagueGuide'>;

const OPTIONS = GUIDE_PLATFORMS.map((p) => ({ key: p, label: GUIDE_CONTENT[p].name }));

/** "Start your first league": same content module as the web page (lib/firstLeagueGuide.ts). */
export default function FirstLeagueGuideScreen({ navigation }: Props) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const headerHeight = useHeaderHeight();
  const orbClearance = useOrbClearance();
  const { completeOnboarding } = useOnboarding();
  const [platform, setPlatform] = useState<GuidePlatform>(DEFAULT_GUIDE_PLATFORM);
  const content = GUIDE_CONTENT[platform];

  useEffect(() => {
    trackUse(GUIDE_FEATURE, GUIDE_VIEWED_ACTION);
  }, []);

  const pick = (key: GuidePlatform) => {
    setPlatform(key);
    trackUse(GUIDE_FEATURE, GUIDE_PLATFORM_CLICKED_ACTION, { props: { platform: key } });
  };

  const connect = () => {
    completeOnboarding();
    navigation.reset({ index: 0, routes: [{ name: 'Home' }] });
  };

  return (
    <View style={styles.root}>
      <GridBackground />
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: headerHeight + spacing.xl, paddingBottom: orbClearance }]}>
        <AppText style={styles.eyebrow}>{GUIDE_COPY.eyebrow}</AppText>
        <AppText style={styles.title} accessibilityRole="header">{GUIDE_COPY.title}</AppText>
        <AppText style={styles.body}>{GUIDE_COPY.intro}</AppText>

        <GlassPanel style={styles.panel}>
          <AppText style={styles.eyebrow}>{GUIDE_COPY.pickerLabel}</AppText>
          <SegmentedTabBar options={OPTIONS} active={platform} onChange={pick} />
          <AppText style={styles.body}>{content.summary}</AppText>
        </GlassPanel>

        {content.steps.map((s, i) => (
          <GlassPanel key={`${platform}-${s.title}`} style={styles.pointRow}>
            <View style={styles.tag}>
              <AppText style={styles.tagText}>{String(i + 1)}</AppText>
            </View>
            <View style={styles.pointText}>
              <AppText style={styles.rowTitle}>{s.title}</AppText>
              <AppText style={styles.rowBody}>{s.body}</AppText>
              <PressableScale
                onPress={() => void Linking.openURL(s.source.url).catch(() => {})}
                accessibilityRole="link"
                accessibilityLabel={`${GUIDE_COPY.sourceLead} ${s.source.label}`}
                style={styles.sourceLink}
              >
                <AppText style={styles.sourceText}>{`${GUIDE_COPY.sourceLead} ${s.source.label}`}</AppText>
              </PressableScale>
            </View>
          </GlassPanel>
        ))}
        {content.note ? <AppText style={styles.caption}>{content.note}</AppText> : null}

        <GlassPanel style={styles.panel}>
          <AppText style={styles.eyebrow}>{GUIDE_COPY.settingsEyebrow}</AppText>
          <AppText style={styles.sectionTitle}>{GUIDE_COPY.settingsTitle}</AppText>
          {RECOMMENDED_SETTINGS.map((s) => (
            <View key={s.label} style={styles.settingRow}>
              <View style={styles.settingTop}>
                <AppText style={styles.rowBody}>{s.label}</AppText>
                <AppText style={styles.settingValue}>{s.value}</AppText>
              </View>
              <AppText style={styles.caption}>{s.why}</AppText>
            </View>
          ))}
          <AppText style={styles.caption}>{GUIDE_COPY.settingsNote}</AppText>
        </GlassPanel>

        <GlassPanel style={styles.panel}>
          <AppText style={styles.sectionTitle}>{GUIDE_COPY.inviteTitle}</AppText>
          <AppText style={styles.caption}>{GUIDE_COPY.inviteIntro}</AppText>
          <AppText style={styles.rowBody}>{INVITE_MESSAGE}</AppText>
          <Button
            label={GUIDE_COPY.copyLabel}
            variant="secondary"
            onPress={() => void Share.share({ message: INVITE_MESSAGE }).catch(() => {})}
          />
        </GlassPanel>

        <AppText style={styles.caption}>{`${GUIDE_COPY.safetyTitle}. ${GUIDE_COPY.safetyBody}`}</AppText>

        <GlassPanel style={styles.panel}>
          <AppText style={styles.sectionTitle}>{GUIDE_COPY.connectTitle}</AppText>
          <AppText style={styles.rowBody}>{GUIDE_COPY.connectBody}</AppText>
          <Button label={GUIDE_COPY.connectCta} onPress={connect} />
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
    sectionTitle: { fontSize: FS.title, fontWeight: '700', color: colors.textPrimary },
    panel: { padding: spacing.md, gap: spacing.sm },
    pointRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, padding: spacing.md },
    pointText: { flex: 1, gap: spacing.xs },
    tag: { width: 44, height: 44, borderRadius: radii.md, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.border },
    tagText: { fontWeight: '700', color: colors.accent },
    rowTitle: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary },
    rowBody: { fontSize: FS.bodySm, lineHeight: 21, color: colors.textSecondary },
    sourceLink: { minHeight: 44, justifyContent: 'center' },
    sourceText: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
    settingRow: { gap: 2 },
    settingTop: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md },
    settingValue: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textPrimary },
  });
}
