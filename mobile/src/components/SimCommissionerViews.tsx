import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import Input from './Input';
import ListRow from './ListRow';
import RefreshFailedStrip from './RefreshFailedStrip';
import SectionHeading from './SectionHeading';
import SegmentedTabBar from './SegmentedTabBar';
import { Sheet } from './Sheet';
import { LeagueScroll, NotOpen, useLeagueStyles } from './SimLeagueChrome';
import { useLeagueLoad, useNow } from './SimLeagueHooks';
import { SimTeamLogo } from './SimTeamIdentity';
import { SkeletonCard } from './Skeleton';
import Surface from './GlassCard';
import Tag from './Tag';
import { SetupToggleGroup, SetupToggleRow } from './SimSetupParts';
import { switchList } from '../lib/simFriendRules';
import { api } from '../lib/api';
import { createSingleFlight } from '../lib/latestRequest';
import { simErrorText } from '../lib/simErrorText';
import {
  COMMISSIONER_DONE,
  COMMISSIONER_KEEP,
  COMMISSIONER_LOAD_ERROR,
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
} from '../lib/simFriendCommissioner';
import { LEAGUE_REFRESH_ERROR, leagueGoneTitle, leagueReasonMessage, leagueScreen } from '../lib/simLeagues';
import { listRowDivider } from '../lib/uiPrimitives';
import { spacing } from '../theme';

/**
 * The commissioner's page for a friend league, app side: five compact rows (name, week length, game time, more time, pause) that each open
 * a sheet with their one control, and one row per team that opens the actions that fit its seat. Web twin:
 * web-next/src/components/SimCommissioner.tsx. Words, rows and rules: lib/simFriendCommissioner.ts.
 */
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
  const run = useCallback<Runner['run']>(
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
        if (out.kind === 'retry') return failure ? ({ kind: 'retry', message: simErrorText(failure, out.message) } as CommissionerOutcome) : out;
        reload();
        return out;
      }),
    [flight, id, reload, lobby],
  );
  return { busy, run };
}

function Problem({ text }: { text: string }) {
  const styles = useLeagueStyles();
  return text ? <AppText style={styles.warn} accessibilityRole="alert" accessibilityLiveRegion="polite">{text}</AppText> : null;
}

function DoneNote({ lines, onDone }: { lines: string[]; onDone: () => void }) {
  const styles = useLeagueStyles();
  return (
    <View style={styles.stack} testID="commissioner-done">
      <View style={styles.tight} accessibilityLiveRegion="polite">
        {lines.map((l) => <AppText key={l} style={styles.body}>{l}</AppText>)}
      </View>
      <Button label={COMMISSIONER_DONE} onPress={onDone} />
    </View>
  );
}

type FormProps = { c: FriendCommissioner; now: number; busy: boolean; submit: (action: CommissionerAction, body: object | undefined, ctx?: OutcomeContext) => void; error: string };

function RenameForm({ c, busy, submit, error }: FormProps) {
  const styles = useLeagueStyles();
  const tool = c.tools!.rename;
  const [name, setName] = useState(tool.current);
  const same = name.trim() === tool.current;
  return (
    <View style={styles.stack}>
      <AppText style={styles.label}>League name</AppText>
      <Input value={name} maxLength={tool.max_length} autoComplete="off" accessibilityLabel="League name" onChangeText={setName} />
      <Problem text={error} />
      <Button label={COMMISSIONER_RENAME_LABEL} loading={busy} disabled={same || !name.trim()} disabledReason={same ? 'Change the name to save.' : 'Type a name first.'} onPress={() => submit('rename', { name: name.trim() })} />
    </View>
  );
}

