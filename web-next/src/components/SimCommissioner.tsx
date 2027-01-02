"use client";

import { DeskGrid } from "@/components/ui/DeskColumns";
import { useRouter } from "@/lib/useAppRouter";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { Input } from "@/components/Input";
import { PillRow } from "@/components/PillRow";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SectionHeading } from "@/components/SectionHeading";
import { SkeletonCard } from "@/components/Skeleton";
import { useLeagueLoad, useNow } from "@/components/SimLeagueHooks";
import { SimTeamLogo } from "@/components/SimTeamIdentity";
import { ListRow } from "@/components/ui/ListRow";
import { Sheet } from "@/components/ui/Sheet";
import { Surface } from "@/components/ui/Surface";
import { Tag } from "@/components/ui/Tag";
import { api } from "@/lib/api";
import { createSingleFlight } from "@/lib/latestRequest";
import { simErrorText } from "@/lib/simErrorText";
import {
  COMMISSIONER_DONE,
  COMMISSIONER_KEEP,
  COMMISSIONER_NOT_AVAILABLE,
  COMMISSIONER_NOT_YOU,
  COMMISSIONER_PAUSE_LABEL,
  COMMISSIONER_RENAME_LABEL,
  COMMISSIONER_RESUME_LABEL,
  COMMISSIONER_RULES_LABEL,
  COMMISSIONER_RULES_NOTE,
  rulesRouteBody,
  COMMISSIONER_TEAMS_TITLE,
  COMMISSIONER_TIME_LABEL,
  COMMISSIONER_TITLE,
  VISIBILITY_WORDS,
  COMMISSIONER_LOAD_ERROR,
  COMMISSIONER_WEEK_LABEL,
  EXTEND_NOTE,
  commissionerNotAvailableLine,
  commissionerOutcome,
  commissionerPage,
  commissionerReasonMessage,
  commissionerRoute,
  commissionerRowLine,
  commissionerRows,
  extendBody,
  gameTimeBody,
  viewerTimeZone,
  gameTimeChoices,
  gameTimeLocalText,
  nextGameText,
  pauseExplain,
  resumeExplain,
  seatActions,
  seatBlockedText,
  seatConfirmLabel,
  seatConfirmText,
  seatLine,
  seatTagLabel,
  seatsSummary,
  weekLengthBody,
  type CommissionerAction,
  type CommissionerOutcome,
  type CommissionerSeat,
  type FriendCommissioner,
  type OutcomeContext,
  type SeatAction,
  type ToolKey,
} from "@/lib/simFriendCommissioner";
import { switchList } from "@/lib/simFriendRules";
import { SetupToggleGroup, SetupToggleRow } from "@/components/SimSetupParts";
import { LEAGUE_REFRESH_ERROR, leagueGoneTitle, leagueReasonMessage, leagueScreen, LEAGUES_NOT_OPEN } from "@/lib/simLeagues";

/**
 * The commissioner's page for a friend league: five compact rows (name, week length, game time, more time, pause) that each open a sheet
 * with their one control, and one row per team that opens the actions that fit its seat. Mobile twin:
 * mobile/src/components/SimCommissionerViews.tsx. Words, rows and rules: lib/simFriendCommissioner.ts.
 */
const muted = { color: "var(--color-text-secondary)" } as const;

/** Before the start the same page runs against the lobby (its code stands in for the league id). */
type LobbyTools = { code: string; onCode: (next: string) => void };

type Runner = {
  busy: boolean;
  run: (action: CommissionerAction, body: object | undefined, ctx?: OutcomeContext, teamId?: string) => Promise<CommissionerOutcome> | undefined;
};

/** One write at a time (a double tap sends once). Every answer but a lost connection reads the league again so the rows show what the server says. */
function useRunner(id: string, reload: () => void, lobby?: LobbyTools): Runner {
  const [flight] = useState(() => createSingleFlight());
  const [busy, setBusy] = useState(false);
  const run = useCallback<Runner["run"]>(
    (action, body, ctx = {}, teamId) =>
      flight.run(async () => {
        setBusy(true);
        let res = null;
        let failure: unknown = null;
        try {
          res = lobby ? await api.lobbyCommissionerAction(lobby.code, commissionerRoute(action, teamId), body) : await api.commissionerAction(id, commissionerRoute(action, teamId), body);
        } catch (e) {
          failure = e;
        }
        const out = commissionerOutcome(action, res, failure, Date.now(), ctx);
        setBusy(false);
        if (lobby && res?.ok && res.code) lobby.onCode(res.code); // a new code: the page moves to it before it reads the lobby again
        if (out.kind === "retry") return failure ? ({ kind: "retry", message: simErrorText(failure, out.message) } as CommissionerOutcome) : out;
        reload();
        return out;
      }),
    [flight, id, reload, lobby],
  );
  return { busy, run };
}

