import { ListEmpty, ListToolbar } from './ListControls';
import { showMoreLabel } from '../lib/listControls';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import ConfirmInPlace from './ConfirmInPlace';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import { LetterGrade } from './LetterGrade';
import ListRow from './ListRow';
import PositionBadge from './PositionBadge';
import RefreshFailedStrip from './RefreshFailedStrip';
import SectionHeading from './SectionHeading';
import { Sheet } from './Sheet';
import { SimBidField } from './SimBidField';
import { SimLeagueWaiverLog } from './SimLeagueWaiverLog';
import { SkeletonCard } from './Skeleton';
import Surface from './GlassCard';
import Tag from './Tag';
import { useNotice } from './NoticeToast';
import { FriendPausedBanner } from './SimFriendLeagueParts';
import { LeaguePlayerPhoto, LeaguePlayerRow, LeagueScroll, useLeagueStyles } from './SimLeagueViews';
import { useLeagueCommand, useLeagueLoad, useNow } from './SimLeagueHooks';
import { SimLeagueScreens } from './SimLeagueGame';
import { SimLeagueReplaceWithStandings } from './SimLeagueReplace';
import type { SimTab } from '../lib/simGameFlow';
import type { TradeLink } from '../lib/simFriendTrades';
import type { SimTradeSeed } from '../lib/simGame';
import { SimLeagueTradesPeopleView } from './SimTradesViews';
import { api } from '../lib/api';
import { friendLineupTitle } from '../lib/simFriendLeague';
import { OVER_COMMITTED_NOTE, bidFrom, bidMax, claimSubtitle, claimsStanding, overCommitted, wireLine } from '../lib/simFriendWaivers';
import { simErrorText } from '../lib/simErrorText';
import { useLatestGate } from '../lib/useLatestGate';
import {
  CLAIMS_NOTE,
  FA_POSITIONS,
  LEAGUES_NOT_OPEN,
  awayTakenText,
  LEAGUE_FA_PAGE_SIZE,
  LEAGUE_FIND_PLAYERS,
  LEAGUE_LOAD_ERROR,
  LEAGUE_REFRESH_ERROR,
  LEAGUE_TAKE_BACK,
  assignSlot,
  claimedMessage,
  commandsClosed,
  isLeaguesOff,
  leagueGoneTitle,
  leagueReasonMessage,
  leaguesUnavailable,
  lineupDirty,
  lineupPayload,
  lineupWarnings,
  mergeFreeAgents,
  nextFreeAgentPage,
  rosterFullNote,
  slotCandidates,
  slotNames,
  type CommandOutcome,
  type LeagueDayResponse,
  type LeagueFreeAgent,
  type LeagueFreeAgentsResponse,
  type LeagueLineupResponse,
  type LineupEdit,
} from '../lib/simLeagues';
import { spacing } from '../theme';
import { metaPartsFromLine } from '../lib/playerMetaFit';

const CLOSED = 'Moves are closed until game time passes.';

function serverEdit(l: LeagueLineupResponse): LineupEdit {
  return { slots: l.slots.map((s) => ({ ...s })), bench: [...l.bench] };
}

function NotOpen() {
  return <LeagueScroll><EmptyState icon="trophy-outline" title={LEAGUES_NOT_OPEN.title} subtitle={LEAGUES_NOT_OPEN.subtitle} /></LeagueScroll>;
}