function WeekForm({ c, busy, submit, error }: FormProps) {
  const styles = useLeagueStyles();
  const tool = c.tools!.week_length;
  const [hours, setHours] = useState(tool.current);
  const same = hours === tool.current;
  return (
    <View style={styles.stack}>
      <SegmentedTabBar<string> options={tool.choices.map((w) => ({ key: String(w.hours), label: `${w.hours}h ${w.label}` }))} active={String(hours)} onChange={(k) => setHours(Number(k))} />
      <AppText style={styles.body}>It takes effect from the next game that is not about to run. A game never moves earlier without a day of notice.</AppText>
      <Problem text={error} />
      <Button label={COMMISSIONER_WEEK_LABEL} loading={busy} disabled={same} disabledReason="Pick a different week length to save." onPress={() => submit('week-length', weekLengthBody(hours))} />
    </View>
  );
}

function TimeForm({ c, now, busy, submit, error }: FormProps) {
  const styles = useLeagueStyles();
  const tool = c.tools!.game_time;
  const [pick, setPick] = useState(tool.current);
  const same = pick === tool.current;
  const choices = gameTimeChoices(tool.choices, now);
  return (
    <View style={styles.stack}>
      <AppText style={styles.body}>{tool.current ? `Games run at ${gameTimeLocalText(tool.current, now)} now.` : 'No game time is picked yet. The first game is a week length after you start.'} Times here are in your time zone, and everyone sees their own.</AppText>
      <SegmentedTabBar<string> scrollable options={choices.map((o) => ({ key: o.key, label: o.label }))} active={pick} onChange={setPick} />
      <Problem text={error} />
      <Button label={COMMISSIONER_TIME_LABEL} loading={busy} disabled={same} disabledReason="Pick a different time to save." onPress={() => submit('game-time', gameTimeBody(pick, viewerTimeZone()))} />
    </View>
  );
}

function MoreTimeForm({ c, busy, submit, error }: FormProps) {
  const styles = useLeagueStyles();
  const tool = c.tools!.extend;
  const [hours, setHours] = useState(tool.choices[0] ?? 24);
  const due = c.clock.next_due_at;
  return (
    <View style={styles.stack}>
      <AppText style={styles.body}>{due ? `${nextGameText(due)}. ` : ''}{EXTEND_NOTE}</AppText>
      {tool.extended_hours > 0 ? <AppText style={styles.body}>This game was already pushed back {tool.extended_hours} hours. 48 hours is the most.</AppText> : null}
      <SegmentedTabBar<string> options={tool.choices.map((h) => ({ key: String(h), label: `${h} hours` }))} active={String(hours)} onChange={(k) => setHours(Number(k))} />
      <Problem text={error} />
      <Button label="Give more time" loading={busy} disabled={!due} disabledReason="There is no game time to move." onPress={() => due && submit('extend', extendBody(hours, due), { hours })} />
    </View>
  );
}

function PauseForm({ c, now, busy, submit, error }: FormProps) {
  const styles = useLeagueStyles();
  const paused = c.pause.paused;
  return (
    <View style={styles.stack}>
      <AppText style={styles.body}>{paused ? resumeExplain(c, now) : pauseExplain(c)}</AppText>
      <Problem text={error} />
      <Button label={paused ? COMMISSIONER_RESUME_LABEL : COMMISSIONER_PAUSE_LABEL} loading={busy} onPress={() => submit(paused ? 'resume' : 'pause', undefined)} />
    </View>
  );
}

function RulesForm({ c, busy, submit, error }: FormProps) {
  const styles = useLeagueStyles();
  const list = switchList(c.switches);
  const current = Object.fromEntries(list.map(({ key, sw }) => [key, sw.current]));
  const [picked, setPicked] = useState<Record<string, boolean>>(current);
  const body = rulesRouteBody(picked, current);
  const same = Object.keys(body).length === 0;
  return (
    <View style={styles.stack}>
      <SetupToggleGroup>
        {list.map(({ key, sw }, i) => (
          <SetupToggleRow key={key} first={i === 0} label={sw.label} note={sw.choices?.find((x) => x.id === picked[key])?.text ?? sw.text} value={picked[key]} onChange={(v) => setPicked((cur) => ({ ...cur, [key]: v }))} />
        ))}
      </SetupToggleGroup>
      <AppText style={styles.body}>{COMMISSIONER_RULES_NOTE}</AppText>
      <Problem text={error} />
      <Button label={COMMISSIONER_RULES_LABEL} loading={busy} disabled={same} disabledReason="Change a switch to save." onPress={() => submit('rules', body)} />
    </View>
  );
}

