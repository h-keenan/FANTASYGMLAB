import React from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import CompactModule from './CompactModule';
import PlayerListRow from './PlayerListRow';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import { useThemeMode } from '../context/ThemeModeContext';
import type { InjuryImpactPlayer, TeamSnapshot } from '../lib/api';
import { injuryChipView } from '../lib/injuryChip';
import { TEAM_HEALTH_COPY, hasHealthContext, injuryImpactContextLine, teamHealthKeyInjuries, teamHealthTitle } from '../lib/teamHealthView';
import { spacing, FS } from '../theme';

/**
 * Today's injury-impact module (twin of web-next's components/TodayHealthModule.tsx, same place in the order: under the lineup
 * and scores, above the beginner checklist): why the health flag is up and which players carry it. Collapsed it is one
 * red summary line (the key injuries); tap to expand the players with their photos and an injury chip, red for out and
 * injured-reserve, yellow for Questionable (lib/injuryChip.ts). Nothing renders without health context.
 */
export default function TodayHealthModule({ snapshot, leagueId, leagueName }: { snapshot: TeamSnapshot | null | undefined; leagueId: string; leagueName: string }) {
  const { colors } = useThemeMode();
  const { openPlayer } = usePlayerQuickView();
  if (!snapshot || !hasHealthContext(snapshot)) return null;
  const players = snapshot.top_injury_impact_players ?? [];
  const keyInjuries = teamHealthKeyInjuries(snapshot);
  const fallback = snapshot.top_injury_impact_summary?.trim() ?? '';
  const title = teamHealthTitle(snapshot);
  const open = (player: InjuryImpactPlayer) =>
    openPlayer(
      {
        player_id: player.player_id,
        name: player.name || null,
        position: player.position || null,
        team: player.team || null,
        age: null,
        status: null,
        injury_status: player.injury_status || null,
        tier: player.tier || null,
        score: player.player_value_score,
        overall_rank: null,
        position_rank: null,
        rank_unavailable_reason: null,
        opportunity_label: null,
      },
      { leagueId, leagueName },
    );
  return (
    <View testID="today-health">
      <CompactModule id="today.health" title={title} label={title} icon="roster" tone="danger" parts={[{ key: 'key', text: keyInjuries || fallback }]}>
        <View style={styles.body}>
          {keyInjuries ? <AppText style={[styles.text, { color: colors.textSecondary }]}>{keyInjuries}</AppText> : null}
          {players.length > 0 ? (
            <>
              <AppText style={[styles.label, { color: colors.textTertiary }]}>{TEAM_HEALTH_COPY.drivingFlag}</AppText>
              {players.map((p, i) => {
                const chip = injuryChipView({ status: p.injury_status });
                return (
                  <PlayerListRow
                    key={`${p.player_id || p.name}-${i}`}
                    name={p.name}
                    position={p.position || null}
                    headshotId={p.player_id || null}
                    meta={[
                      { key: 'team', text: p.team },
                      { key: 'why', text: injuryImpactContextLine(p) },
                    ].filter((m) => m.text)}
                    chip={chip ? { label: chip.statusLabel, tone: chip.tone } : null}
                    hurt={Boolean(chip)}
                    onOpen={p.player_id ? () => open(p) : undefined}
                  />
                );
              })}
            </>
          ) : fallback ? (
            <AppText style={[styles.text, { color: colors.textSecondary }]}>{fallback}</AppText>
          ) : null}
        </View>
      </CompactModule>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.sm },
  text: { fontSize: FS.bodySm, lineHeight: 20 },
  label: { fontSize: FS.caption, fontWeight: '700' },
});