/** Set your lineup by hand, see your waiver claims and cancel one, and cut a player. Web twin: SimLeagueLineup.tsx. */
function SimLeagueLineupClassic({ id, onPlayers }: { id: string; onPlayers: () => void }) {
  const styles = useLeagueStyles();
  const now = useNow();
  const notify = useNotice();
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

  // The server's lineup becomes the draft unless a change is waiting to be saved.
  useEffect(() => {
    if (!server) return;
    const have = editRef.current;
    const same = baseWeek.current === server.week;
    const dirty = have !== null && same && lineupDirty(have.slots, serverEdit(server).slots);
    baseWeek.current = server.week;
    if (!dirty) setEdit(serverEdit(server));
  }, [server]);

  if (res.state === 'off') return <NotOpen />;
  if (res.state === 'loading') return <LeagueScroll><SkeletonCard /><SkeletonCard /></LeagueScroll>;
  if (res.state === 'error' || !res.data) return <LeagueScroll><ErrorState compact message={res.error || LEAGUE_LOAD_ERROR} onRetry={res.reload} /></LeagueScroll>;
  if (!res.data.ok && leagueGoneTitle(res.data.reason) !== 'League not found') return <LeagueScroll><EmptyState icon="trophy-outline" title={leagueGoneTitle(res.data.reason)} subtitle={leagueReasonMessage(res.data.reason)} /></LeagueScroll>;
  if (!res.data.ok || !server || !edit) return <LeagueScroll><ErrorState compact message={leagueReasonMessage(res.data.reason)} onRetry={res.reload} /></LeagueScroll>;

  const day = res.data.home.ok && !res.data.home.lobby ? (res.data.home as LeagueDayResponse) : null;
  const closed = commandsClosed(day?.league.commands_close_at, now);
  const ai = day?.you.mode === 'autopilot';
  const locked = closed || cmd.busy;
  const dirty = lineupDirty(edit.slots, serverEdit(server).slots);
  const names = slotNames(edit.slots);
  const warnings = lineupWarnings(edit.slots);

  const settle = (out: CommandOutcome | null, okText: string) => {
    if (!out) return;
    if (out.kind === 'done') notify(okText, 'success');
    else notify(out.message, 'error');
    if (out.kind === 'closed' || out.kind === 'week_moved') baseWeek.current = null;
    if (out.kind !== 'retry') res.reload();
  };

  return (
    <LeagueScroll onRefresh={res.reload}>
      <AppText style={styles.pageTitle} accessibilityRole="header">{day && day.league.kind === 'friends' ? friendLineupTitle(day) : `Lineup${day ? `, day ${day.league.day}` : ''}`}</AppText>
      {res.refreshFailed ? <RefreshFailedStrip text={LEAGUE_REFRESH_ERROR} onRetry={res.reload} /> : null}
      <FriendPausedBanner league={day?.league} friend={res.data.home.friend} />
      {ai ? (
        <Surface>
          <View style={styles.stack} testID="ai-seat">
            <AppText style={styles.body} accessibilityLiveRegion="polite">{awayTakenText(day?.you.away)}</AppText>
            <Button label={LEAGUE_TAKE_BACK} loading={cmd.busy} disabled={closed} disabledReason={closed ? CLOSED : undefined} onPress={() => void cmd.run({ kind: 'check_in' }, server.week).then((o) => settle(o, 'You are back in control.'))} />
          </View>
        </Surface>
      ) : null}
      {closed ? <AppText style={styles.body} accessibilityLiveRegion="polite">{CLOSED}</AppText> : null}
      <SectionHeading title="Starters" caption={server.set_by_hand ? 'Set by you this week' : 'Sets itself if you do nothing'} />
      <Surface padding="none">
        {edit.slots.map((s, i) => (
          <ListRow
            key={`${s.slot}-${i}`}
            avatar={s.player ? <LeaguePlayerPhoto player={s.player} /> : <PositionBadge position={s.slot} label={names[i]} />}
            title={s.player?.name ?? 'Empty'}
            subtitle={s.player ? undefined : 'Tap to fill this slot'}
                  metaParts={s.player ? metaPartsFromLine(s.player.pos, s.player.team, names[i]) : undefined}
            trailing={
              s.player ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  {s.player.status !== 'healthy' ? <Tag label={s.player.status === 'out' ? 'Out' : 'Bye'} tone={s.player.status === 'out' ? 'caution' : 'neutral'} /> : null}
                  <LetterGrade grade={s.player} />
                </View>
              ) : undefined
            }
            onPress={locked ? undefined : () => setPick(i)}
            accessibilityLabel={`${names[i]}: ${s.player?.name ?? 'empty'}. Change`}
          />
        ))}
      </Surface>
      {warnings.length > 0 ? (
        <View testID="lineup-warnings">
          {warnings.map((w) => <AppText key={w} style={styles.warn}>{w}</AppText>)}
        </View>
      ) : null}
      <Button label="Save lineup" loading={cmd.busy} disabled={!dirty || closed} disabledReason={closed ? CLOSED : !dirty ? 'Change a slot first.' : undefined} onPress={() => void cmd.run({ kind: 'lineup', slots: lineupPayload(edit.slots) }, server.week).then((o) => settle(o, 'Lineup saved.'))} />
      {dirty ? <Button label="Undo changes" variant="ghost" onPress={() => setEdit(serverEdit(server))} /> : null}
      <SectionHeading title="Bench" caption={`${edit.bench.length} on the bench`} />
      {edit.bench.length === 0 ? (
        <AppText style={styles.body}>Nobody on the bench.</AppText>
      ) : (
        <Surface padding="none">
          {edit.bench.map((p) => (
            <LeaguePlayerRow
              key={p.id}
              player={p}
              action={
                <ConfirmInPlace
                  label="Cut"
                  ariaLabel={`Cut ${p.name}`}
                  mode="ask"
                  prompt={`Cut ${p.name}? He goes back to free agents.`}
                  confirmLabel="Cut"
                  keepLabel="Keep"
                  size="sm"
                  disabled={locked}
                  errorText="Could not cut. Try again."
                  onConfirm={async () => {
                    const out = await cmd.run({ kind: 'cut', player: p.id }, server.week);
                    if (!out) return false;
                    settle(out, `${p.name} was cut.`);
                    return out.kind === 'done';
                  }}
                />
              }
            />
          ))}
        </Surface>
      )}
      <SectionHeading title="Waiver claims" caption={CLAIMS_NOTE} />
      {claimsStanding(server.wire) ? <AppText style={styles.strong} testID="league-wire">{claimsStanding(server.wire)}</AppText> : null}
      {server.claims.length === 0 ? (
        <AppText style={styles.body}>No claims this week.</AppText>
      ) : (
        <Surface padding="none">
          {server.claims.map((c, i) => (
            <LeaguePlayerRow
              key={c.id}
              player={c.add}
              subtitle={claimSubtitle(c, i, server.claims.length, server.wire)}
              action={
                <ConfirmInPlace
                  label="Cancel claim"
                  ariaLabel={`Cancel the claim for ${c.add.name}`}
                  mode="ask"
                  prompt="Cancel this claim?"
                  confirmLabel="Cancel claim"
                  keepLabel="Keep"
                  size="sm"
                  disabled={locked}
                  errorText="Could not cancel. Try again."
                  onConfirm={async () => {
                    const out = await cmd.run({ kind: 'cancel_claim', id: c.id }, server.week);
                    if (!out) return false;
                    settle(out, 'Claim cancelled.');
                    return out.kind === 'done';
                  }}
                />
              }
            />
          ))}
        </Surface>
      )}
      {overCommitted(server.claims, server.wire) ? <AppText style={styles.body} accessibilityLiveRegion="polite">{OVER_COMMITTED_NOTE}</AppText> : null}
      <Button label={LEAGUE_FIND_PLAYERS} variant="secondary" onPress={onPlayers} />
      <Sheet open={pick !== null} onClose={() => setPick(null)} title={pick !== null ? `Pick for ${names[pick]}` : 'Pick a player'}>
        {pick !== null ? (
          <Surface padding="none">
            {slotCandidates(edit, pick).map(({ player, from }) => (
              <LeaguePlayerRow
                key={player.id}
                player={player}
                subtitle={from === 'slot' ? 'Swap with a starter' : 'From the bench'}
                onPress={() => {
                  setEdit(assignSlot(edit, pick, player));
                  setPick(null);
                }}
              />
            ))}
            {edit.slots[pick]?.player ? <ListRow title="Leave empty" chevron={false} onPress={() => { setEdit(assignSlot(edit, pick, null)); setPick(null); }} /> : null}
            {slotCandidates(edit, pick).length === 0 ? <AppText style={[styles.body, { padding: spacing.md }]}>Nobody else can play here.</AppText> : null}
          </Surface>
        ) : null}
      </Sheet>
    </LeagueScroll>
  );
}