function VisibilityForm({ c, busy, submit, error }: FormProps) {
  const styles = useLeagueStyles();
  const tool = c.tools!.visibility!;
  const [pick, setPick] = useState<'invite' | 'public'>(tool.current);
  return (
    <View style={styles.stack}>
      <SegmentedTabBar<string> options={(['invite', 'public'] as const).map((k) => ({ key: k, label: VISIBILITY_WORDS[k] }))} active={pick} onChange={(k) => setPick(k as 'invite' | 'public')} />
      <AppText style={styles.body}>{pick === 'public' ? 'Anyone can find the league in the public list and join.' : 'Only people with the league code can join.'}</AppText>
      <Problem text={error} />
      <Button label="Save" loading={busy} disabled={pick === tool.current} disabledReason="Pick a different choice to save." onPress={() => submit('visibility', { visibility: pick })} />
    </View>
  );
}

function NewCodeForm({ c, busy, submit, error }: FormProps) {
  const styles = useLeagueStyles();
  return (
    <View style={styles.stack}>
      <AppText style={styles.body}>{`The code is ${c.tools!.new_code!.code} now. A new code makes the old code and old links stop working. People already in stay in.`}</AppText>
      <Problem text={error} />
      <Button label="Make a new code" loading={busy} onPress={() => submit('new-code', undefined)} />
    </View>
  );
}

const SHEET_TITLES: Record<ToolKey, string> = { rename: 'League name', week_length: 'Week length', game_time: 'Game time', extend: 'More time', pause: 'Pause', rules: 'League rules', visibility: 'Who can join', new_code: 'League code' };

function ToolSheet({ k, c, now, runner, onClose }: { k: ToolKey; c: FriendCommissioner; now: number; runner: Runner; onClose: () => void }) {
  const [lines, setLines] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const submit: FormProps['submit'] = async (action, body, ctx) => {
    setError('');
    const out = await runner.run(action, body, ctx);
    if (!out) return;
    if (out.kind === 'done') setLines(out.lines);
    else setError(out.message);
  };
  const form: FormProps = { c, now, busy: runner.busy, submit, error };
  const title = k === 'pause' && c.pause.paused ? 'Paused' : SHEET_TITLES[k];
  return (
    <Sheet open onClose={onClose} title={title} size="sm" testID="commissioner-sheet">
      {lines ? <DoneNote lines={lines} onDone={onClose} /> : k === 'rename' ? <RenameForm {...form} /> : k === 'week_length' ? <WeekForm {...form} /> : k === 'game_time' ? <TimeForm {...form} /> : k === 'extend' ? <MoreTimeForm {...form} /> : k === 'rules' ? <RulesForm {...form} /> : k === 'visibility' ? <VisibilityForm {...form} /> : k === 'new_code' ? <NewCodeForm {...form} /> : <PauseForm {...form} />}
    </Sheet>
  );
}

