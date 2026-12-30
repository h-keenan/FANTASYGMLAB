import React from 'react';
import { StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import Button from './Button';
import SectionHeading from './SectionHeading';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { espnRouteSupported, isEspnLeagueId } from '../lib/leaguePlatform';
import { spacing } from '../theme';

/**
 * "What to do next" button row for screens that otherwise end in a dead end
 * (Matchup, News). Mirrors web-next's components/NextSteps.tsx: keep the
 * step list and copy identical.
 */
export type NextStepKey = 'matchup' | 'waivers' | 'trade-hub' | 'trade-finder' | 'trade-analyzer' | 'my-team' | 'alerts' | 'gm-plan';

type StepRoute = 'Matchup' | 'Waivers' | 'Trades' | 'MyTeam' | 'Dashboard' | 'GmPlan';

export const NEXT_STEPS: Record<
  NextStepKey,
  { label: string; route: StepRoute; params?: { initialTab: 'block' | 'search' | 'make' } | { focus: 'alerts' } }
> = {
  matchup: { label: 'Check your lineup', route: 'Matchup' },
  waivers: { label: 'Find a waiver add', route: 'Waivers' },
  'trade-hub': { label: 'See trade ideas', route: 'Trades' },
  'trade-finder': { label: 'See other packages in Trade Finder', route: 'Trades', params: { initialTab: 'search' } },
  'trade-analyzer': { label: 'Analyze a trade', route: 'Trades', params: { initialTab: 'make' } },
  'my-team': { label: 'Review your roster', route: 'MyTeam' },
  alerts: { label: 'See news on your players', route: 'Dashboard', params: { focus: 'alerts' } },
  'gm-plan': { label: 'Open your GM Plan', route: 'GmPlan' },
};

/** Never offer a page this league cannot open: an imported league has no Trade Ideas, Finder, Waivers or GM Plan. */
export function openNextSteps(steps: NextStepKey[], leagueId: string): NextStepKey[] {
  if (!isEspnLeagueId(leagueId)) return steps;
  return steps.filter((step) => espnRouteSupported(NEXT_STEPS[step].route) && step !== 'trade-hub' && step !== 'trade-finder');
}

export default function NextSteps({
  title = 'What to do next',
  steps,
  leagueId,
  leagueName,
}: {
  title?: string;
  steps: NextStepKey[];
  leagueId: string;
  leagueName: string;
}) {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const open = openNextSteps(steps, leagueId);
  if (!leagueId || open.length === 0) return null;
  return (
    <View style={styles.wrap} testID="next-steps">
      <SectionHeading title={title} />
      <View style={open.length === 2 ? styles.row : styles.column}>
        {open.map((step) => (
          <Button
            key={step}
            variant="secondary"
            size="sm"
            style={open.length === 2 ? styles.cell : undefined}
            label={NEXT_STEPS[step].label}
            trailingIcon="arrow-right"
            onPress={() => {
              const target = NEXT_STEPS[step];
              navigation.navigate(target.route as 'Matchup', { leagueId, leagueName, ...(target.params ?? {}) } as never);
            }}
          />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: spacing.md, marginBottom: spacing.md },
  // Even grid: two steps share one row at equal width; three or more stack full-width (never 2 + 1 at uneven widths).
  row: { flexDirection: 'row', gap: spacing.sm },
  column: { flexDirection: 'column', alignSelf: 'stretch', gap: spacing.sm },
  cell: { flex: 1 },
});
