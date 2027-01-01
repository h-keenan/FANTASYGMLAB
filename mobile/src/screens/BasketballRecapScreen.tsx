import React, { useCallback, useMemo, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useHeaderHeight } from '@react-navigation/elements';

import AppText from '../components/AppText';
import BasketballRecapShareModal from '../components/BasketballRecapShareModal';
import Button from '../components/Button';
import EmptyState from '../components/EmptyState';
import ErrorState from '../components/ErrorState';
import GlassCard from '../components/GlassCard';
import GridBackground from '../components/GridBackground';
import RefreshFailedStrip from '../components/RefreshFailedStrip';
import PlayerLine from '../components/PlayerLine';
import { SkeletonRows } from '../components/Skeleton';
import { useThemeMode } from '../context/ThemeModeContext';
import { trackUse } from '../lib/analytics';
import { api } from '../lib/api';
import { basketballData, isBasketballUnavailable, type BasketballWeek } from '../lib/basketball';
import { BB_RECAP_COPY, bbBuildRecap } from '../lib/basketballRecap';
import { LOAD_LOADING, loadFailed, loadRetrying, loadSucceeded, type LoadState } from '../lib/loadState';
import { abbreviatePlayerName } from '../lib/formatPlayerName';
import { FOOTER_SCROLL } from '../lib/footerScroll';
import { useOrbClearance } from '../lib/orbLayout';
import { FS, radii, spacing, type ThemeColors } from '../theme';
import { LargeTitle } from '../components/TitleKit';

/** `null` data is the "not available" answer; a failed refresh keeps the recap on screen (lib/loadState.ts). */
type Load = LoadState<BasketballWeek | null>;

