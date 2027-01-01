import React, { useEffect, useMemo, useState } from 'react';
import { resolveLeagueLens } from '../lib/lensStore';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { StyleSheet, View } from 'react-native';

import AccentCard from './AccentCard';
import AppText from './AppText';
import DashboardStatRow from './DashboardStatRow';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import Button from './Button';
import { SkeletonModule } from './Skeleton';
import { supabase } from '../lib/supabase';
import { ARCHIVE_COPY, archivedLeagues as pickArchived, activeLeagues, readSavedLeagues, savedLeagueColumns } from '../lib/archivedLeagues';
import { invalidateSavedLeagues } from '../lib/useSavedLeagues';
import SectionHeading from './SectionHeading';
import ToneBadge from './ToneBadge';
import { api, type TeamSnapshot } from '../lib/api';
import type { RootStackParamList } from '../navigation/RootNavigator';
import { getLastLeague, type LastLeague } from '../lib/lastLeague';
import { formatRank } from '../lib/percentile';
import { PORTFOLIO_FREE_HEADING, PORTFOLIO_LOCKED_HEADING, PORTFOLIO_LOCKED_ROWS, portfolioRecordText } from '../lib/portfolioFree';
import { TERMS } from '../lib/terms';
import { useThemeMode } from '../context/ThemeModeContext';
import { spacing, type ThemeColors, FS } from '../theme';

/**
 * Portfolio's Free state (twin of web PortfolioFreeStanding): the one saved league's real standing from the same Today
 * snapshot, then the Pro part locked and named. Renders nothing until the standing loads; the upsell card below it is
 * always the fallback. A brand-new account with no league yet gets the connect / sample-league next step instead.
 */
export default function PortfolioFreeStanding() {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [league, setLeague] = useState<LastLeague | null>(null);
  const [snapshot, setSnapshot] = useState<TeamSnapshot | null>(null);
  const [noLeague, setNoLeague] = useState(false);
  // An account whose only league is archived: it still uses the spot, so it is named here with Restore, never "no league".
  const [archivedOnly, setArchivedOnly] = useState<{ league_id: string; league_name: string | null } | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [restoreFailed, setRestoreFailed] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  useEffect(() => {
    let cancelled = false;
    getLastLeague()
      .then(async (last) => {
        if (cancelled) return;
        if (!last) {
          const all = await readSavedLeagues<{ league_id: string; league_name: string | null }>((withArchivedAt) =>
            supabase.from('saved_leagues').select(savedLeagueColumns('league_id, league_name', withArchivedAt)),
          'all').catch(() => null);
          if (cancelled) return;
          const rows = all?.data ?? [];
          const archived = pickArchived(rows);
          if (activeLeagues(rows).length === 0 && archived.length > 0) setArchivedOnly(archived[0]);
          else setNoLeague(true);
          return;
        }
        const dashboard = await api.getLeagueDashboard(last.leagueId, { lens: await resolveLeagueLens(last.leagueId) });
        if (cancelled) return;
        setLeague(last);
        setSnapshot(dashboard.team_snapshot ?? null);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);
  if (archivedOnly) {
    const restore = async () => {
      setRestoring(true);
      setRestoreFailed(false);
      try {
        const result = await api.restoreSavedLeague(archivedOnly.league_id);
        if (result.ok) {
          invalidateSavedLeagues();
          setArchivedOnly(null);
          setAttempt((n) => n + 1);
        } else setRestoreFailed(true);
      } catch {
        setRestoreFailed(true);
      } finally {
        setRestoring(false);
      }
    };
    return (
      <EmptyState
        icon="archive-outline"
        title={`${(archivedOnly.league_name ?? '').trim() || 'Your league'} is archived`}
        subtitle={restoreFailed ? 'Could not restore it just now. Try again.' : 'It is hidden from your lists but still uses your league spot. Restore it to see your standing.'}
        actionLabel={restoring ? undefined : `${ARCHIVE_COPY.restore}`}
        onPressAction={() => void restore()}
      />
    );
  }
  if (noLeague) {
    return (
      <EmptyState
        icon="layers-outline"
        title="Connect a league to see your standing"
        subtitle="Your record and rank show up here once a league is connected. Or look around a sample league first."
        actionLabel="Connect a league"
        onPressAction={() => navigation.navigate('Home', { openAddLeague: true })}
        secondaryLabel="Explore a sample league first"
        onPressSecondary={() => navigation.navigate('SampleLeague')}
      />
    );
  }
  const retry = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };
  if (failed && !snapshot) return <ErrorState compact title="Could not load your standing" onRetry={retry} />;
  if (!league) return <SkeletonModule lines={2} />;
  if (!snapshot) return <SkeletonModule lines={2} />;
  return (
    <AccentCard accent={colors.accent} style={styles.card}>
      <SectionHeading title={PORTFOLIO_FREE_HEADING} caption={league.leagueName} />
      <Button label="Open league" variant="secondary" size="sm" onPress={() => navigation.navigate('Dashboard', { leagueId: league.leagueId, leagueName: league.leagueName })} />
      <DashboardStatRow
        topic="portfolio"
        items={[
          { label: 'Record', icon: 'flag-outline', value: portfolioRecordText(snapshot) },
          { label: TERMS.thisSeason, icon: 'trophy-outline', value: formatRank(snapshot.power_rank, snapshot.power_rank_tied), why: 'power_rank' },
          { label: TERMS.longTerm, icon: 'shield-outline', iconColor: colors.violet, value: formatRank(snapshot.franchise_rank, snapshot.franchise_rank_tied), why: 'franchise_rank' },
        ]}
      />
      <View style={styles.lockedHead}>
        <AppText style={styles.lockedTitle}>{PORTFOLIO_LOCKED_HEADING}</AppText>
        <ToneBadge label="Pro" color={colors.premium} size="xs" />
      </View>
      {PORTFOLIO_LOCKED_ROWS.map((row) => (
        <AppText key={row} style={styles.lockedRow}>
          {row}
        </AppText>
      ))}
    </AccentCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: { gap: spacing.sm },
    lockedHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    lockedTitle: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.5, color: colors.textTertiary },
    lockedRow: { minHeight: 36, fontSize: FS.bodySm, color: colors.textSecondary },
  });
}
