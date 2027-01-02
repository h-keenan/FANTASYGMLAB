import React, { useMemo, useState } from 'react';
import { simShowsProjections } from '../lib/simSource';
import { Pressable, View } from 'react-native';

import AppText from './AppText';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import { ListEmpty, ListSummary, ListToolbar, ShowMoreButton } from './ListControls';
import { SkeletonCard } from './Skeleton';
import { SimTeamLogo } from './SimTeamIdentity';
import { SimPlayerLine, SimSectionTitle, createSimStyles, type SimCtx } from './SimGameParts';
import SimTeamCard from './SimTeamCard';
import { useThemeMode } from '../context/ThemeModeContext';
import { SIM_WINDOW_STEP, simWindow } from '../lib/simLayout';
import { simListStats } from '../lib/simDraft';
import { simBlockEntryCount, simBlockNote, simRosterEntries, simRosterPositions, simTeamsByPower, type SimRosterPosFilter } from '../lib/simLeagueRosters';
import type { SimLeagueRostersState } from '../lib/useSimLeagueRosters';
import { SIM_LOAD_ERROR } from '../lib/simErrorCopy';

function Loading({ state, onRetry }: { state: SimLeagueRostersState; onRetry: () => void }) {
  if (state.status === 'error') return <ErrorState title={SIM_LOAD_ERROR.rosters} message="Check your connection and try again." onRetry={onRetry} />;
  return <SkeletonCard rows={6} />;
}

/** Teams view: one glanceable card per team (record, top assets, needs and depth); tap a team for its full roster. */
export function SimLeagueTeamsView({ ctx, state, onRetry }: { ctx: SimCtx; state: SimLeagueRostersState; onRetry: () => void }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  if (state.status !== 'ready') return <Loading state={state} onRetry={onRetry} />;
  return (
    <View style={common.stack} accessibilityLabel="Teams">
      <SimSectionTitle glyph="team" title="Teams" caption={simShowsProjections(ctx.caps) ? "Who has who. Power rank is roster strength right now. Tap a team for its full roster." : "Who has who. Tap a team for its full roster."} />
      {simTeamsByPower(state.teams).map((team) => (
        <SimTeamCard key={team.team_id} team={team} onOpen={ctx.openTeam} />
      ))}
    </View>
  );
}

/**
 * Players view: find any rostered player and see who owns him (tap the owner to open that team), or browse the
 * league position by position (all QBs with owner and value). Reads the same single rosters payload.
 */
export function SimLeaguePlayersView({ ctx, state, onRetry }: { ctx: SimCtx; state: SimLeagueRostersState; onRetry: () => void }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const [pos, setPos] = useState<SimRosterPosFilter>('ALL');
  const [onlyBlock, setOnlyBlock] = useState(false);
  const [text, setText] = useState('');
  const [visible, setVisible] = useState(SIM_WINDOW_STEP);
  const teams = state.status === 'ready' ? state.teams : null;
  const entries = useMemo(() => (teams ? simRosterEntries(teams, pos, text, onlyBlock) : []), [teams, pos, text, onlyBlock]);
  const blockCount = useMemo(() => (teams ? simBlockEntryCount(teams) : 0), [teams]);
  const teamById = useMemo(() => new Map((teams ?? []).map((t) => [t.team_id, t])), [teams]);
  const positions = useMemo(() => (teams ? simRosterPositions(teams) : []), [teams]);
  if (!teams) return <Loading state={state} onRetry={onRetry} />;
  const { shown, remaining } = simWindow(entries, visible);
  return (
    <View style={common.stack} accessibilityLabel="League players">
      <SimSectionTitle glyph="league" title="Find a player" caption="Every rostered player and who owns him. Free agents are on the Players tab." />
      <ListToolbar
        search={{ value: text, onChange: (value) => { setText(value); setVisible(SIM_WINDOW_STEP); }, label: 'Search players or NFL teams' }}
        position={{
          options: [{ value: 'ALL', label: 'All' }, ...positions.map((p) => ({ value: p as string, label: p as string })), ...(blockCount > 0 || onlyBlock ? [{ value: 'BLOCK', label: `On the block ${blockCount}` }] : [])],
          active: onlyBlock ? 'BLOCK' : pos,
          onChange: (key) => {
            setOnlyBlock(key === 'BLOCK');
            setPos(key === 'BLOCK' ? 'ALL' : (key as SimRosterPosFilter));
            setVisible(SIM_WINDOW_STEP);
          },
        }}
        testID="who-toolbar"
      />
      <ListSummary<string> count={entries.length} position={onlyBlock ? null : pos} text={onlyBlock ? `${entries.length} ${entries.length === 1 ? 'player' : 'players'} on a trade block` : undefined} />
      {entries.length === 0 ? (
        text.trim() || pos !== 'ALL' || onlyBlock ? (
          <ListEmpty query={text} position={onlyBlock ? null : pos} filtersOn={pos !== 'ALL' || onlyBlock ? 1 : 0} onClearSearch={() => setText('')} onClearFilters={() => { setPos('ALL'); setOnlyBlock(false); }} />
        ) : (
          <EmptyState icon="search-outline" title="No rostered players yet" subtitle="Free agents are on the Players tab." />
        )
      ) : (
        <View>
          {shown.map(({ player, team }) => (
            <SimPlayerLine
              key={player.id}
              player={player}
              onOpen={ctx.openPlayer}
              stats={simListStats(player, { adp: false })}
              tags={[{ key: 'owner', label: team.is_you ? 'Your team' : team.name, tone: team.is_you ? 'accent' : undefined }]}
              extra={onlyBlock && player.block && !team.is_you ? <AppText style={common.small} testID="block-note">{simBlockNote(teamById.get(team.team_id) ?? { needs: [] }, player.block.why)}</AppText> : undefined}
              trailing={
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Owned by ${team.name}${team.is_you ? ' (you)' : ''}. Open team`}
                  onPress={() => ctx.openTeam(team.team_id)}
                  style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
                >
                  <SimTeamLogo name={team.name} size='row' />
                </Pressable>
              }
            />
          ))}
          <ShowMoreButton pageSize={SIM_WINDOW_STEP} remaining={remaining} onShowMore={() => setVisible((n) => n + SIM_WINDOW_STEP)} />
        </View>
      )}
    </View>
  );
}