function TeamSheet({ seat, c, runner, onClose, lobby }: { seat: CommissionerSeat; c: FriendCommissioner; runner: Runner; onClose: () => void; lobby: boolean }) {
  const styles = useLeagueStyles();
  const [confirm, setConfirm] = useState<SeatAction | null>(null);
  const [lines, setLines] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const actions = seatActions(seat, c.tools, lobby);
  const go = async (a: SeatAction) => {
    setError('');
    const out = await runner.run(a.action, undefined, { teamName: seat.team_name }, seat.team_id);
    if (!out) return;
    if (out.kind === 'done') setLines(out.lines);
    else {
      setError(out.message);
      setConfirm(null);
    }
  };
  return (
    <Sheet open onClose={onClose} title={seat.team_name} description={seatLine(seat)} size="sm" testID="commissioner-team-sheet">
      {lines ? (
        <DoneNote lines={lines} onDone={onClose} />
      ) : confirm ? (
        <View style={styles.stack} testID="commissioner-confirm">
          <AppText style={styles.body} accessibilityRole="alert">{seatConfirmText(confirm.action, seat.team_name, lobby)}</AppText>
          <Problem text={error} />
          <Button label={seatConfirmLabel(confirm.action)} variant={confirm.danger ? 'danger' : 'primary'} loading={runner.busy} onPress={() => void go(confirm)} />
          <Button label={COMMISSIONER_KEEP} variant="ghost" onPress={() => setConfirm(null)} />
        </View>
      ) : (
        <View style={{ gap: spacing.xl }}>
          {actions.length === 0 ? <AppText style={styles.body}>{seatBlockedText(seat, c.tools)}</AppText> : null}
          {actions.map((a) => (
            <View key={a.action} style={styles.tight}>
              <Button label={a.label} variant={a.danger ? 'danger' : 'secondary'} loading={!a.confirm && runner.busy} onPress={() => (a.confirm ? setConfirm(a) : void go(a))} />
              <AppText style={styles.caption}>{a.note}</AppText>
            </View>
          ))}
          <Problem text={error} />
        </View>
      )}
    </Sheet>
  );
}

function CommissionerContent({ id, name, c, reload, lobby }: { id: string; name: string; c: FriendCommissioner; reload: () => void; lobby?: LobbyTools }) {
  const styles = useLeagueStyles();
  const now = useNow();
  const runner = useRunner(id, reload, lobby);
  const [sheet, setSheet] = useState<ToolKey | null>(null);
  const [team, setTeam] = useState<string | null>(null);
  const rows = commissionerRows(c, now);
  const seat = c.seats.find((s) => s.team_id === team) ?? null;
  const quiet = commissionerNotAvailableLine(c);
  return (
    <>
      <View style={styles.tight}>
        <AppText style={styles.pageTitle} accessibilityRole="header">{COMMISSIONER_TITLE}</AppText>
        <AppText style={styles.body}>{name}</AppText>
      </View>
      <Surface padding="none">
        <View testID="commissioner-rows">
          {rows.map((r, i) => (
            <ListRow
              key={r.key}
              title={r.title}
              subtitle={commissionerRowLine(r)}
              chevron={r.available}
              onPress={r.available ? () => setSheet(r.key) : undefined}
              accessibilityLabel={`${r.title}, ${commissionerRowLine(r)}`}
              divider={listRowDivider(i, rows.length)}
              testID={`commissioner-row-${r.key}`}
            />
          ))}
        </View>
      </Surface>
      <SectionHeading title={COMMISSIONER_TEAMS_TITLE} caption={seatsSummary(c.seats)} />
      <Surface padding="none">
        <View testID="commissioner-teams">
          {c.seats.map((s, i) => {
            const can = seatActions(s, c.tools, Boolean(lobby)).length > 0;
            const tag = seatTagLabel(s);
            return (
              <ListRow
                key={s.team_id}
                avatar={<SimTeamLogo name={s.team_name} size="row" />}
                title={s.team_name}
                subtitle={seatLine(s)}
                trailing={tag ? <Tag label={tag} tone={s.state === 'open' ? 'caution' : s.state === 'ai' ? 'neutral' : 'accent'} /> : undefined}
                chevron={can}
                onPress={can ? () => setTeam(s.team_id) : undefined}
                accessibilityLabel={`${s.team_name}, ${seatLine(s)}`}
                divider={listRowDivider(i, c.seats.length)}
                testID={`commissioner-team-${s.team_id}`}
              />
            );
          })}
        </View>
      </Surface>
      {quiet ? <AppText style={styles.caption} testID="commissioner-not-available">{quiet}</AppText> : null}
      {sheet ? <ToolSheet k={sheet} c={c} now={now} runner={runner} onClose={() => setSheet(null)} /> : null}
      {seat ? <TeamSheet seat={seat} c={c} runner={runner} onClose={() => setTeam(null)} lobby={Boolean(lobby)} /> : null}
    </>
  );
}

