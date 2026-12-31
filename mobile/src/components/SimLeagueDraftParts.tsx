import React, { type ReactNode } from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import CompactModule from './CompactModule';
import ConfirmInPlace from './ConfirmInPlace';
import Surface from './GlassCard';
import ListRow from './ListRow';
import SectionHeading from './SectionHeading';
import { createSimStyles } from './SimGameParts';
import { AiSeatMark } from './SimLeagueViews';
import { SimTeamLogo } from './SimTeamIdentity';
import Tag from './Tag';
import { useThemeMode } from '../context/ThemeModeContext';
import {
  DRAFT_STARTS_IN,
  DRAFT_WAITING,
  commissionerControls,
  countdownText,
  draftStartLocalText,
  secondsToStart,
  teamLabel,
  teamTag,
  type CommissionerKey,
  type DraftRoom,
  type RoomTeam,
} from '../lib/simLeagueDraft';
import { useMemo } from 'react';

/** The tag after a name: AI GM and Autopick are said out loud, never left for people to guess. */
export function TeamTagChip({ team }: { team: RoomTeam }) {
  const tag = teamTag(team);
  return tag ? <Tag label={tag} tone="neutral" /> : null;
}

function hereText(team: RoomTeam): string | undefined {
  if (team.is_ai || team.here === null) return undefined;
  return team.here ? 'In the room' : 'Not here yet';
}

/** Everyone in the draft: who is in the room, who is an AI GM and who is on autopick. Tap to open. */
export function SimLeagueDraftTeams({ room, defaultOpen = false }: { room: DraftRoom; defaultOpen?: boolean }) {
  const teams = room.teams ?? [];
  if (teams.length === 0) return null;
  const here = teams.filter((t) => t.here).length;
  const ai = teams.filter((t) => t.is_ai).length;
  const auto = teams.filter((t) => t.auto && !t.is_ai).length;
  return (
    <CompactModule
      id="league.draft.teams"
      title="Teams"
      testID="draft-teams"
      tone="muted"
      persist={false}
      defaultOpen={defaultOpen}
      parts={[
        { key: 'here', text: `${here} in the room`, strong: true },
        ...(ai ? [{ key: 'ai', text: `${ai} AI GM${ai === 1 ? '' : 's'}` }] : []),
        ...(auto ? [{ key: 'auto', text: `${auto} on autopick` }] : []),
      ]}
    >
      <Surface padding="none">
        {teams.map((t) => (
          <ListRow
            key={t.team_id}
            avatar={t.is_ai ? <AiSeatMark /> : <SimTeamLogo name={t.name} size="row" />}
            title={teamLabel(t)}
            subtitle={hereText(t) ?? (t.is_ai ? 'Picks for an empty seat' : undefined)}
            trailing={<TeamTagChip team={t} />}
          />
        ))}
      </Surface>
    </CompactModule>
  );
}

/** The commissioner's controls, and nobody else's. The server says which of them work right now. */
export function SimLeagueDraftCommissioner({ room, busy, onRun }: { room: DraftRoom; busy: CommissionerKey | null; onRun: (key: CommissionerKey) => void }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const everyoneHere = room.teams ? room.teams.filter((t) => t.is_person).every((t) => t.here !== false) : null;
  const controls = commissionerControls(room, everyoneHere);
  if (controls.length === 0) return null;
  const why = controls.filter((c) => !c.enabled && c.why);
  return (
    <Surface>
      <View style={common.stack} testID="draft-commissioner">
        <AppText style={common.bodyStrong}>Commissioner</AppText>
        <View style={common.wrapRow}>
          {controls.map((c) =>
            c.key === 'undo' && c.enabled ? (
              <ConfirmInPlace key={c.key} label={c.label} mode="ask" prompt="Take back the last pick?" confirmLabel="Take back" keepLabel="Keep it" buttonVariant="danger" onConfirm={() => onRun(c.key)} />
            ) : (
              <Button
                key={c.key}
                size="sm"
                label={c.label}
                variant={c.key === 'start' || c.key === 'pause' || c.key === 'resume' ? 'primary' : 'secondary'}
                loading={busy === c.key}
                disabled={!c.enabled || (busy !== null && busy !== c.key)}
                disabledReason={!c.enabled ? c.why : undefined}
                onPress={() => onRun(c.key)}
              />
            ),
          )}
        </View>
        {why.map((c) => (
          <AppText key={c.key} style={common.muted}>{c.label}: {c.why}</AppText>
        ))}
        {room.state === 'scheduled' && everyoneHere === false ? <AppText style={common.muted}>Start now works once everybody is in the room.</AppText> : null}
      </View>
    </Surface>
  );
}

/** Before the draft: when it starts (a countdown by the server's clock), the order, who is here, and your queue. */
export function SimLeagueScheduled({ room, offsetMs, now, commissioner, teams, queue }: { room: DraftRoom; offsetMs: number; now: number; commissioner: ReactNode; teams: ReactNode; queue: ReactNode }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const toStart = secondsToStart(room.draft.start_at, offsetMs, now);
  const you = room.you?.team_id;
  const order = room.order ?? [];
  const byId = Object.fromEntries((room.teams ?? []).map((t) => [t.team_id, t]));
  return (
    <View style={common.stack} testID="draft-scheduled">
      <Surface primary>
        <View style={common.tight} testID="draft-countdown" accessibilityRole="header">
          <AppText style={common.muted}>Draft room</AppText>
          <AppText style={common.title}>{toStart && toStart > 0 ? `${DRAFT_STARTS_IN} ${countdownText(toStart)}` : DRAFT_WAITING}</AppText>
          <AppText style={common.small}>{room.draft.start_text}</AppText>
          {room.draft.start_at ? <AppText style={common.small}>Your time: {draftStartLocalText(room.draft.start_at)}</AppText> : null}
          <AppText style={common.small}>{room.draft.seconds} seconds a pick. AI GMs pick for empty seats.</AppText>
        </View>
      </Surface>
      {commissioner}
      <View style={common.stack}>
        <SectionHeading title="Draft order" caption="Snake order: the order turns around every round." />
        <Surface padding="none">
          <View testID="draft-order">
            {order.map((o) => {
              const team = byId[o.team_id];
              return (
                <ListRow
                  key={o.team_id}
                  avatar={team?.is_ai ? <AiSeatMark /> : <SimTeamLogo name={o.name} size="row" />}
                  title={`${o.pick}. ${o.name}${o.team_id === you ? ' (you)' : ''}`}
                  trailing={team ? <TeamTagChip team={team} /> : undefined}
                />
              );
            })}
          </View>
        </Surface>
      </View>
      {teams}
      {queue}
    </View>
  );
}
