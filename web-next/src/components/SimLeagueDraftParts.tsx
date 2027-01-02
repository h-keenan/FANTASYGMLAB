"use client";

import type { ReactNode } from "react";

import { Button } from "@/components/Button";
import { PillRow } from "@/components/PillRow";
import { SimSectionTitle } from "@/components/SimGameParts";
import { AiSeatMark } from "@/components/SimLeagueParts";
import { GlyphChip, InfoCard } from "@/components/SimSetupParts";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { CompactModule } from "@/components/ui/CompactModule";
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import { DeskColumns } from "@/components/ui/DeskColumns";
import { ListRow } from "@/components/ui/ListRow";
import { Surface } from "@/components/ui/Surface";
import { Tag } from "@/components/ui/Tag";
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
} from "@/lib/simLeagueDraft";

const muted = { color: "var(--color-text-secondary)" } as const;

/** The tag after a name: AI GM and Autopick are said out loud, never left for people to guess. */
export function TeamTagChip({ team }: { team: RoomTeam }) {
  const tag = teamTag(team);
  return tag ? <Tag label={tag} tone="neutral" /> : null;
}

function hereText(team: RoomTeam): string | undefined {
  if (team.is_ai || team.here === null) return undefined;
  return team.here ? "In the room" : "Not here yet";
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
      testId="draft-teams"
      tone="muted"
      persist={false}
      parts={[
        { key: "here", text: `${here} in the room`, strong: true },
        ...(ai ? [{ key: "ai", text: `${ai} AI GM${ai === 1 ? "" : "s"}` }] : []),
        ...(auto ? [{ key: "auto", text: `${auto} on autopick` }] : []),
      ]}
    >
      <Surface padding="none">
        <ul className="m-0 list-none p-0">
          {teams.map((t) => (
            <li key={t.team_id}>
              <ListRow
                avatar={t.is_ai ? <AiSeatMark /> : <SimTeamLogo name={t.name} seat={t.team_id} size="row" />}
                title={teamLabel(t)}
                titleExtra={<TeamTagChip team={t} />}
                subtitle={hereText(t) ?? (t.is_ai ? "Picks for an empty seat" : undefined)}
              />
            </li>
          ))}
        </ul>
      </Surface>
    </CompactModule>
  );
}

/** The commissioner's controls, and nobody else's. The server says which of them work right now. `missing` is set when Start now found people who are not in the room: the commissioner is asked, naming them, before the draft starts without them. */
export function SimLeagueDraftCommissioner({ room, busy, onRun, missing = null, onCancelStart, onPickTime }: { room: DraftRoom; busy: CommissionerKey | null; onRun: (key: CommissionerKey) => void; missing?: string[] | null; onCancelStart?: () => void; onPickTime?: (seconds: number) => void }) {
  const controls = commissionerControls(room);
  if (controls.length === 0) return null;
  return (
    <InfoCard glyph="shield" title="Commissioner" summary="Only you see these controls" testId="draft-commissioner-card">
      <div className="flex flex-col gap-3" data-testid="draft-commissioner">
        {missing && missing.length > 0 ? (
          <div className="flex flex-col gap-2" data-testid="draft-start-anyway">
            <p className="m-0 text-sm" role="alert">{draftStartWithoutPrompt(missing)}</p>
            <div className="flex gap-2">
              <Button size="sm" loading={busy === "startAnyway"} onClick={() => onRun("startAnyway")}>{DRAFT_START_ANYWAY_CONFIRM}</Button>
              <Button size="sm" variant="ghost" disabled={busy === "startAnyway"} onClick={() => onCancelStart?.()}>{DRAFT_START_ANYWAY_KEEP}</Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {controls.map((c) =>
              c.key === "undo" && c.enabled ? (
                <ConfirmInPlace key={c.key} label={c.label} mode="ask" prompt="Take back the last pick?" confirmLabel="Take back" keepLabel="Keep it" onConfirm={() => onRun(c.key)} />
              ) : c.key === "autoAll" ? (
                <ConfirmInPlace key={c.key} label={c.label} mode="ask" prompt={DRAFT_AUTO_ALL_PROMPT} confirmLabel={DRAFT_AUTO_ALL_CONFIRM} keepLabel="Keep it" buttonVariant="secondary" size="sm" onConfirm={() => onRun(c.key)} />
              ) : (
                <Button
                  key={c.key}
                  size="sm"
                  variant={c.key === "start" || c.key === "resume" ? "primary" : "secondary"}
                  loading={busy === c.key}
                  disabled={!c.enabled || (busy !== null && busy !== c.key)}
                  onClick={() => onRun(c.key)}
                >
                  {c.label}
                </Button>
              ),
            )}
          </div>
        )}
        {room.state === "paused" && room.commissioner?.can.pick_time && onPickTime ? (
          <div className="flex flex-col gap-2" data-testid="draft-pick-time">
            <span className="text-sm font-semibold">{DRAFT_SECONDS_LABEL}</span>
            <PillRow ariaLabel={DRAFT_SECONDS_LABEL} variant="scroll" options={DRAFT_PICK_TIMES.map((t) => ({ label: pickTimeShort(t), value: String(t) }))} active={String(room.draft.seconds)} onSelect={(value) => onPickTime(Number(value))} />
          </div>
        ) : null}
        {controls.some((c) => !c.enabled && c.why) ? (
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-caption" style={muted}>
            {controls.filter((c) => !c.enabled && c.why).map((c) => <li key={c.key}>{c.label}: {c.why}</li>)}
          </ul>
        ) : null}
      </div>
    </InfoCard>
  );
}

