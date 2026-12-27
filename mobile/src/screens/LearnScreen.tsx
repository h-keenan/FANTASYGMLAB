import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';

import AppText from '../components/AppText';
import DeskHeader from '../components/desk/DeskHeader';
import DeskScaffold from '../components/desk/DeskScaffold';
import { DeskSection, DestinationRowView } from '../components/desk/DeskParts';
import GlassCard from '../components/GlassCard';
import { useThemeMode } from '../context/ThemeModeContext';
import { learnItems } from '../lib/beginnerDesk';
import { LEARN_GUIDES } from '../lib/learnGuides';
import { fontWeights, spacing, type ThemeColors, FS } from '../theme';

/** Learn (Beginner Desk tab; twin of web's LearnPage): the beginner glossary in one place, plus the guides we already have. Nothing new is written here. */
export default function LearnScreen() {
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const term: string | undefined = route.params?.term;
  // The word the Desk pointed at comes first, so opening it from "Learn one thing" shows it without scrolling.
  const items = useMemo(() => {
    const all = learnItems();
    const first = all.find((i) => i.key === term);
    return first ? [first, ...all.filter((i) => i !== first)] : all;
  }, [term]);
  return (
    <DeskScaffold testID="learn">
      <DeskHeader title="Learn" />
      <DeskSection title="Words you will see">
        {items.map((item, i) => (
          <View key={item.key} style={[styles.item, i < items.length - 1 && styles.divider]} testID={`learn-term-${item.key}`}>
            <AppText style={styles.itemTitle}>{item.title}</AppText>
            <AppText style={styles.itemBody}>{item.body}</AppText>
          </View>
        ))}
      </DeskSection>
      <View style={{ gap: spacing.md }}>
        <AppText style={styles.heading} accessibilityRole="header">
          Guides
        </AppText>
        <GlassCard padding="none">
          {LEARN_GUIDES.map((g, i) => (
            <DestinationRowView key={g.route} title={g.title} subtitle={g.subtitle} onPress={() => navigation.navigate(g.route)} divider={i < LEARN_GUIDES.length - 1} testID={`learn-guide-${g.route}`} />
          ))}
        </GlassCard>
      </View>
    </DeskScaffold>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    item: { paddingVertical: spacing.md, paddingHorizontal: spacing.lg, gap: spacing.xs },
    divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    itemTitle: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    itemBody: { fontSize: FS.body, lineHeight: 22, color: colors.textSecondary },
    heading: { fontSize: FS.title, lineHeight: 26, fontWeight: fontWeights.bold, color: colors.textPrimary },
  });
}