/** Basketball week recap, built only from settled picks. Twin of web components/BasketballRecap.tsx. */
export default function BasketballRecapScreen() {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const headerHeight = useHeaderHeight();
  const orbClearance = useOrbClearance();
  const [load, setLoad] = useState<Load>(LOAD_LOADING);
  const [refreshing, setRefreshing] = useState(false);
  const [sharing, setSharing] = useState(false);
  const viewed = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const body = await api.basketball.getWeek();
      if (isBasketballUnavailable(body)) return setLoad(loadSucceeded(null));
      const week = basketballData(body);
      setLoad((cur) => (week ? loadSucceeded(week) : loadFailed(cur, BB_RECAP_COPY.loadFailed)));
    } catch {
      setLoad((cur) => loadFailed(cur, BB_RECAP_COPY.loadFailed));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const recap = useMemo(() => (load.status === 'ready' && load.data ? bbBuildRecap(load.data, abbreviatePlayerName) : null), [load]);
  if (recap && !viewed.current) {
    viewed.current = true;
    trackUse('basketball', 'recap_viewed');
  }

  const shell = (children: React.ReactNode) => (
    <View style={styles.root}>
      <GridBackground />
      <ScrollView
        {...FOOTER_SCROLL}
        contentContainerStyle={[styles.content, { paddingTop: headerHeight + spacing.md, paddingBottom: orbClearance }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void refresh().finally(() => setRefreshing(false)); }} tintColor={colors.textSecondary} />}
      >
        {children}
      </ScrollView>
    </View>
  );

  if (load.status === 'loading') return shell(<SkeletonRows />);
  if (load.status === 'error') return shell(<ErrorState message={BB_RECAP_COPY.loadFailed} onRetry={() => { setLoad(LOAD_LOADING); void refresh(); }} />);
  if (!load.data) {
    // "Unavailable" is a stored answer; a later failed refresh keeps it but says the refresh failed, so offline never reads as unavailable alone.
    return shell(
      <>
        {load.refreshFailed ? <RefreshFailedStrip onRetry={() => { setLoad((cur) => loadRetrying(cur)); void refresh(); }} /> : null}
        <EmptyState icon="basketball-outline" title={BB_RECAP_COPY.unavailableTitle} subtitle={BB_RECAP_COPY.unavailableBody} />
      </>,
    );
  }

  return (
    <>
      {shell(
        <>
          {/* The page name once (the header carries no title) and no Back button: the header's back already goes there. */}
          <LargeTitle>{BB_RECAP_COPY.title}</LargeTitle>
          {load.refreshFailed ? <RefreshFailedStrip onRetry={() => { setLoad((cur) => loadRetrying(cur)); void refresh(); }} /> : null}
          {!recap ? (
            <EmptyState icon="basketball-outline" title={BB_RECAP_COPY.emptyTitle} subtitle={BB_RECAP_COPY.emptyBody} />
          ) : (
            <>
              <GlassCard variant="primary" padding="lg">
                <AppText style={styles.label}>{recap.weekLabel || BB_RECAP_COPY.yourWeek}</AppText>
                <View style={styles.totalRow}>
                  <AppText style={styles.total} testID="basketball-recap-total">{recap.total}</AppText>
                  <AppText style={styles.count}>{recap.countLabel}</AppText>
                </View>
                <AppText style={styles.average} testID="basketball-recap-average">{recap.average}</AppText>
              </GlassCard>
              <GlassCard padding="sm">
                {/* Rows divided inside the one card: no card inside a card. The best pick is marked by its tag. */}
                {recap.rows.map((row, index) => (
                  <View key={row.playerId} style={[styles.row, index < recap.rows.length - 1 && styles.rowDivider]} testID="basketball-recap-row">
                    <PlayerLine name={row.name} position={row.pos} team={row.team} detail={row.game} value={row.pointsText} />
                    {row.best || row.repicked ? (
                      <View style={styles.tags}>
                        {row.best ? (
                          <View style={[styles.tag, { borderColor: colors.premium }]}>
                            <AppText style={[styles.tagText, { color: colors.premium }]}>{BB_RECAP_COPY.bestPick}</AppText>
                          </View>
                        ) : null}
                        {row.repicked ? (
                          <View style={[styles.tag, { borderColor: colors.borderStrong }]}>
                            <AppText style={[styles.tagText, { color: colors.textSecondary }]}>{BB_RECAP_COPY.repicked}</AppText>
                          </View>
                        ) : null}
                      </View>
                    ) : null}
                  </View>
                ))}
              </GlassCard>
              {recap.lesson ? (
                <GlassCard padding="md" style={{ gap: spacing.xs }} testID="basketball-recap-lesson">
                  <AppText style={styles.lessonTitle} accessibilityRole="header">{BB_RECAP_COPY.lessonTitle}</AppText>
                  <AppText style={styles.lesson}>{recap.lesson}</AppText>
                </GlassCard>
              ) : null}
              <Button
                label={BB_RECAP_COPY.share}
                onPress={() => {
                  trackUse('basketball', 'recap_shared');
                  setSharing(true);
                }}
                testID="basketball-recap-share"
              />
            </>
          )}
        </>,
      )}
      {recap ? <BasketballRecapShareModal visible={sharing} onClose={() => setSharing(false)} recap={recap} /> : null}
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: 'transparent' },
    content: { paddingHorizontal: spacing.md, gap: spacing.md },
    titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    title: { fontSize: FS.headline, fontWeight: '700', color: colors.textPrimary },
    label: { fontSize: FS.label, fontWeight: '700', color: colors.textSecondary },
    totalRow: { flexDirection: 'row', alignItems: 'flex-end', flexWrap: 'wrap', gap: spacing.sm },
    total: { fontSize: FS.display, fontWeight: '700', color: colors.textPrimary },
    count: { fontSize: FS.bodySm, fontWeight: '700', color: colors.textSecondary, paddingBottom: spacing.xs },
    average: { fontSize: FS.bodySm, color: colors.textSecondary },
    row: { gap: spacing.xs, paddingVertical: spacing.md, paddingHorizontal: spacing.xs },
    rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    tags: { flexDirection: 'row', gap: spacing.sm },
    tag: { borderWidth: 1, borderRadius: radii.pill, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs },
    tagText: { fontSize: FS.caption, fontWeight: '700' },
    lessonTitle: { fontSize: FS.label, fontWeight: '700', color: colors.accent },
    lesson: { fontSize: FS.body, color: colors.textPrimary },
  });
}
