import React, { type ReactNode } from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import CompactModule from './CompactModule';
import ConfirmInPlace from './ConfirmInPlace';
import Surface from './GlassCard';
import SegmentedTabBar from './SegmentedTabBar';
import ListRow from './ListRow';
import { createSimStyles, SimSectionTitle } from './SimGameParts';
import { AiSeatMark } from './SimLeagueViews';
import { GlyphChip, InfoCard } from './SimSetupParts';
import { SimTeamLogo } from './SimTeamIdentity';
import Tag from './Tag';
import { useThemeMode } from '../context/ThemeModeContext';
import { spacing } from '../theme';
import {
  DRAFT_AUTO_ALL_CONFIRM,
  DRAFT_AUTO_ALL_PROMPT,
  DRAFT_START_ANYWAY_CONFIRM,
  DRAFT_START_ANYWAY_KEEP,
  DRAFT_PICK_TIMES,
  DRAFT_SECONDS_LABEL,
  DRAFT_STARTS_IN,
  DRAFT_WAITING,
  commissionerControls,
  countdownText,
  draftOrderParts,
  draftStartLocalText,
  draftStartWithoutPrompt,
  pickTimeShort,
  pickTimeText,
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
export function SimLeagueDraftTeams({ room }: { room: DraftRoom }) {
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
            avatar={t.is_ai ? <AiSeatMark /> : <SimTeamLogo name={t.name} seat={t.team_id} size="row" />}
            title={teamLabel(t)}
            subtitle={hereText(t) ?? (t.is_ai ? 'Picks for an empty seat' : undefined)}
            trailing={<TeamTagChip team={t} />}
          />
        ))}
      </Surface>
    </CompactModule>
  );
}

/** The commissioner's controls, and nobody else's. The server says which of them work right now. `missing` is set when Start now found people who are not in the room: the commissioner is asked, naming them, before the draft starts without them. */
export function SimLeagueDraftCommissioner({ room, busy, onRun, missing = null, onCancelStart, onPickTime }: { room: DraftRoom; busy: CommissionerKey | null; onRun: (key: CommissionerKey) => void; missing?: string[] | null; onCancelStart?: () => void; onPickTime?: (seconds: number) => void }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const controls = commissionerControls(room);
  if (controls.length === 0) return null;
  const why = controls.filter((c) => !c.enabled && c.why);
  return (
    <InfoCard glyph="shield" title="Commissioner" summary="Only you see these controls" testID="draft-commissioner-card">
      <View style={common.stack} testID="draft-commissioner">
        {missing && missing.length > 0 ? (
          <View style={common.stack} testID="draft-start-anyway">
            <AppText style={common.small} accessibilityRole="alert">{draftStartWithoutPrompt(missing)}</AppText>
            <View style={common.wrapRow}>
              <Button size="sm" label={DRAFT_START_ANYWAY_CONFIRM} loading={busy === 'startAnyway'} onPress={() => onRun('startAnyway')} />
              <Button size="sm" variant="ghost" label={DRAFT_START_ANYWAY_KEEP} disabled={busy === 'startAnyway'} onPress={() => onCancelStart?.()} />
            </View>
          </View>
        ) : (
          <View style={common.wrapRow}>
            {controls.map((c) =>
              c.key === 'undo' && c.enabled ? (
                <ConfirmInPlace key={c.key} label={c.label} mode="ask" prompt="Take back the last pick?" confirmLabel="Take back" keepLabel="Keep it" buttonVariant="danger" onConfirm={() => onRun(c.key)} />
              ) : c.key === 'autoAll' ? (
                <ConfirmInPlace key={c.key} label={c.label} mode="ask" prompt={DRAFT_AUTO_ALL_PROMPT} confirmLabel={DRAFT_AUTO_ALL_CONFIRM} keepLabel="Keep it" buttonVariant="secondary" size="sm" onConfirm={() => onRun(c.key)} />
              ) : (
                <Button
                  key={c.key}
                  size="sm"
                  label={c.label}
                  variant={c.key === 'start' || c.key === 'resume' ? 'primary' : 'secondary'}
                  loading={busy === c.key}
                  disabled={!c.enabled || (busy !== null && busy !== c.key)}
                  onPress={() => onRun(c.key)}
                />
              ),
            )}
          </View>
        )}
        {room.state === 'paused' && room.commissioner?.can.pick_time && onPickTime ? (
          <View style={common.tight} testID="draft-pick-time">
            <AppText style={common.bodyStrong}>{DRAFT_SECONDS_LABEL}</AppText>
            <SegmentedTabBar<string> scrollable options={DRAFT_PICK_TIMES.map((t) => ({ key: String(t), label: pickTimeShort(t) }))} active={String(room.draft.seconds)} onChange={(key) => onPickTime(Number(key))} />
          </View>
        ) : null}
        {why.map((c) => (
          <AppText key={c.key} style={common.muted}>{c.label}: {c.why}</AppText>
        ))}
      </View>
    </InfoCard>
  );
}

/** Before the draft: when it starts (a countdown by the server's clock), the order, who is here, and your queue. */
export function SimLeagueScheduled({ room, offsetMs, now, commissioner, autopick, queue }: { room: DraftRoom; offsetMs: number; now: number; commissioner: ReactNode; autopick?: ReactNode; queue: ReactNode }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const toStart = secondsToStart(room.draft.start_at, offsetMs, now);
  const manual = room.draft.when === 'manual';
  const you = room.you?.team_id;
  const order = room.order ?? [];
  const byId = Object.fromEntries((room.teams ?? []).map((t) => [t.team_id, t]));
  return (
    <View style={common.stack} testID="draft-scheduled">
      <Surface primary>
        <View style={common.stack} testID="draft-countdown">
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <GlyphChip glyph="draft" />
            <View style={{ flex: 1, minWidth: 0 }}>
              <AppText style={common.muted}>Draft room</AppText>
              <AppText style={common.title} accessibilityRole="header">{manual ? DRAFT_WAITING : toStart && toStart > 0 ? `${DRAFT_STARTS_IN} ${countdownText(toStart)}` : DRAFT_WAITING}</AppText>
            </View>
          </View>
          <View style={common.tight}>
            <AppText style={common.bodyStrong} testID="draft-when">{room.draft.when_text ?? room.draft.start_text}</AppText>
            <AppText style={common.small}>{room.draft.start_at ? `${manual ? 'By itself, your time' : 'Your time'}: ${draftStartLocalText(room.draft.start_at)}. ` : ''}{pickTimeText(room.draft.seconds)} a pick.</AppText>
          </View>
        </View>
      </Surface>
      {autopick}
      {commissioner}
      <CompactModule id="league.draft.order" title="Draft order" testID="draft-order-card" tone="muted" persist={false} parts={draftOrderParts(room)}>
          <View testID="draft-order">
            {order.map((o) => {
              const team = byId[o.team_id];
              return (
                <ListRow
                  key={o.team_id}
                  avatar={team?.is_ai ? <AiSeatMark /> : <SimTeamLogo name={o.name} seat={o.team_id} size="row" />}
                  title={`${o.pick}. ${o.name}${o.team_id === you ? ' (you)' : ''}`}
                  subtitle={team ? hereText(team) : undefined}
                  trailing={team ? <TeamTagChip team={team} /> : undefined}
                />
              );
            })}
          </View>
          <AppText style={common.small}>The order turns around every round.</AppText>
      </CompactModule>
      {queue}
    </View>
  );
}
