import React, { useEffect, useMemo } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import AppText from '../components/AppText';
import GridBackground from '../components/GridBackground';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';

import Button from '../components/Button';
import { useOpenExternal } from '../components/useOpenExternal';
import ContentSections, { type ContentSection } from '../components/ContentSections';
import legalContent from '../data/legalContent.json';
import { legalPagesFor, type LegalContentFile } from '../lib/legalPages';
import { SUPPORT_EMAIL } from '../lib/support';
import { useOrbClearance } from '../lib/orbLayout';
import { useThemeMode } from '../context/ThemeModeContext';
import { spacing, typography, type ThemeColors } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';

type Props = NativeStackScreenProps<RootStackParamList, 'LegalPage'>;

interface LegalPage {
  title: string;
  kicker: string;
  note: string;
  sections: ContentSection[];
}

// The iPhone app reads Apple's wording, Android Google's, the web the website's (lib/legalPages.ts).
const PAGES = legalPagesFor(legalContent as LegalContentFile<LegalPage>, Platform.OS);
const LAST_UPDATED = (legalContent as { lastUpdated: string }).lastUpdated;

export default function LegalPageScreen({ route, navigation }: Props) {
  const openExternal = useOpenExternal();
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const page = PAGES[route.params.pageKey];

  useEffect(() => {
    navigation.setOptions({ title: page?.title ?? 'Legal' });
  }, [navigation, page]);

  if (!page) {
    return (
      <View style={styles.root}>
        <GridBackground />
        <View style={[styles.center, { paddingTop: headerHeight }]}>
          <AppText style={styles.error}>This page isn't available.</AppText>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <GridBackground />
      <ScrollView style={styles.container} contentContainerStyle={[styles.content, { paddingBottom: orbClearance, paddingTop: headerHeight + spacing.xl }]}>
        <AppText style={styles.kicker}>{page.kicker}</AppText>
        <AppText style={styles.note}>{page.note}</AppText>

        <ContentSections sections={page.sections} collapsible />

        <Button label={`Email ${SUPPORT_EMAIL}`} onPress={() => openExternal(`mailto:${SUPPORT_EMAIL}`)} />

        <AppText style={styles.lastUpdated}>Last updated {LAST_UPDATED}</AppText>
      </ScrollView>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' },
    container: { flex: 1, backgroundColor: 'transparent' },
    content: { padding: spacing.xl, paddingBottom: spacing.xl * 4 },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.xl,
    },
    kicker: {
      ...typography.body,
      fontWeight: '600',
      color: colors.textSecondary,
      marginBottom: spacing.xs,
    },
    note: {
      ...typography.body,
      color: colors.textSecondary,
      marginBottom: spacing.xl,
      lineHeight: 22,
    },
    lastUpdated: {
      ...typography.caption,
      color: colors.textSecondary,
      marginTop: spacing.lg,
      textAlign: 'center',
    },
    error: { color: colors.danger, textAlign: 'center' },
  });
}