/** Find free agents (search, position, more below) and claim one with an optional drop. Web twin: SimLeaguePlayers.tsx. */
function SimLeaguePlayersClassic({ id, onLineup }: { id: string; onLineup: () => void }) {
  const styles = useLeagueStyles();
  const now = useNow();
  const notify = useNotice();
  const cmd = useLeagueCommand(id);
  const home = useLeagueLoad(useCallback(() => api.getLeagueHome(id), [id]), (d) => (d.league as { next_due_at?: string | null } | undefined)?.next_due_at ?? null, LEAGUE_LOAD_ERROR, id);
  const gate = useLatestGate();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [pos, setPos] = useState('');
  const [items, setItems] = useState<LeagueFreeAgent[]>([]);
  const [meta, setMeta] = useState<LeagueFreeAgentsResponse | null>(null);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error' | 'off'>('loading');
  const [error, setError] = useState('');
  const [moreFailed, setMoreFailed] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [target, setTarget] = useState<LeagueFreeAgent | null>(null);
  const [drop, setDrop] = useState<string | null>(null);
  const [bidText, setBidText] = useState('0');
  const [logVersion, setLogVersion] = useState(0);
  const week = home.data?.ok ? ((home.data.league as { week?: number } | undefined)?.week ?? null) : null;

  useEffect(() => {
    const t = setTimeout(() => setQuery(text.trim()), 300);
    return () => clearTimeout(t);
  }, [text]);

  const fetchPage = useCallback(
    async (page: number, reset: boolean) => {
      const current = gate.begin();
      try {
        const res = await api.getLeagueFreeAgents(id, { q: query, pos, page, pageSize: LEAGUE_FA_PAGE_SIZE });
        if (!current()) return;
        if (leaguesUnavailable(res)) return setPhase('off');
        if (!res.ok) {
          setError(leagueReasonMessage(res.reason, res.message));
          return reset ? setPhase('error') : setMoreFailed(true);
        }
        setItems((have) => (reset ? res.items : mergeFreeAgents(have, res.items)));
        setMeta(res);
        setMoreFailed(false);
        setPhase('ready');
      } catch (e) {
        if (!current()) return;
        if (isLeaguesOff(e)) return setPhase('off');
        setError(simErrorText(e, 'Could not load players. Try again.'));
        if (reset) setPhase('error');
        else setMoreFailed(true);
      } finally {
        if (current()) setLoadingMore(false);
      }
    },
    [id, query, pos, gate],
  );

  // A new search or position starts over from page one (an older reply that lands late is ignored by the gate).
  useEffect(() => {
    setPhase('loading');
    void fetchPage(1, true);
  }, [fetchPage]);

  // The week moved on while the list was open: read the first page again, keeping what is on screen until it lands.
  const listWeek = meta?.week ?? null;
  useEffect(() => {
    if (week !== null && listWeek !== null && week !== listWeek) void fetchPage(1, true);
  }, [week, listWeek, fetchPage]);

  const nextPage = meta ? nextFreeAgentPage(items.length, meta.total, meta.page_size) : null;
  const closed = commandsClosed(home.data?.ok ? (home.data.league as { commands_close_at?: string | null }).commands_close_at : null, now);
  const full = meta ? rosterFullNote(meta.roster) : null;
  const claimWeek = meta?.week ?? week ?? 1;
  const wire = meta?.wire ?? null;
  const standing = wireLine(wire);
  const max = bidMax(wire);
  const bid = max === null ? null : bidFrom(bidText, max).value;
  const needBid = max !== null && bid === null;

  const claim = async () => {
    if (!target || needBid) return;
    const out = await cmd.run({ kind: 'claim', add: target.id, drop, ...(bid === null ? {} : { bid }) }, claimWeek);
    if (!out) return;
    if (out.kind === 'done') {
      notify(claimedMessage(target.name, drop ? (meta?.roster.drop_candidates.find((p) => p.id === drop)?.name ?? null) : null), 'success');
      setTarget(null);
      setDrop(null);
      setLogVersion((n) => n + 1);
      void fetchPage(1, true);
    } else {
      notify(out.message, 'error');
      if (out.kind === 'week_moved' || out.kind === 'closed') {
        setTarget(null);
        home.reload();
      }
    }
  };

  if (phase === 'off' || home.state === 'off') return <NotOpen />;
  const ai = home.data?.ok && !home.data.lobby ? (home.data as LeagueDayResponse).you.mode === 'autopilot' : false;

  return (
    <LeagueScroll onRefresh={() => void fetchPage(1, true)}>
      <AppText style={styles.pageTitle} accessibilityRole="header">Players</AppText>
      {home.data?.ok ? <FriendPausedBanner league={home.data.league as { paused?: boolean }} friend={home.data.friend} /> : null}
      <ListToolbar search={{ value: text, onChange: setText, label: 'Search players or NFL teams' }} position={{ options: FA_POSITIONS.map((p) => ({ value: p.key, label: p.label })), active: pos, onChange: setPos }} testID="league-fa-toolbar" />
      {standing ? <AppText style={styles.strong} testID="league-wire">{standing}</AppText> : null}
      {closed ? <AppText style={styles.body} accessibilityLiveRegion="polite">{CLOSED}</AppText> : null}
      {ai ? <AppText style={styles.body}>An AI GM is running your team. A claim puts you back in control.</AppText> : null}
      {phase === 'loading' ? (
        <SkeletonCard />
      ) : phase === 'error' ? (
        <ErrorState compact message={error || 'Could not load players. Try again.'} onRetry={() => { setPhase('loading'); void fetchPage(1, true); }} />
      ) : items.length === 0 ? (
        text.trim() || pos ? (
          <ListEmpty query={text} position={pos} filtersOn={pos ? 1 : 0} onClearSearch={() => setText('')} onClearFilters={() => setPos('')} />
        ) : (
          <EmptyState icon="search-outline" title="No free agents right now" subtitle="Check back after the next game." />
        )
      ) : (
        <>
          <SectionHeading title="Free agents" caption={`${meta?.total ?? items.length} free agents, best grade first`} />
          <Surface padding="none">
            {items.map((p) => (
              <LeaguePlayerRow
                key={p.id}
                player={p}
                action={p.claim_queued ? <Tag label="Claim in" tone="accent" /> : <Button label="Claim" size="sm" variant="secondary" accessibilityLabel={`Claim ${p.name}`} disabled={closed || cmd.busy} onPress={() => { setTarget(p); setDrop(null); setBidText('0'); }} />}
              />
            ))}
          </Surface>
          {nextPage === null ? null : moreFailed && !loadingMore ? (
            <ErrorState compact message={error || 'Could not load more.'} onRetry={() => { setLoadingMore(true); void fetchPage(nextPage, false); }} />
          ) : (
            <Button label={showMoreLabel(LEAGUE_FA_PAGE_SIZE, (meta?.total ?? items.length) - items.length) ?? 'Show more'} variant="secondary" loading={loadingMore} onPress={() => { setLoadingMore(true); void fetchPage(nextPage, false); }} />
          )}
        </>
      )}
      {wire ? <SimLeagueWaiverLog id={id} version={logVersion} /> : null}
      <Button label="Back to lineup" variant="secondary" onPress={onLineup} />
      <Sheet
        open={target !== null}
        onClose={() => setTarget(null)}
        title={target ? `Claim ${target.name}` : 'Claim'}
        description="Claims settle at game time. You can drop a player with the claim."
        footer={<Button label={drop ? 'Claim and drop' : 'Claim'} loading={cmd.busy} disabled={closed || needBid} disabledReason={closed ? CLOSED : needBid ? 'Put in a bid first.' : undefined} onPress={() => void claim()} />}
      >
        <View style={styles.stack}>
          {target ? <LeaguePlayerRow player={target} divider={false} /> : null}
          {full ? <AppText style={styles.warn} accessibilityLiveRegion="polite">{full}</AppText> : null}
          {max !== null ? <SimBidField value={bidText} max={max} onChange={setBidText} /> : standing ? <AppText style={styles.body}>{standing}</AppText> : null}
          <SectionHeading title="Drop a player" caption="Optional" />
          <Surface padding="none">
            <ListRow title={drop === null ? 'Keep everyone (selected)' : 'Keep everyone'} chevron={false} onPress={() => setDrop(null)} />
            {(meta?.roster.drop_candidates ?? []).filter((p) => !p.being_dropped).map((p) => (
              <LeaguePlayerRow key={p.id} player={p} subtitle={p.starting ? `${p.team} · Starting` : p.team} action={drop === p.id ? <Tag label="Drop" tone="accent" /> : undefined} onPress={() => setDrop(p.id)} />
            ))}
          </Surface>
        </View>
      </Sheet>
    </LeagueScroll>
  );
}

