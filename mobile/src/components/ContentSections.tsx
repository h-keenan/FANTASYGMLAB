import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import AppText from './AppText';
import GlassCard from './GlassCard';
import { ExpandRow } from './ExpandRow';
import { legalSectionIcon, splitBulletLeadIn } from '../lib/legalSections';

import { useThemeMode } from '../context/ThemeModeContext';
import { spacing, typography, type ThemeColors, FS } from '../theme';

export interface ContentSection {
  title: string;
  paragraphs: string[];
  bullets: string[];
}

/** Shared renderer for static prose pages (Legal, How We Evaluate) that
 * ship as generator-backed JSON — see scripts/export_legal_content.py and
 * scripts/export_methodology_content.py. */
function SectionBody({ section, styles }: { section: ContentSection; styles: ReturnType<typeof createStyles> }) {
  return (
    <>
      {section.paragraphs.map((paragraph) => (
        <AppText key={paragraph} style={styles.paragraph}>
          {paragraph}
        </AppText>
      ))}
      {section.bullets.map((bullet) => {
        const split = splitBulletLeadIn(bullet);
        return (
          <View key={bullet} style={styles.bulletRow}>
            <AppText style={styles.bulletMark}>{'•'}</AppText>
            <AppText style={styles.bulletText}>
              {split ? (
                <>
                  <AppText style={styles.bulletLead}>{split.lead}</AppText>
                  {split.sep}
                  {split.rest}
                </>
              ) : (
                bullet
              )}
            </AppText>
          </View>
        );
      })}
    </>
  );
}

/** `collapsible` (the legal pages): each section is a frosted glass card, an icon chip + title row that expands to the full
 * text (the first one starts open). Default: plain headed sections (How We Evaluate). */
export default function ContentSections({ sections, collapsible = false }: { sections: ContentSection[]; collapsible?: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <>
      {sections.map((section, index) =>
        collapsible ? (
          <GlassCard padding="none" key={section.title} style={styles.card}>
            <ExpandRow
              testID={`legal-section-${index}`}
              icon={legalSectionIcon(section.title)}
              title={section.title}
              label={section.title}
              defaultOpen={index === 0}
            >
              <SectionBody section={section} styles={styles} />
            </ExpandRow>
          </GlassCard>
        ) : (
          <View key={section.title} style={styles.section}>
            <AppText style={styles.sectionTitle}>{section.title}</AppText>
            <SectionBody section={section} styles={styles} />
          </View>
        ),
      )}
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    section: { marginBottom: spacing.xl },
    card: { marginBottom: spacing.md, paddingHorizontal: spacing.md },
    sectionTitle: {
      fontSize: FS.titleSm,
      fontWeight: '700',
      color: colors.textPrimary,
      marginBottom: spacing.sm,
    },
    paragraph: {
      ...typography.body,
      color: colors.textPrimary,
      lineHeight: 23,
      marginBottom: spacing.sm,
    },
    bulletRow: { flexDirection: 'row', marginBottom: spacing.sm, paddingLeft: spacing.xs },
    bulletMark: { color: colors.textSecondary, marginRight: spacing.sm },
    bulletText: { flex: 1, ...typography.body, color: colors.textPrimary, lineHeight: 22 },
    bulletLead: { fontWeight: '700' },
  });
}
