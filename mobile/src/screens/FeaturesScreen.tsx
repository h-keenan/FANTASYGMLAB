import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import PressableScale from '../components/PressableScale';
import { useHeaderHeight } from '@react-navigation/elements';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import AnimatedCard from '../components/AnimatedCard';
import AppText from '../components/AppText';
import GridBackground from '../components/GridBackground';
import IconCircle from '../components/IconCircle';
import SectionHeading from '../components/SectionHeading';
import ToneBadge from '../components/ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { FEATURE_GROUPS, FEATURE_ITEMS, featureTarget, type FeatureLeague } from '../lib/featureCatalog';
import { useLastLeague } from '../lib/useLastLeague';
import { useOrbClearance } from '../lib/orbLayout';
import { pageTopicColor } from '../lib/destinationAccent';
import { useShowProTags } from '../lib/useShowProTags';
import { spacing, type ThemeColors, FS } from '../theme';
import type { RootStackParamList } from '../navigation/RootNavigator';
import Icon from '../components/Icon';
import { FOOTER_SCROLL } from '../lib/footerScroll';
import { useNoLeaguePrompt } from '../lib/noLeaguePrompt';
import { useSavedLeagues } from '../lib/useSavedLeagues';

type Props = NativeStackScreenProps<RootStackParamList, 'Features'>;
type IconName = React.ComponentProps<typeof IconCircle>['name'];

/**
 * "What FantasyDesk can do": every feature grouped by what the user wants to
 * do, one line each, opening for their current league. Web twin:
 * web-next/src/components/FeaturesContent.tsx. The list is
 * lib/featureCatalog.ts. League = the one passed in (Dashboard's Start here
 * card), otherwise the last league opened. Pro tags follow the GM orb: shown
 * only for a confirmed Free plan.
 */
export default function FeaturesScreen({ navigation, route }: Props) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const orbClearance = useOrbClearance();
  const headerHeight = useHeaderHeight();
  const lastLeague = useLastLeague();
  const passed = route.params?.leagueId && route.params?.leagueName ? { leagueId: route.params.leagueId, leagueName: route.params.leagueName } : null;
  const { leagues: saved } = useSavedLeagues();
  const firstSaved = saved[0] ? { leagueId: saved[0].league_id, leagueName: saved[0].league_name || 'League' } : null;
  const league: FeatureLeague | null = passed ?? lastLeague ?? firstSaved;

  const showPro = useShowProTags();
  const promptNoLeague = useNoLeaguePrompt();

  return (
    <View style={styles.root}>
      <GridBackground />
      <ScrollView {...FOOTER_SCROLL} style={styles.container} contentContainerStyle={[styles.content, { paddingTop: headerHeight + spacing.md, paddingBottom: orbClearance }]}>
        <AppText style={styles.subtitle}>
          {league ? `Tap anything to open it for ${league.leagueName}.` : 'Connect a league to open these. League tools open for the league you connect.'}
        </AppText>
        {FEATURE_GROUPS.map((group, groupIndex) => (
          <View key={group.id}>
            <SectionHeading title={group.title} topGap={groupIndex === 0 ? 0 : spacing.md} />
            <AnimatedCard style={styles.groupCard}>
              {FEATURE_ITEMS.filter((item) => item.group === group.id).map((item, index) => (
                <PressableScale
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityLabel={item.name}
                  accessibilityHint={item.line}
                  onPress={() => {
                    const target = featureTarget(item, league);
                    if (!target) {
                      promptNoLeague(item.name);
                      return;
                    }
                    (navigation.navigate as (name: string, params?: object) => void)(target.name, target.params);
                  }}
                  style={[styles.row, index > 0 && styles.rowDivider]}
                >
                  <IconCircle name={item.icon as IconName} color={pageTopicColor(colors, item.id)} style={styles.icon} />
                  <View style={styles.rowText}>
                    <View style={styles.titleRow}>
                      <AppText style={styles.name}>{item.name}</AppText>
                      {item.pro && showPro ? <ToneBadge label="Pro" color={colors.premium} size="xs" /> : null}
                    </View>
                    <AppText style={styles.line}>{item.line}</AppText>
                    {item.extra && showPro ? <AppText style={styles.extra}>{item.extra}</AppText> : null}
                  </View>
                  <Icon name="chevron-right" size="sm" color={colors.accent} />
                </PressableScale>
              ))}
            </AnimatedCard>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' },
    container: { flex: 1, backgroundColor: 'transparent' },
    content: { paddingHorizontal: spacing.lg },
    subtitle: { fontSize: FS.body, color: colors.textSecondary, marginBottom: spacing.md },
    groupCard: { padding: spacing.md, paddingVertical: 0 },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, paddingVertical: spacing.sm },
    rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    icon: {},
    rowText: { flex: 1, minWidth: 0 },
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    name: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    line: { fontSize: FS.bodySm, color: colors.textSecondary },
    extra: { fontSize: FS.label, color: colors.textTertiary },
    chevron: { fontSize: FS.title, color: colors.accent },
  });
}