/** Before the draft: when it starts (a countdown by the server's clock), the order, who is here, and your queue. */
export function SimLeagueScheduled({ room, offsetMs, now, commissioner, autopick, queue }: { room: DraftRoom; offsetMs: number; now: number; commissioner: ReactNode; autopick?: ReactNode; queue: ReactNode }) {
  const toStart = secondsToStart(room.draft.start_at, offsetMs, now);
  const manual = room.draft.when === "manual";
  const you = room.you?.team_id;
  const order = room.order ?? [];
  const byId = Object.fromEntries((room.teams ?? []).map((t) => [t.team_id, t]));
  return (
    <DeskColumns
      sideSize="wide"
      testId="draft-scheduled"
      main={
        <>
          <Surface variant="primary">
            <div className="flex flex-col gap-3" data-testid="draft-countdown" role="status">
              <div className="flex min-w-0 items-center gap-3">
                <GlyphChip glyph="draft" />
                <div className="flex min-w-0 flex-col">
                  <span className="text-label font-semibold" style={muted}>Draft room</span>
                  <h1 className="text-title font-extrabold break-words">{manual ? DRAFT_WAITING : toStart && toStart > 0 ? `${DRAFT_STARTS_IN} ${countdownText(toStart)}` : DRAFT_WAITING}</h1>
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <p className="m-0 text-sm font-semibold" data-testid="draft-when">{room.draft.when_text ?? room.draft.start_text}</p>
                <p className="m-0 text-sm" style={muted}>{room.draft.start_at ? `${manual ? "By itself, your time" : "Your time"}: ${draftStartLocalText(room.draft.start_at)}. ` : ""}{pickTimeText(room.draft.seconds)} a pick.</p>
              </div>
            </div>
          </Surface>
          {autopick}
          {commissioner}
          <CompactModule id="league.draft.order" title="Draft order" testId="draft-order-card" tone="muted" persist={false} parts={draftOrderParts(room)}>
              <ol className="m-0 list-none p-0" data-testid="draft-order">
                {order.map((o) => {
                  const team = byId[o.team_id];
                  return (
                    <li key={o.team_id}>
                      <ListRow
                        avatar={team?.is_ai ? <AiSeatMark /> : <SimTeamLogo name={o.name} seat={o.team_id} size="row" />}
                        title={`${o.pick}. ${o.name}${o.team_id === you ? " (you)" : ""}`}
                        titleExtra={team ? <TeamTagChip team={team} /> : undefined}
                        subtitle={team ? hereText(team) : undefined}
                      />
                    </li>
                  );
                })}
              </ol>
              <p className="m-0 pt-2 text-sm" style={muted}>The order turns around every round.</p>
          </CompactModule>
        </>
      }
      side={queue}
    />
  );
}