function Problem({ text }: { text: string }) {
  return text ? <p role="alert" className="text-sm" style={{ color: "var(--color-warning)" }}>{text}</p> : null;
}

function DoneNote({ lines, onDone }: { lines: string[]; onDone: () => void }) {
  return (
    <div className="flex flex-col gap-4" data-testid="commissioner-done">
      <div className="flex flex-col gap-1" role="status">
        {lines.map((l) => <p key={l} className="text-sm">{l}</p>)}
      </div>
      <Button fullWidth onClick={onDone}>{COMMISSIONER_DONE}</Button>
    </div>
  );
}

type FormProps = { c: FriendCommissioner; now: number; busy: boolean; submit: (action: CommissionerAction, body: object | undefined, ctx?: OutcomeContext) => void; error: string };

function RenameForm({ c, busy, submit, error }: FormProps) {
  const tool = c.tools!.rename;
  const [name, setName] = useState(tool.current);
  const same = name.trim() === tool.current;
  return (
    <div className="flex flex-col gap-4">
      <label className="flex flex-col gap-2 text-sm font-semibold">
        League name
        <Input value={name} maxLength={tool.max_length} autoComplete="off" onChange={(e) => setName(e.target.value)} />
      </label>
      <Problem text={error} />
      <Button fullWidth loading={busy} disabled={same || !name.trim()} disabledReason={same ? "Change the name to save." : "Type a name first."} onClick={() => submit("rename", { name: name.trim() })}>{COMMISSIONER_RENAME_LABEL}</Button>
    </div>
  );
}

function WeekForm({ c, busy, submit, error }: FormProps) {
  const tool = c.tools!.week_length;
  const [hours, setHours] = useState(tool.current);
  const same = hours === tool.current;
  return (
    <div className="flex flex-col gap-4">
      <PillRow ariaLabel="Week length" variant="fill" options={tool.choices.map((w) => ({ label: `${w.hours}h ${w.label}`, value: String(w.hours) }))} active={String(hours)} onSelect={(k) => setHours(Number(k))} />
      <p className="text-sm" style={muted}>It takes effect from the next game that is not about to run. A game never moves earlier without a day of notice.</p>
      <Problem text={error} />
      <Button fullWidth loading={busy} disabled={same} disabledReason="Pick a different week length to save." onClick={() => submit("week-length", weekLengthBody(hours))}>{COMMISSIONER_WEEK_LABEL}</Button>
    </div>
  );
}

function TimeForm({ c, now, busy, submit, error }: FormProps) {
  const tool = c.tools!.game_time;
  const [pick, setPick] = useState(tool.current);
  const same = pick === tool.current;
  const choices = gameTimeChoices(tool.choices, now);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm" style={muted}>{tool.current ? `Games run at ${gameTimeLocalText(tool.current, now)} now.` : "No game time is picked yet. The first game is a week length after you start."} Times here are in your time zone, and everyone sees their own.</p>
      <PillRow ariaLabel="Game time" variant="scroll" options={choices.map((o) => ({ label: o.label, value: o.key }))} active={pick} onSelect={setPick} />
      <Problem text={error} />
      <Button fullWidth loading={busy} disabled={same} disabledReason="Pick a different time to save." onClick={() => submit("game-time", gameTimeBody(pick, viewerTimeZone()))}>{COMMISSIONER_TIME_LABEL}</Button>
    </div>
  );
}

function MoreTimeForm({ c, busy, submit, error }: FormProps) {
  const tool = c.tools!.extend;
  const [hours, setHours] = useState(tool.choices[0] ?? 24);
  const due = c.clock.next_due_at;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm" style={muted}>{due ? `${nextGameText(due)}. ` : ""}{EXTEND_NOTE}</p>
      {tool.extended_hours > 0 ? <p className="text-sm" style={muted}>This game was already pushed back {tool.extended_hours} hours. 48 hours is the most.</p> : null}
      <PillRow ariaLabel="More time" variant="fill" options={tool.choices.map((h) => ({ label: `${h} hours`, value: String(h) }))} active={String(hours)} onSelect={(k) => setHours(Number(k))} />
      <Problem text={error} />
      <Button fullWidth loading={busy} disabled={!due} disabledReason="There is no game time to move." onClick={() => due && submit("extend", extendBody(hours, due), { hours })}>Give more time</Button>
    </div>
  );
}

