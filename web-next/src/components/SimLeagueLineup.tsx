"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SectionHeading } from "@/components/SectionHeading";
import { SkeletonCard } from "@/components/Skeleton";
import { FriendPausedBanner } from "@/components/SimFriendLeagueParts";
import { LeaguePlayerPhoto, LeaguePlayerRow, muted } from "@/components/SimLeagueParts";
import { useLeagueCommand, useLeagueLoad, useLeagueToast, useNow } from "@/components/SimLeagueHooks";
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import { DeskColumns, DeskGrid } from "@/components/ui/DeskColumns";
import { LetterGrade } from "@/components/ui/LetterGrade";
import { ListRow } from "@/components/ui/ListRow";
import { Sheet } from "@/components/ui/Sheet";
import { Surface } from "@/components/ui/Surface";
import { Tag } from "@/components/ui/Tag";
import { PositionBadge } from "@/components/PositionBadge";
import { SimLeagueScreens } from "@/components/SimLeagueGame";
import { api } from "@/lib/api";
import { friendLineupTitle } from "@/lib/simFriendLeague";
import { OVER_COMMITTED_NOTE, claimSubtitle, claimsStanding, overCommitted } from "@/lib/simFriendWaivers";
import {
  CLAIMS_NOTE,
  LEAGUES_NOT_OPEN,
  awayTakenText,
  LEAGUE_FIND_PLAYERS,
  LEAGUE_LOAD_ERROR,
  LEAGUE_REFRESH_ERROR,
  LEAGUE_TAKE_BACK,
  assignSlot,
  commandsClosed,
  leagueGoneTitle,
  leagueReasonMessage,
  lineupDirty,
  lineupPayload,
  lineupWarnings,
  slotCandidates,
  slotNames,
  type CommandOutcome,
  type LeagueDayResponse,
  type LeagueLineupResponse,
  type LineupEdit,
} from "@/lib/simLeagues";
import { metaPartsFromLine } from "@/lib/playerMetaFit";

const CLOSED = "Moves are closed until game time passes.";