/** The tabs of a league's solo screens: where each one goes (Home for any a league does not have). */
export interface LeagueTabGo {
  onHome: () => void;
  onTeam: () => void;
  onPlayers: () => void;
  onTrades: (link?: TradeLink) => void;
  onLeague: () => void;
}

export function leagueTabHandler(go: LeagueTabGo): (tab: SimTab, link?: TradeLink) => void {
  return (tab, link) => (tab === 'team' ? go.onTeam() : tab === 'players' ? go.onPlayers() : tab === 'trades' ? go.onTrades(link) : tab === 'league' ? go.onLeague() : go.onHome());
}

/** The solo game's Team screen for a shared league; today's page stays for a league the solo screens cannot show (real NFL players, not started). */
export function SimLeagueLineupView({ id, go }: { id: string; go: LeagueTabGo }) {
  return <SimLeagueScreens id={id} screen="team" onTab={leagueTabHandler(go)} page fallback={<SimLeagueLineupClassic id={id} onPlayers={go.onPlayers} />} />;
}

/** The solo game's Players screen for a shared league; today's page stays where the solo screens cannot show the league. */
export function SimLeaguePlayersView({ id, go }: { id: string; go: LeagueTabGo }) {
  return <SimLeagueScreens id={id} screen="players" onTab={leagueTabHandler(go)} page fallback={<SimLeaguePlayersClassic id={id} onLineup={go.onTeam} />} />;
}

