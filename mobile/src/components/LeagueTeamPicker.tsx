import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import SectionHeading from './SectionHeading';
import { SkeletonCard } from './Skeleton';
import StructuredRow, { StructuredRowList } from './StructuredRow';
import TeamAvatar from './TeamAvatar';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import { simFmtRecord, simGameReasonMessage, type SimImportTeam } from '../lib/simGame';
import { SIM_TEAM_PICK } from '../lib/simPresentation';
import { spacing, FS } from '../theme';

type State = { status: 'loading' } | { status: 'ready'; teams: SimImportTeam[] } | { status: 'error'; message: string };

/**
 * "Which team is yours?" for a league where the account could not be matched to a roster.
 * One tap picks; the caller saves it and asks again with that roster id. Twin of web-next's LeagueTeamPicker.
 */
export default function LeagueTeamPicker({ leagueId, onPick }: { leagueId: string; onPick: (rosterId: string) => void }) {
  const { colors } = useThemeMode();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api.getSimLeagueTeams(leagueId).then(
      (res) => {
        if (cancelled) return;
        if (res.reason || !res.teams?.length) {
          setState({ status: 'error', message: simGameReasonMessage(res.reason || 'league_unavailable', res) });
        } else {
          setState({ status: 'ready', teams: res.teams });
        }
      },
      () => {
        if (!cancelled) setState({ status: 'error', message: SIM_TEAM_PICK.loadError });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [leagueId, attempt]);

  if (state.status === 'loading') return <SkeletonCard rows={4} />;
  if (state.status === 'error') {
    return (
      <View style={styles.stack}>
        <AppText style={[styles.help, { color: colors.warning }]} accessibilityRole="alert">
          {state.message}
        </AppText>
        <Button
          label="Try again"
          variant="secondary"
          onPress={() => {
            setState({ status: 'loading' });
            setAttempt((n) => n + 1);
          }}
        />
      </View>
    );
  }
  return (
    <View style={styles.stack}>
      <SectionHeading title={SIM_TEAM_PICK.title} caption={SIM_TEAM_PICK.body} />
      <StructuredRowList
        items={state.teams}
        top={state.teams.length}
        renderRow={(team) => (
          <StructuredRow
            key={team.roster_id}
            /* team-tap-exempt: a picker row selects the team, it is itself the tap target */
            lead={<TeamAvatar avatarId={team.avatar_id} name={team.team_name} seat={team.roster_id} size={36} />}
            title={team.owner_name && team.owner_name !== team.team_name ? `${team.team_name} (${team.owner_name})` : team.team_name}
            wrapTitle
            pills={[{ key: 'record', label: simFmtRecord(team) }]}
            highlight={team.is_you}
            onOpen={() => onPick(team.roster_id)}
            testID={`sim-team-${team.roster_id}`}
          />
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: spacing.md },
  help: { fontSize: FS.label, lineHeight: 19 },
});