/** Set your lineup by hand, see your waiver claims and cancel one, and cut a player. Mobile twin: SimLeagueViews.tsx (SimLeagueLineupView). */
function SimLeagueLineupClassic({ id }: { id: string }) {
  const now = useNow();
  const toast = useLeagueToast();
  const cmd = useLeagueCommand(id);
  const load = useCallback(async () => {
    const [home, lineup] = await Promise.all([api.getLeagueHome(id), api.getLeagueLineup(id)]);
    return { ok: home.ok && lineup.ok, reason: home.reason || lineup.reason, home, lineup };
  }, [id]);
  const res = useLeagueLoad(load, (d) => (d.home.league as { next_due_at?: string | null } | undefined)?.next_due_at ?? null, LEAGUE_LOAD_ERROR, id);
  const [edit, setEdit] = useState<LineupEdit | null>(null);
  const [pick, setPick] = useState<number | null>(null);
  const baseWeek = useRef<number | null>(null);
  const server = res.data?.ok ? res.data.lineup : null;
  const editRef = useRef(edit);
  useEffect(() => {
    editRef.current = edit;
  });

  useEffect(() => {
    if (!server) return;
    const have = editRef.current;
    const same = baseWeek.current === server.week;
    const dirty = have !== null && same && lineupDirty(have.slots, serverEdit(server).slots);
    baseWeek.current = server.week;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the server's lineup becomes the draft unless a change is waiting to be saved
    if (!dirty) setEdit(serverEdit(server));
  }, [server]);

  if (res.state === "off") return <main className="page-shell page-shell-desk"><EmptyState title={LEAGUES_NOT_OPEN.title} subtitle={LEAGUES_NOT_OPEN.subtitle} centered /></main>;
  if (res.state === "loading") return <main className="page-shell page-shell-desk flex flex-col gap-4"><DeskGrid className="gap-4"><SkeletonCard lines={6} /><SkeletonCard lines={4} /></DeskGrid></main>;
  if (res.state === "error" || !res.data) return <main className="page-shell page-shell-desk"><ErrorState compact message={res.error || LEAGUE_LOAD_ERROR} onRetry={res.reload} /></main>;
  if (!res.data.ok && leagueGoneTitle(res.data.reason) !== "League not found") return <main className="page-shell page-shell-desk"><EmptyState title={leagueGoneTitle(res.data.reason)} subtitle={leagueReasonMessage(res.data.reason)} centered /></main>;
  if (!res.data.ok || !server || !edit) return <main className="page-shell page-shell-desk"><ErrorState compact message={leagueReasonMessage(res.data.reason)} onRetry={res.reload} /></main>;

  const day = res.data.home.ok && !res.data.home.lobby ? (res.data.home as LeagueDayResponse) : null;
  const closed = commandsClosed(day?.league.commands_close_at, now);
  const ai = day?.you.mode === "autopilot";
  const locked = closed || cmd.busy;
  const dirty = lineupDirty(edit.slots, serverEdit(server).slots);
  const names = slotNames(edit.slots);
  const warnings = lineupWarnings(edit.slots);

  const settle = (out: CommandOutcome | null, okText: string) => {
    if (!out) return;
    if (out.kind === "done") toast.say(okText, "success");
    else toast.say(out.message, "error");
    if (out.kind === "closed" || out.kind === "week_moved") baseWeek.current = null;
    if (out.kind !== "retry") res.reload();
  };

  return (
    <main className="page-shell page-shell-desk flex flex-col gap-4">
      <h1 className="text-xl font-extrabold">{day && day.league.kind === "friends" ? friendLineupTitle(day) : `Lineup${day ? `, day ${day.league.day}` : ""}`}</h1>
      {res.refreshFailed ? <RefreshFailedStrip text={LEAGUE_REFRESH_ERROR} onRetry={res.reload} /> : null}
      <FriendPausedBanner league={day?.league} friend={res.data.home.friend} />
      {ai ? (
        <Surface>
          <div className="flex flex-col gap-2" data-testid="ai-seat">
            <p className="text-sm" role="status">{awayTakenText(day?.you.away)}</p>
            <Button fullWidth loading={cmd.busy} disabled={closed} disabledReason={closed ? CLOSED : undefined} onClick={async () => settle(await cmd.run({ kind: "check_in" }, server.week), "You are back in control.")}>{LEAGUE_TAKE_BACK}</Button>
          </div>
        </Surface>
      ) : null}
      {closed ? <p className="text-sm" role="status" style={muted}>{CLOSED}</p> : null}
      <DeskColumns
        main={
          <>
            <SectionHeading note={server.set_by_hand ? "Set by you this week" : "Sets itself if you do nothing"}>Starters</SectionHeading>
            <Surface padding="none">
              {edit.slots.map((s, i) => (
                <ListRow
                  key={`${s.slot}-${i}`}
                  avatar={s.player ? <LeaguePlayerPhoto player={s.player} /> : <PositionBadge position={s.slot} label={names[i]} />}
                  title={s.player?.name ?? "Empty"}
                  subtitle={s.player ? undefined : "Tap to fill this slot"}
                  metaParts={s.player ? metaPartsFromLine(s.player.pos, s.player.team, names[i]) : undefined}
                  trailing={s.player ? <span className="flex items-center gap-2">{s.player.status !== "healthy" ? <Tag label={s.player.status === "out" ? "Out" : "Bye"} tone={s.player.status === "out" ? "caution" : "neutral"} /> : null}<LetterGrade grade={s.player} /></span> : undefined}
                  onPress={locked ? undefined : () => setPick(i)}
                  ariaLabel={`${names[i]}: ${s.player?.name ?? "empty"}. Change`}
                />
              ))}
            </Surface>
            {warnings.length > 0 ? (
              <ul className="flex flex-col gap-1 text-sm" style={{ color: "var(--color-warning)" }} data-testid="lineup-warnings">
                {warnings.map((w) => <li key={w}>{w}</li>)}
              </ul>
            ) : null}
            <Button fullWidth loading={cmd.busy} disabled={!dirty || closed} disabledReason={closed ? CLOSED : !dirty ? "Change a slot first." : undefined} onClick={async () => settle(await cmd.run({ kind: "lineup", slots: lineupPayload(edit.slots) }, server.week), "Lineup saved.")}>
              Save lineup
            </Button>
            {dirty ? <Button fullWidth variant="ghost" onClick={() => setEdit(serverEdit(server))}>Undo changes</Button> : null}
            <SectionHeading note={`${edit.bench.length} on the bench`}>Bench</SectionHeading>
            {edit.bench.length === 0 ? (
              <p className="text-sm" style={muted}>Nobody on the bench.</p>
            ) : (
              <Surface padding="none">
                {edit.bench.map((p) => (
                  <div key={p.id} className="relative">
                    <LeaguePlayerRow
                      player={p}
                      trailing={
                        <ConfirmInPlace
                          variant="button"
                          label="Cut"
                          ariaLabel={`Cut ${p.name}`}
                          mode="ask"
                          overlay="parent"
                          prompt={`Cut ${p.name}? He goes back to free agents.`}
                          confirmLabel="Cut"
                          keepLabel="Keep"
                          size="sm"
                          disabled={locked}
                          errorText="Could not cut. Try again."
                          onConfirm={async () => {
                            const out = await cmd.run({ kind: "cut", player: p.id }, server.week);
                            if (!out) return false;
                            settle(out, `${p.name} was cut.`);
                            return out.kind === "done";
                          }}
                        />
                      }
                    />
                  </div>
                ))}
              </Surface>
            )}
          </>
        }
        side={
          <>
            <SectionHeading note={CLAIMS_NOTE}>Waiver claims</SectionHeading>
            {claimsStanding(server.wire) ? <p className="text-sm font-semibold" data-testid="league-wire">{claimsStanding(server.wire)}</p> : null}
            {server.claims.length === 0 ? (
              <p className="text-sm" style={muted}>No claims this week.</p>
            ) : (
              <Surface padding="none">
                {server.claims.map((c, i) => (
                  <div key={c.id} className="relative">
                    <LeaguePlayerRow
                      player={c.add}
                      subtitle={claimSubtitle(c, i, server.claims.length, server.wire)}
                      trailing={
                        <ConfirmInPlace
                          variant="button"
                          label="Cancel claim"
                          ariaLabel={`Cancel the claim for ${c.add.name}`}
                          mode="ask"
                          overlay="parent"
                          prompt="Cancel this claim?"
                          confirmLabel="Cancel claim"
                          keepLabel="Keep"
                          size="sm"
                          disabled={locked}
                          errorText="Could not cancel. Try again."
                          onConfirm={async () => {
                            const out = await cmd.run({ kind: "cancel_claim", id: c.id }, server.week);
                            if (!out) return false;
                            settle(out, "Claim cancelled.");
                            return out.kind === "done";
                          }}
                        />
                      }
                    />
                  </div>
                ))}
              </Surface>
            )}
            {overCommitted(server.claims, server.wire) ? <p className="text-sm" role="status" style={muted}>{OVER_COMMITTED_NOTE}</p> : null}
            <ButtonLink href={`/sim-leagues/${id}/players`} variant="secondary" fullWidth>{LEAGUE_FIND_PLAYERS}</ButtonLink>
          </>
        }
      />
      <Sheet open={pick !== null} onClose={() => setPick(null)} title={pick !== null ? `Pick for ${names[pick]}` : "Pick a player"} size="sm">
        {pick !== null ? (
          <Surface padding="none">
            {slotCandidates(edit, pick).map(({ player, from }) => (
              <LeaguePlayerRow
                key={player.id}
                player={player}
                subtitle={from === "slot" ? "Swap with a starter" : "From the bench"}
                onPress={() => {
                  setEdit(assignSlot(edit, pick, player));
                  setPick(null);
                }}
              />
            ))}
            {edit.slots[pick]?.player ? <ListRow title="Leave empty" onPress={() => { setEdit(assignSlot(edit, pick, null)); setPick(null); }} chevron={false} /> : null}
            {slotCandidates(edit, pick).length === 0 ? <p className="p-3 text-sm" style={muted}>Nobody else can play here.</p> : null}
          </Surface>
        ) : null}
      </Sheet>
      {toast.node}
    </main>
  );
}

function serverEdit(l: LeagueLineupResponse): LineupEdit {
  return { slots: l.slots.map((s) => ({ ...s })), bench: [...l.bench] };
}

/** The solo game's team screen for a shared league; today's page stays for a league the solo screens cannot show (real NFL players, not started). */
export function SimLeagueLineup({ id }: { id: string }) {
  return <SimLeagueScreens id={id} screen="team" fallback={<SimLeagueLineupClassic id={id} />} shell />;
}
