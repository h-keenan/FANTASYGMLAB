import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import CompactModule from './CompactModule';
import GlassCard from './GlassCard';
import Icon from './Icon';
import PressableScale from './PressableScale';
import Tag from './Tag';
import TeamAvatar from './TeamAvatar';
import { useThemeMode } from '../context/ThemeModeContext';
import type { TeamRanking } from '../lib/api';
import { RANKINGS_COPY, rankText, rankTone } from '../lib/leagueRankingsView';
import {
  RANK_BOARD_CONFIG,
  boardScoreText,
  boardSecondaryParts,
  boardSummaryParts,
  boardToggleLabel,
  canCollapseBoard,
  sortByBoard,
  visibleBoardTeams,
  RANK_BOARD_ORDER,
  type RankBoardKey,
} from '../lib/rankBoards';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * One rank board under the League Rankings list (web twin: LeagueRankingsContent RankBoardSection). Collapsed it is one
 * summary line (the leader and where you sit); only an open board mounts its rows (CompactModule's body is not mounted
 * while closed). A row opens the manager profile, like the website.
 */
export default function RankBoardSection({
  board,
  teams,
  myRosterId,
  avatarIdByRoster,
  onOpenTeam,
  forceOpen = false,
}: {
  board: RankBoardKey;
  teams: TeamRanking[];
  myRosterId: string;
  avatarIdByRoster: Record<string, string>;
  /** Opens the manager profile; absent for a league whose platform has no team sheet (an imported league): rows are not tappable. */
  onOpenTeam?: (team: TeamRanking) => void;
  /** A deep link asked for this board: open it now (it can still be collapsed). */
  forceOpen?: boolean;
}) {
  const config = RANK_BOARD_CONFIG[board];
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [expanded, setExpanded] = useState(false);
  const ordered = useMemo(() => sortByBoard(teams, board), [teams, board]);
  const summary = useMemo(() => boardSummaryParts(board, ordered, myRosterId), [board, ordered, myRosterId]);
  const total = ordered.length;
  const collapsible = canCollapseBoard(total);
  return (
    <CompactModule id={`league.board.${board}`} testID={`rank-board-${board}`} title={config.title} parts={summary} forceOpen={forceOpen} icon="standings">
      <AppText style={styles.note}>{config.note}</AppText>
      <GlassCard padding="sm">
        {visibleBoardTeams(ordered, expanded, myRosterId).map((team, index, list) => {
          const rank = team[config.rankField];
          const mine = team.roster_id === myRosterId;
          const tone = rankTone(rank, total);
          const name = team.team_name || 'Team';
          const metric = boardScoreText(board, team[config.scoreField]);
          return (
            <PressableScale
              key={team.roster_id}
              onPress={onOpenTeam ? () => onOpenTeam(team) : undefined}
              disabled={!onOpenTeam}
              accessibilityRole={onOpenTeam ? 'button' : undefined}
              accessibilityLabel={`${name}, ${rankText(rank, team[config.tiedField])}, ${metric} ${config.scoreLabel}${onOpenTeam ? '. Open manager profile' : ''}`}
              testID={`rank-board-${board}-row-${team.roster_id}`}
              style={[styles.row, index < list.length - 1 && styles.rowDivider, mine && styles.rowMine]}
            >
              <AppText style={styles.rowRank}>{rankText(rank, team[config.tiedField])}</AppText>
              {/* team-tap-exempt: the whole row is one tap target that opens the manager profile (team sheet) */}
              <TeamAvatar avatarId={avatarIdByRoster[team.roster_id] ?? team.avatar_url} name={name} seat={team.roster_id} size={40} />
              <View style={styles.rowMain}>
                <View style={styles.nameRow}>
                  {/* team-tap-exempt: the whole row is one tap target that opens the manager profile (team sheet) */}
                  <AppText style={styles.rowName}>{name}</AppText>
                  {mine ? <Tag label={RANKINGS_COPY.you} tone="positive" /> : null}
                </View>
                <AppText style={styles.muted}>{boardSecondaryParts(board, team).join(' · ')}</AppText>
              </View>
              <View style={styles.metricCol}>
                <AppText style={[styles.metric, { color: tone === 'positive' ? colors.success : colors.textPrimary }]}>{metric}</AppText>
                <AppText style={styles.metricLabel}>{config.scoreLabel}</AppText>
              </View>
            </PressableScale>
          );
        })}
        {collapsible ? (
          <PressableScale onPress={() => setExpanded((open) => !open)} accessibilityRole="button" accessibilityState={{ expanded }} accessibilityLabel={boardToggleLabel(total, expanded)} style={styles.toggleRow} testID={`rank-board-${board}-toggle`}>
            <AppText style={styles.toggleLabel}>{boardToggleLabel(total, expanded)}</AppText>
            <Icon name={expanded ? 'chevron-up' : 'chevron-right'} size="sm" color={colors.textSecondary} />
          </PressableScale>
        ) : null}
      </GlassCard>
    </CompactModule>
  );
}

/** The five boards in the website's order, each reporting where it sits (for a deep link's scroll) and opening itself when it is the target. */
export function RankBoardList({
  teams,
  myRosterId,
  avatarIdByRoster,
  onOpenTeam,
  target,
  onSectionLayout,
}: {
  teams: TeamRanking[];
  myRosterId: string;
  avatarIdByRoster: Record<string, string>;
  onOpenTeam?: (team: TeamRanking) => void;
  target: string | null;
  onSectionLayout: (board: RankBoardKey, y: number) => void;
}) {
  return (
    <>
      {RANK_BOARD_ORDER.map((board) => (
        <View key={board} onLayout={(e) => onSectionLayout(board, e.nativeEvent.layout.y)}>
          <RankBoardSection board={board} teams={teams} myRosterId={myRosterId} avatarIdByRoster={avatarIdByRoster} onOpenTeam={onOpenTeam} forceOpen={target === board} />
        </View>
      ))}
    </>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    note: { fontSize: FS.bodySm, color: colors.textSecondary, marginBottom: spacing.sm },
    muted: { fontSize: FS.bodySm, color: colors.textSecondary },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm, paddingHorizontal: spacing.sm, minHeight: 64 },
    rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    rowMine: { borderRadius: radii.md, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.accentMuted },
    rowRank: { minWidth: 34, fontSize: FS.body, fontWeight: '700', color: colors.textSecondary },
    rowMain: { flex: 1, minWidth: 0 },
    nameRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.xs },
    rowName: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary, flexShrink: 1 },
    metricCol: { alignItems: 'flex-end', maxWidth: '30%' },
    metric: { fontSize: FS.title, fontWeight: '700' },
    metricLabel: { fontSize: FS.label, color: colors.textSecondary, textAlign: 'right' },
    toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, paddingHorizontal: spacing.sm },
    toggleLabel: { fontSize: FS.bodySm, fontWeight: '700', color: colors.accent },
  });
}