function PauseForm({ c, now, busy, submit, error }: FormProps) {
  const paused = c.pause.paused;
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm" style={muted}>{paused ? resumeExplain(c, now) : pauseExplain(c)}</p>
      <Problem text={error} />
      <Button fullWidth loading={busy} onClick={() => submit(paused ? "resume" : "pause", undefined)}>{paused ? COMMISSIONER_RESUME_LABEL : COMMISSIONER_PAUSE_LABEL}</Button>
    </div>
  );
}

function RulesForm({ c, busy, submit, error }: FormProps) {
  const list = switchList(c.switches);
  const current = Object.fromEntries(list.map(({ key, sw }) => [key, sw.current]));
  const [picked, setPicked] = useState<Record<string, boolean>>(current);
  const body = rulesRouteBody(picked, current);
  const same = Object.keys(body).length === 0;
  return (
    <div className="flex flex-col gap-4">
      <SetupToggleGroup>
        {list.map(({ key, sw }, i) => (
          <SetupToggleRow key={key} first={i === 0} label={sw.label} note={sw.choices?.find((x) => x.id === picked[key])?.text ?? sw.text} checked={picked[key]} onChange={(v) => setPicked((cur) => ({ ...cur, [key]: v }))} />
        ))}
      </SetupToggleGroup>
      <p className="text-sm" style={muted}>{COMMISSIONER_RULES_NOTE}</p>
      <Problem text={error} />
      <Button fullWidth loading={busy} disabled={same} disabledReason="Change a switch to save." onClick={() => submit("rules", body)}>{COMMISSIONER_RULES_LABEL}</Button>
    </div>
  );
}

function VisibilityForm({ c, busy, submit, error }: FormProps) {
  const tool = c.tools!.visibility!;
  const [pick, setPick] = useState<"invite" | "public">(tool.current);
  const same = pick === tool.current;
  return (
    <div className="flex flex-col gap-4">
      <PillRow ariaLabel="Who can join" variant="fill" options={(["invite", "public"] as const).map((k) => ({ label: VISIBILITY_WORDS[k], value: k }))} active={pick} onSelect={(k) => setPick(k as "invite" | "public")} />
      <p className="text-sm" style={muted}>{pick === "public" ? "Anyone can find the league in the public list and join." : "Only people with the league code can join."}</p>
      <Problem text={error} />
      <Button fullWidth loading={busy} disabled={same} disabledReason="Pick a different choice to save." onClick={() => submit("visibility", { visibility: pick })}>Save</Button>
    </div>
  );
}

function NewCodeForm({ c, busy, submit, error }: FormProps) {
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm" style={muted}>The code is {c.tools!.new_code!.code} now. A new code makes the old code and old links stop working. People already in stay in.</p>
      <Problem text={error} />
      <Button fullWidth loading={busy} onClick={() => submit("new-code", undefined)}>Make a new code</Button>
    </div>
  );
}

const SHEET_TITLES: Record<ToolKey, string> = { rename: "League name", week_length: "Week length", game_time: "Game time", extend: "More time", pause: "Pause", rules: "League rules", visibility: "Who can join", new_code: "League code" };

function ToolSheet({ k, c, now, runner, onClose }: { k: ToolKey; c: FriendCommissioner; now: number; runner: Runner; onClose: () => void }) {
  const [lines, setLines] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const submit: FormProps["submit"] = async (action, body, ctx) => {
    setError("");
    const out = await runner.run(action, body, ctx);
    if (!out) return;
    if (out.kind === "done") setLines(out.lines);
    else setError(out.message);
  };
  const form: FormProps = { c, now, busy: runner.busy, submit, error };
  const title = k === "pause" && c.pause.paused ? "Paused" : SHEET_TITLES[k];
  return (
    <Sheet open onClose={onClose} title={title} size="sm" testId="commissioner-sheet">
      {lines ? (
        <DoneNote lines={lines} onDone={onClose} />
      ) : k === "rename" ? (
        <RenameForm {...form} />
      ) : k === "week_length" ? (
        <WeekForm {...form} />
      ) : k === "game_time" ? (
        <TimeForm {...form} />
      ) : k === "extend" ? (
        <MoreTimeForm {...form} />
      ) : k === "rules" ? (
        <RulesForm {...form} />
      ) : k === "visibility" ? (
        <VisibilityForm {...form} />
      ) : k === "new_code" ? (
        <NewCodeForm {...form} />
      ) : (
        <PauseForm {...form} />
      )}
    </Sheet>
  );
}

