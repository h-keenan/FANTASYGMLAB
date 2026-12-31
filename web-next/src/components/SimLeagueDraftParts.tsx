"use client";

import type { ReactNode } from "react";

import { Button } from "@/components/Button";
import { SectionHeading } from "@/components/SectionHeading";
import { AiSeatMark } from "@/components/SimLeagueParts";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { CompactModule } from "@/components/ui/CompactModule";
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import { DeskColumns } from "@/components/ui/DeskColumns";
import { ListRow } from "@/components/ui/ListRow";
import { Surface } from "@/components/ui/Surface";
import { Tag } from "@/components/ui/Tag";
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
      testId="draft-teams"
      tone="muted"
      persist={false}
      defaultOpen={defaultOpen}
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
                avatar={t.is_ai ? <AiSeatMark /> : <SimTeamLogo name={t.name} size="row" />}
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

/** The commissioner's controls, and nobody else's. The server says which of them work right now. */
export function SimLeagueDraftCommissioner({ room, busy, onRun }: { room: DraftRoom; busy: CommissionerKey | null; onRun: (key: CommissionerKey) => void }) {
  const everyoneHere = room.teams ? room.teams.filter((t) => t.is_person).every((t) => t.here !== false) : null;
  const controls = commissionerControls(room, everyoneHere);
  if (controls.length === 0) return null;
  return (
    <Surface>
      <div className="flex flex-col gap-3" data-testid="draft-commissioner">
        <h2 className="text-base font-bold">Commissioner</h2>
        <div className="flex flex-wrap gap-2">
          {controls.map((c) =>
            c.key === "undo" && c.enabled ? (
              <ConfirmInPlace key={c.key} label={c.label} mode="ask" prompt="Take back the last pick?" confirmLabel="Take back" keepLabel="Keep it" onConfirm={() => onRun(c.key)} />
            ) : (
              <Button
                key={c.key}
                size="sm"
                variant={c.key === "start" || c.key === "pause" || c.key === "resume" ? "primary" : "secondary"}
                loading={busy === c.key}
                disabled={!c.enabled || (busy !== null && busy !== c.key)}
                disabledReason={!c.enabled ? c.why : undefined}
                onClick={() => onRun(c.key)}
              >
                {c.label}
              </Button>
            ),
          )}
        </div>
        {controls.some((c) => !c.enabled && c.why) ? (
          <ul className="m-0 flex list-none flex-col gap-1 p-0 text-caption" style={muted}>
            {controls.filter((c) => !c.enabled && c.why).map((c) => <li key={c.key}>{c.label}: {c.why}</li>)}
          </ul>
        ) : null}
        {room.state === "scheduled" && everyoneHere === false ? <p className="m-0 text-caption" style={muted}>Start now works once everybody is in the room.</p> : null}
      </div>
    </Surface>
  );
}

/** Before the draft: when it starts (a countdown by the server's clock), the order, who is here, and your queue. */
export function SimLeagueScheduled({ room, offsetMs, now, commissioner, teams, queue }: { room: DraftRoom; offsetMs: number; now: number; commissioner: ReactNode; teams: ReactNode; queue: ReactNode }) {
  const toStart = secondsToStart(room.draft.start_at, offsetMs, now);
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
            <div className="flex flex-col gap-2" data-testid="draft-countdown" role="status">
              <span className="text-label font-semibold" style={muted}>Draft room</span>
              <h1 className="text-title font-extrabold">{toStart && toStart > 0 ? `${DRAFT_STARTS_IN} ${countdownText(toStart)}` : DRAFT_WAITING}</h1>
              <p className="m-0 text-sm" style={muted}>{room.draft.start_text}</p>
              {room.draft.start_at ? <p className="m-0 text-sm" style={muted}>Your time: {draftStartLocalText(room.draft.start_at)}</p> : null}
              <p className="m-0 text-sm" style={muted}>{room.draft.seconds} seconds a pick. AI GMs pick for empty seats.</p>
            </div>
          </Surface>
          {commissioner}
          <section className="flex flex-col gap-2" aria-label="Draft order">
            <SectionHeading note="Snake order: the order turns around every round.">Draft order</SectionHeading>
            <Surface padding="none">
              <ol className="m-0 list-none p-0" data-testid="draft-order">
                {order.map((o) => {
                  const team = byId[o.team_id];
                  return (
                    <li key={o.team_id}>
                      <ListRow
                        avatar={team?.is_ai ? <AiSeatMark /> : <SimTeamLogo name={o.name} size="row" />}
                        title={`${o.pick}. ${o.name}${o.team_id === you ? " (you)" : ""}`}
                        titleExtra={team ? <TeamTagChip team={team} /> : undefined}
                      />
                    </li>
                  );
                })}
              </ol>
            </Surface>
          </section>
          {teams}
        </>
      }
      side={queue}
    />
  );
}
