import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import LeaguePulseCard from './LeaguePulseCard';
import TodayMatchupCard from './TodayMatchupCard';
import TodayOverview from './TodayOverview';
import { useDensity } from '../context/DensityContext';
import { useThemeMode } from '../context/ThemeModeContext';
import {
  SAMPLE_BLOCKED_MESSAGE,
  SAMPLE_DASHBOARD_NOTE,
  SAMPLE_LEAGUE_NAME,
} from '../lib/sampleLeague';
import {
  SAMPLE_DASHBOARD_LEAGUE_ID,
  sampleDashboardItems,
  samplePulseTeams,
  sampleTeamSnapshot,
  sampleTodayModel,
} from '../lib/sampleDashboard';
import {
  TeamSnapshotRow,
  WatchlistAlertsSection,
  type DashboardNavigation,
} from '../screens/DashboardScreen';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * The real Dashboard modules (Today hero, rank strip, Watchlist & Alerts,
 * League Activity, Team Snapshot) fed static fictional data. Navigation is a
 * stub that only reports a blocked tap; nothing is fetched, stored or tracked.
 * Web twin: DashboardContent's `sample` mode.
 */
export default function SampleDashboard() {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { showExplanations } = useDensity();
  const [blocked, setBlocked] = React.useState(false);
  const items = useMemo(sampleDashboardItems, []);
  const today = useMemo(() => sampleTodayModel(), []);
  const snapshot = useMemo(sampleTeamSnapshot, []);
  const pulseTeams = useMemo(samplePulseTeams, []);
  const block = () => setBlocked(true);
  const navigation = useMemo(
    () => ({ navigate: () => setBlocked(true) }) as unknown as DashboardNavigation,
    [],
  );
  const leagueId = SAMPLE_DASHBOARD_LEAGUE_ID;
  const leagueName = SAMPLE_LEAGUE_NAME;
  const watchItems = items.filter((item) => item.category !== 'top_priority');

  return (
    <View style={styles.wrap} testID="sample-dashboard">
      <AppText style={styles.note}>{SAMPLE_DASHBOARD_NOTE}</AppText>
      {blocked ? (
        <AppText style={styles.blocked} accessibilityRole="alert" testID="sample-blocked">
          {SAMPLE_BLOCKED_MESSAGE}
        </AppText>
      ) : null}
      {/* The real Today models over fictional fixtures; every navigation is the blocked-tap prompt. */}
      <TodayMatchupCard line={today.line} matchup={null} leagueId={leagueId} leagueName={leagueName} onOpenMatchup={block} move={{ text: today.move.text, onPress: block }} />
      <TodayOverview overview={today.overview} leagueId={leagueId} leagueName={leagueName} onNavigate={block} />
      <WatchlistAlertsSection
        snapshot={snapshot}
        items={watchItems}
        leagueId={leagueId}
        leagueName={leagueName}
        navigation={navigation}
        newRecommendationIds={new Set<string>()}
        showExplanations={showExplanations}
      />
      <LeaguePulseCard teams={pulseTeams} onPress={block} />
      <TeamSnapshotRow snapshot={snapshot} />
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { gap: spacing.md },
    note: { fontSize: FS.label, color: colors.textSecondary, lineHeight: 18 },
    blocked: { fontSize: FS.label, fontWeight: '700', color: colors.accent },
  });
}
