import { spacing } from '../theme';
import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';

import { SimBadgeChips, SimTrophyRow } from './SimAchievements';
import { simTeamBadges, simTeamTrophies } from '../lib/simAchievements';
import AppText from './AppText';
import Button from './Button';
import ErrorState from './ErrorState';
import { SkeletonCard } from './Skeleton';
import { SimSectionTitle, createSimStyles } from './SimGameParts';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import { simHistoryKindLabel, simPlayerAnatomyRef, simSeasonText, type SimTeamHistoryPick, type SimTeamHistoryResponse } from '../lib/simGame';
import { simDraftSlotText, simSeasonRecord, simTeamMoveText, simWhenLabel } from '../lib/simHistory';
import CompactPlayerCard from './CompactPlayerCard';
import { SIM_LOAD_ERROR } from '../lib/simErrorCopy';

function PickRow({ pick }: { pick: SimTeamHistoryPick }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  return (
    <View style={[common.row, common.divider, { paddingVertical: 6 }]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <CompactPlayerCard
          player={simPlayerAnatomyRef(pick)}
          testID="history-pick-player"
          trailing={<AppText style={common.muted}>{simDraftSlotText(pick.round, pick.pick, pick.auto)}</AppText>}
        />
      </View>
    </View>
  );
}

/**
 * A team's History tab: record by season, its draft classes (league draft and every rookie draft) and every trade,
 * claim and cut. Read from GET /teams/{id}/history, fetched once when the tab opens. Twin of web's SimTeamHistory.
 */
export function SimTeamHistory({ gameId, teamId }: { gameId: string; teamId: string }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const [data, setData] = useState<SimTeamHistoryResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [allMoves, setAllMoves] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // A different team or player starts clean: never the previous one's history under the new name.
    setData(null);
    setFailed(false);
    setAllMoves(false);
    api.getSimTeamHistory(gameId, teamId).then(
      (body) => {
        if (cancelled) return;
        if (body.reason) setFailed(true);
        else setData(body);
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [gameId, teamId, attempt]);

  if (failed) {
    return (
      <ErrorState
        title={SIM_LOAD_ERROR.teamHistory}
        message="Check your connection and try again."
        onRetry={() => {
          setFailed(false);
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  if (!data) return <SkeletonCard rows={5} />;
  const seasons = data.seasons ?? [];
  const classes = data.rookie_drafts ?? [];
  const moves = data.moves ?? [];
  const shown = allMoves ? moves : moves.slice(0, 8);
  return (
    <>
      <SimTrophyRow rows={simTeamTrophies(seasons)} />
      {simTeamBadges(data.achievements).length > 0 ? (
        <View style={common.stack} accessibilityLabel="Your achievements">
          <SimSectionTitle glyph="trophy" title="Achievements" />
          <SimBadgeChips items={simTeamBadges(data.achievements)} />
        </View>
      ) : null}
      {seasons.length > 0 ? (
        <View style={common.stack} accessibilityLabel="Record by season">
          <SimSectionTitle glyph="standings" title="Record by season" />
          {seasons.map((s, i) => (
            <View key={s.season} style={[common.stack, i < seasons.length - 1 && common.divider, { paddingBottom: spacing.sm }]}>
              <View style={common.rowBetween}>
                <AppText style={common.bodyStrong}>{simSeasonText(s) || `Season ${s.season}`}</AppText>
                <View style={common.row}>
                  {s.champion ? <ToneBadge label="Champion" color={colors.premium} size="xs" /> : null}
                  <AppText style={common.bodyStrong}>{simSeasonRecord(s)}</AppText>
                </View>
              </View>
              <AppText style={common.muted}>
                {s.pf.toFixed(1)} PF · {s.pa.toFixed(1)} PA
              </AppText>
            </View>
          ))}
        </View>
      ) : null}

      {(data.draft ?? []).length > 0 ? (
        <View style={common.tight} accessibilityLabel="League draft class">
          <SimSectionTitle glyph="draft" title="Draft class" caption="The league draft, round by round." />
          {data.draft!.map((p) => (
            <PickRow key={p.id} pick={p} />
          ))}
        </View>
      ) : null}

      {classes.map((c) => (
        <View key={c.year ?? 'rookies'} style={common.tight} accessibilityLabel={`${c.season_label || c.year || ''} rookie draft`}>
          <SimSectionTitle glyph="draft" title={c.year ? `${c.season_label || c.year} rookie draft` : 'Rookie draft'} />
          {c.picks.map((p) => (
            <PickRow key={p.id} pick={p} />
          ))}
        </View>
      ))}

      <View style={common.stack} accessibilityLabel="Transactions">
        <SimSectionTitle glyph="trade" title="Transactions" caption="Trades, waiver claims and cuts, newest first." />
        {moves.length === 0 ? (
          <AppText style={common.muted}>No moves yet.</AppText>
        ) : (
          shown.map((m, i) => (
            <View key={i} style={[common.stack, i < shown.length - 1 && common.divider, { paddingBottom: spacing.sm }]}>
              <View style={common.row}>
                <ToneBadge label={simWhenLabel(m)} color={colors.textSecondary} size="xs" />
                <ToneBadge label={simHistoryKindLabel(m.kind)} color={colors.premium} size="xs" />
              </View>
              <AppText style={common.body}>{simTeamMoveText(m)}</AppText>
            </View>
          ))
        )}
        {moves.length > 8 ? <Button label={allMoves ? 'Show fewer' : `Show all ${moves.length}`} variant="secondary" onPress={() => setAllMoves((v) => !v)} /> : null}
      </View>
    </>
  );
}