function TeamSheet({ seat, c, runner, onClose, lobby }: { seat: CommissionerSeat; c: FriendCommissioner; runner: Runner; onClose: () => void; lobby: boolean }) {
  const [confirm, setConfirm] = useState<SeatAction | null>(null);
  const [lines, setLines] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  const actions = seatActions(seat, c.tools, lobby);
  const go = async (a: SeatAction) => {
    setError("");
    const out = await runner.run(a.action, undefined, { teamName: seat.team_name }, seat.team_id);
    if (!out) return;
    if (out.kind === "done") setLines(out.lines);
    else {
      setError(out.message);
      setConfirm(null);
    }
  };
  return (
    <Sheet open onClose={onClose} title={seat.team_name} description={seatLine(seat)} size="sm" testId="commissioner-team-sheet">
      {lines ? (
        <DoneNote lines={lines} onDone={onClose} />
      ) : confirm ? (
        <div className="flex flex-col gap-4" data-testid="commissioner-confirm">
          <p className="text-sm" role="alert">{seatConfirmText(confirm.action, seat.team_name, lobby)}</p>
          <Problem text={error} />
          <Button fullWidth variant={confirm.danger ? "danger" : "primary"} loading={runner.busy} onClick={() => void go(confirm)}>{seatConfirmLabel(confirm.action)}</Button>
          <Button fullWidth variant="ghost" onClick={() => setConfirm(null)}>{COMMISSIONER_KEEP}</Button>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {actions.length === 0 ? <p className="text-sm" style={muted}>{seatBlockedText(seat, c.tools)}</p> : null}
          {actions.map((a) => (
            <div key={a.action} className="flex flex-col gap-2">
              <Button fullWidth variant={a.danger ? "danger" : "secondary"} loading={!a.confirm && runner.busy} onClick={() => (a.confirm ? setConfirm(a) : void go(a))}>{a.label}</Button>
              <p className="text-caption" style={muted}>{a.note}</p>
            </div>
          ))}
          <Problem text={error} />
        </div>
      )}
    </Sheet>
  );
}

function CommissionerContent({ id, name, c, reload, lobby }: { id: string; name: string; c: FriendCommissioner; reload: () => void; lobby?: LobbyTools }) {
  const now = useNow();
  const runner = useRunner(id, reload, lobby);
  const [sheet, setSheet] = useState<ToolKey | null>(null);
  const [team, setTeam] = useState<string | null>(null);
  const rows = commissionerRows(c, now);
  const seat = c.seats.find((s) => s.team_id === team) ?? null;
  const quiet = commissionerNotAvailableLine(c);
  return (
    <>
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-extrabold">{COMMISSIONER_TITLE}</h1>
        <p className="text-sm" style={muted}>{name}</p>
      </div>
      <Surface padding="none">
        <div data-testid="commissioner-rows">
          {rows.map((r) => (
            <ListRow
              key={r.key}
              title={r.title}
              subtitle={commissionerRowLine(r)}
              chevron={r.available}
              onPress={r.available ? () => setSheet(r.key) : undefined}
              ariaLabel={`${r.title}, ${commissionerRowLine(r)}`}
              testId={`commissioner-row-${r.key}`}
            />
          ))}
        </div>
      </Surface>
      <SectionHeading note={seatsSummary(c.seats)}>{COMMISSIONER_TEAMS_TITLE}</SectionHeading>
      <Surface padding="none">
        <div data-testid="commissioner-teams">
          {c.seats.map((s) => {
            const can = seatActions(s, c.tools, Boolean(lobby)).length > 0;
            const tag = seatTagLabel(s);
            return (
              <ListRow
                key={s.team_id}
                avatar={<SimTeamLogo name={s.team_name} seat={s.team_id} size="row" />}
                title={s.team_name}
                subtitle={seatLine(s)}
                trailing={tag ? <Tag label={tag} tone={s.state === "open" ? "caution" : s.state === "ai" ? "neutral" : "accent"} /> : undefined}
                chevron={can}
                onPress={can ? () => setTeam(s.team_id) : undefined}
                ariaLabel={`${s.team_name}, ${seatLine(s)}`}
                testId={`commissioner-team-${s.team_id}`}
              />
            );
          })}
        </div>
      </Surface>
      {quiet ? <p className="text-caption" style={muted} data-testid="commissioner-not-available">{quiet}</p> : null}
      {sheet ? <ToolSheet k={sheet} c={c} now={now} runner={runner} onClose={() => setSheet(null)} /> : null}
      {seat ? <TeamSheet seat={seat} c={c} runner={runner} onClose={() => setTeam(null)} lobby={Boolean(lobby)} /> : null}
    </>
  );
}