/** The league page of a shared league (standings, scores, feed, teams, players): the solo league tab on the league's own reads. */
export function SimLeagueFeedView({ id, go }: { id: string; go: LeagueTabGo }) {
  return <SimLeagueScreens id={id} screen="league" onTab={leagueTabHandler(go)} page fallback={<EmptyState title="No league page here" subtitle="This league keeps its standings on the league home." actionLabel="Back to the league" onPressAction={go.onHome} />} />;
}

/** Your season in review for a finished league: the solo final page (grade, decisions that mattered, review, Wrapped) for this seat. The league's own results page keeps the final table and trophy. */
export function SimLeagueSeasonView({ id, onResults, onStandings }: { id: string; onResults: () => void; onStandings: () => void }) {
  // Before the season is over there is nothing here (and no entry): the page opens the league's standings, replacing itself so Back is not trapped.
  return <SimLeagueScreens id={id} screen="season" onTab={() => onResults()} page fallback={<SimLeagueReplaceWithStandings onGo={onStandings} />} />;
}

/**
 * The trades page of a shared league: the solo trades screen (the builder with the AI's verdict preview, the inbox, the trade block, the market)
 * on the league's own routes, for AI teams and for people alike. A link may preselect a partner and players. A league the solo screens cannot
 * show keeps the people-only page. Web twin: SimLeagueTradesPage in SimLeagueGame.tsx.
 */
export function SimLeagueTradesView({ id, go, link }: { id: string; go: LeagueTabGo; link?: TradeLink | null }) {
  const key = link ? JSON.stringify(link) : '';
  const [used, setUsed] = useState<string | null>(null);
  const seed = useMemo<SimTradeSeed | null>(() => (link && used !== key ? { partner: link.partner ?? '', get: link.get, give: link.give } : null), [link, key, used]);
  return <SimLeagueScreens id={id} screen="trades" onTab={leagueTabHandler(go)} page fallback={<SimLeagueTradesPeopleView id={id} />} seed={seed} onSeedUsed={() => setUsed(key)} />;
}