export function SimLeagueCommissionerView({ id }: { id: string }) {
  const res = useLeagueLoad(
    useCallback(() => api.getLeagueHome(id), [id]),
    (d) => (d.league as { next_due_at?: string | null } | undefined)?.next_due_at ?? null,
    COMMISSIONER_LOAD_ERROR,
    id,
  );
  if (res.state === 'off') return <NotOpen />;
  if (res.state === 'loading') return <LeagueScroll><SkeletonCard /><SkeletonCard /></LeagueScroll>;
  if (res.state === 'error' || !res.data) return <LeagueScroll><ErrorState compact message={res.error || COMMISSIONER_LOAD_ERROR} onRetry={res.reload} /></LeagueScroll>;
  if (leagueScreen(res.data) === 'gone') {
    return <LeagueScroll><EmptyState icon="trophy-outline" title={leagueGoneTitle(res.data.reason)} subtitle={leagueReasonMessage(res.data.reason || 'league_not_found')} /></LeagueScroll>;
  }
  const friend = res.data.friend ?? null;
  const page = commissionerPage(friend);
  const name = (res.data.league as { name?: string } | undefined)?.name ?? '';
  if (page === 'off' || !friend?.commissioner) {
    return <LeagueScroll><EmptyState icon="trophy-outline" title={COMMISSIONER_NOT_AVAILABLE.title} subtitle={COMMISSIONER_NOT_AVAILABLE.subtitle} /></LeagueScroll>;
  }
  if (page === 'not_you') {
    return <LeagueScroll><EmptyState icon="trophy-outline" title={COMMISSIONER_NOT_YOU.title} subtitle={COMMISSIONER_NOT_YOU.subtitle} /></LeagueScroll>;
  }
  return (
    <LeagueScroll onRefresh={res.reload}>
      {res.refreshFailed ? <RefreshFailedStrip text={LEAGUE_REFRESH_ERROR} onRetry={res.reload} /> : null}
      <CommissionerContent id={id} name={name} c={friend.commissioner} reload={res.reload} />
    </LeagueScroll>
  );
}

/** The same page before the start: the lobby's commissioner block (stage "lobby") drawn by the same rows, sheets and team actions. */
export function SimLobbyCommissionerView({ code, onCode }: { code: string; onCode: (next: string) => void }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<{ phase: 'loading' | 'ready' | 'error' | 'gone'; c: FriendCommissioner | null; name: string; message: string }>({ phase: 'loading', c: null, name: '', message: '' });
  useEffect(() => {
    let cancelled = false;
    api
      .getLobbyCommissioner(code)
      .then((res) => {
        if (cancelled) return;
        if (res.ok && res.commissioner) setState({ phase: 'ready', c: res.commissioner, name: res.name ?? '', message: '' });
        else setState({ phase: 'gone', c: null, name: '', message: commissionerReasonMessage(res.reason, res.message) });
      })
      .catch(() => !cancelled && setState((s) => (s.phase === 'ready' ? s : { phase: 'error', c: null, name: '', message: COMMISSIONER_LOAD_ERROR })));
    return () => {
      cancelled = true;
    };
  }, [code, attempt]);
  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const lobby = useMemo(() => ({ code, onCode }), [code, onCode]);
  if (state.phase === 'loading') return <LeagueScroll><SkeletonCard /><SkeletonCard /></LeagueScroll>;
  if (state.phase === 'error') return <LeagueScroll><ErrorState compact message={state.message} onRetry={reload} /></LeagueScroll>;
  if (state.phase === 'gone' || !state.c) return <LeagueScroll><EmptyState icon="trophy-outline" title={COMMISSIONER_NOT_AVAILABLE.title} subtitle={state.message} /></LeagueScroll>;
  if (!state.c.tools) return <LeagueScroll><EmptyState icon="trophy-outline" title={COMMISSIONER_NOT_YOU.title} subtitle={COMMISSIONER_NOT_YOU.subtitle} /></LeagueScroll>;
  return (
    <LeagueScroll onRefresh={reload}>
      <CommissionerContent id={code} name={state.name} c={state.c} reload={reload} lobby={lobby} />
    </LeagueScroll>
  );
}