export function SimLeagueCommissioner({ id }: { id: string }) {
  const res = useLeagueLoad(
    useCallback(() => api.getLeagueHome(id), [id]),
    (d) => (d.league as { next_due_at?: string | null } | undefined)?.next_due_at ?? null,
    COMMISSIONER_LOAD_ERROR,
    id,
  );
  if (res.state === "off") return <main className="page-shell page-shell-desk"><EmptyState title={LEAGUES_NOT_OPEN.title} subtitle={LEAGUES_NOT_OPEN.subtitle} centered /></main>;
  if (res.state === "loading") return <main className="page-shell page-shell-desk flex flex-col gap-4"><DeskGrid className="gap-4"><SkeletonCard lines={5} /><SkeletonCard lines={4} /></DeskGrid></main>;
  if (res.state === "error" || !res.data) return <main className="page-shell page-shell-desk"><ErrorState compact message={res.error || COMMISSIONER_LOAD_ERROR} onRetry={res.reload} /></main>;
  if (leagueScreen(res.data) === "gone") {
    return <main className="page-shell page-shell-desk"><EmptyState title={leagueGoneTitle(res.data.reason)} subtitle={leagueReasonMessage(res.data.reason || "league_not_found")} centered /></main>;
  }
  const friend = res.data.friend ?? null;
  const page = commissionerPage(friend);
  const name = (res.data.league as { name?: string } | undefined)?.name ?? "";
  if (page === "off" || !friend?.commissioner) {
    return <main className="page-shell page-shell-desk"><EmptyState title={COMMISSIONER_NOT_AVAILABLE.title} subtitle={COMMISSIONER_NOT_AVAILABLE.subtitle} centered /></main>;
  }
  if (page === "not_you") {
    return <main className="page-shell page-shell-desk"><EmptyState title={COMMISSIONER_NOT_YOU.title} subtitle={COMMISSIONER_NOT_YOU.subtitle} centered /></main>;
  }
  return (
    <main className="page-shell page-shell-desk flex flex-col gap-4">
      {res.refreshFailed ? <RefreshFailedStrip text={LEAGUE_REFRESH_ERROR} onRetry={res.reload} /> : null}
      <CommissionerContent id={id} name={name} c={friend.commissioner} reload={res.reload} />
    </main>
  );
}

/** The same page before the start: the lobby's commissioner block (stage "lobby") drawn by the same rows, sheets and team actions. */
export function SimLobbyCommissioner({ code }: { code: string }) {
  const router = useRouter();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ phase: "loading" | "ready" | "error" | "gone"; c: FriendCommissioner | null; name: string; message: string }>({ phase: "loading", c: null, name: "", message: "" });
  useEffect(() => {
    let cancelled = false;
    api
      .getLobbyCommissioner(code)
      .then((res) => {
        if (cancelled) return;
        if (res.ok && res.commissioner) setState({ phase: "ready", c: res.commissioner, name: res.name ?? "", message: "" });
        else setState({ phase: "gone", c: null, name: "", message: commissionerReasonMessage(res.reason, res.message) });
      })
      .catch(() => !cancelled && setState((s) => (s.phase === "ready" ? s : { phase: "error", c: null, name: "", message: COMMISSIONER_LOAD_ERROR })));
    return () => {
      cancelled = true;
    };
  }, [code, attempt]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const lobby = useMemo(() => ({ code, onCode: (next: string) => router.replace(`/sim-lobby/${encodeURIComponent(next)}/commissioner`) }), [code, router]);
  if (state.phase === "loading") return <main className="page-shell page-shell-desk flex flex-col gap-4"><DeskGrid className="gap-4"><SkeletonCard lines={5} /><SkeletonCard lines={4} /></DeskGrid></main>;
  if (state.phase === "error") return <main className="page-shell page-shell-desk"><ErrorState compact message={state.message} onRetry={reload} /></main>;
  if (state.phase === "gone" || !state.c) return <main className="page-shell page-shell-desk"><EmptyState title={COMMISSIONER_NOT_AVAILABLE.title} subtitle={state.message} centered /></main>;
  if (!state.c.tools) return <main className="page-shell page-shell-desk"><EmptyState title={COMMISSIONER_NOT_YOU.title} subtitle={COMMISSIONER_NOT_YOU.subtitle} centered /></main>;
  return (
    <main className="page-shell page-shell-desk flex flex-col gap-4">
      <CommissionerContent id={code} name={state.name} c={state.c} reload={reload} lobby={lobby} />
    </main>
  );
}
