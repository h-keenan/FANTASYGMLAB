import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import ErrorState from './ErrorState';
import Icon from './Icon';
import PlayerName from './PlayerName';
import PositionBadge from './PositionBadge';
import PressableScale from './PressableScale';
import ProspectAvatar from './ProspectAvatar';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { api, type CollegeProspect, type DraftPickAsset } from '../lib/api';
import { nextPickOf, pickChipLabel, prospectListDetail, prospectStatSummary, topProspectsAtPick } from '../lib/prospectProfile';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * Draft Center Overview module: the 3-4 best projected prospects for the class of the user's next pick, best score first,
 * with a tag where a prospect fits a thin spot, linking to the full list on the Prospects tab. Web twin: web-next/src/components/TopProspectsAtPick.tsx.
 */
export default function TopProspectsAtPick({
  myPicks,
  needPositions,
  onSeeAll,
}: {
  myPicks: readonly DraftPickAsset[];
  needPositions: ReadonlySet<string> | null;
  onSeeAll: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const pick = useMemo(() => nextPickOf(myPicks), [myPicks]);
  const season = pick?.season ?? undefined;
  const [rows, setRows] = useState<CollegeProspect[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api
      .getCollegeProspects({ sort: 'projected', limit: 20, draft_year: season })
      .then((result) => {
        if (!cancelled) setRows(result.prospects);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [season, retry]);

  const top = useMemo(() => (rows ? topProspectsAtPick(rows, pick, needPositions) : null), [rows, pick, needPositions]);
  const chip = pickChipLabel(pick);

  if (top && top.rows.length === 0 && !failed) {
    // Only the "no scores yet" message: one compact line that still opens the full list.
    const message = `No projected scores yet${pick?.season ? ` for the ${pick.season} class` : ''}`;
    return (
      <PressableScale
        style={styles.compact}
        onPress={onSeeAll}
        testID="top-prospects-at-pick"
        accessibilityRole="button"
        accessibilityLabel={`Top prospects at your pick. ${message}. They appear once a prospect has a season of stats. See all prospects`}
      >
        <View style={styles.compactText}>
          <AppText style={styles.title}>Top prospects at your pick</AppText>
          <AppText style={styles.body}>{message}</AppText>
        </View>
        {chip ? <ToneBadge label={chip} color={colors.accent} /> : null}
        <Icon name="arrow-right" size="md" color={colors.accent} />
      </PressableScale>
    );
  }

  return (
    <View style={styles.card} testID="top-prospects-at-pick">
      <View style={styles.head}>
        <AppText style={styles.title}>Top prospects at your pick</AppText>
        {chip ? <ToneBadge label={chip} color={colors.accent} /> : null}
      </View>
      {failed ? (
        <ErrorState compact title="Couldn't load prospects" message="Check your connection and try again." onRetry={() => { setFailed(false); setRetry((n) => n + 1); }} />
      ) : !top ? (
        <AppText style={styles.muted}>Loading prospects and last season&apos;s stats</AppText>
      ) : top.rows.length === 0 ? (
        <AppText style={styles.body}>No projected scores yet{pick?.season ? ` for the ${pick.season} class` : ''}. They appear once a prospect has a season of stats.</AppText>
      ) : (
        <>
          <AppText style={styles.body}>{top.copy}</AppText>
          {top.rows.map((row) => (
            <View key={row.id} style={styles.row} testID="top-prospect-row">
              <ProspectAvatar logo={row.school_logo_url} position={row.position} size={40} />
              <View style={styles.identity}>
                <View style={styles.nameRow}>
                  <PlayerName name={row.name} short style={styles.name} />
                  <PositionBadge position={row.position} />
                  {needPositions?.has(row.position.toUpperCase()) ? <ToneBadge label="Fits a need" color={colors.success} size="xs" /> : null}
                </View>
                <AppText style={styles.muted}>
                  {[prospectListDetail(row.school, row.class_year, null), prospectStatSummary(row.position, row.last_season)].filter(Boolean).join(' · ')}
                </AppText>
              </View>
              <View style={styles.score}>
                <AppText style={styles.scoreValue}>{row.projected_rating?.value}</AppText>
                <AppText style={styles.scoreTag}>Proj.</AppText>
              </View>
            </View>
          ))}
          <AppText style={styles.muted}>Projected scores are estimates, not scouting grades.</AppText>
        </>
      )}
      <PressableScale style={styles.seeAll} onPress={onSeeAll} accessibilityRole="button" accessibilityLabel="See all prospects">
        <AppText style={styles.seeAllText}>See all prospects</AppText>
        <Icon name="arrow-right" size="md" color={colors.accent} />
      </PressableScale>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: { gap: spacing.sm, backgroundColor: colors.glass, borderRadius: radii.md, borderWidth: StyleSheet.hairlineWidth * 1.5, borderColor: colors.glassBorder, padding: spacing.md },
    compact: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48, backgroundColor: colors.glass, borderRadius: radii.md, borderWidth: StyleSheet.hairlineWidth * 1.5, borderColor: colors.glassBorder, paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
    compactText: { flex: 1, minWidth: 0 },
    head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, flexWrap: 'wrap' },
    title: { fontSize: FS.bodyLg, fontWeight: '800', color: colors.textPrimary },
    body: { fontSize: FS.bodySm, color: colors.textSecondary },
    muted: { fontSize: FS.caption, color: colors.textTertiary },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.sm, borderRadius: radii.md, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
    identity: { flex: 1, minWidth: 0, gap: 2 },
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    name: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary, flexShrink: 1 },
    score: { alignItems: 'flex-end' },
    scoreValue: { fontSize: FS.titleSm, fontWeight: '800', color: colors.accent },
    scoreTag: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary },
    seeAll: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, paddingHorizontal: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border },
    seeAllText: { fontSize: FS.body, fontWeight: '700', color: colors.accent },
  });
}
