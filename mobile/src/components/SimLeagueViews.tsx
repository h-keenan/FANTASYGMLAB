import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import ConfirmInPlace from './ConfirmInPlace';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import Input from './Input';
import { LetterGrade } from './LetterGrade';
import ListRow from './ListRow';
import PlayerAvatar from './PlayerAvatar';
import RefreshFailedStrip from './RefreshFailedStrip';
import SectionHeading from './SectionHeading';
import { Sheet } from './Sheet';
import { SkeletonCard } from './Skeleton';
import { SimTeamIdentity, SimTeamLogo } from './SimTeamIdentity';
import Surface from './GlassCard';
import Tag from './Tag';
import { useNotice } from './NoticeToast';
import { CutLine, LeagueScroll, NotOpen, ReportReasonChips, ReportWhat, TwistLine, YouWash, useLeagueStyles } from './SimLeagueChrome';
import { SeasonResult, SimRankCard } from './SimLeagueRankViews';
import { SimLeagueScreens } from './SimLeagueGame';
import { SimChatEntry } from './SimChatViews';
import type { ChatAvailability } from '../lib/simChat';
import { FriendDrafting, FriendLeagueInfo, FriendLeaveControl, FriendPausedBanner, FriendTradesRow } from './SimFriendLeagueParts';
import { useLeagueCommand, useLeagueLoad, useNow } from './SimLeagueHooks';
import { ReactionRow, useReactions } from './SimReactions';
import { reactionDraws } from '../lib/simReactions';
import { useThemeMode } from '../context/ThemeModeContext';
import { GAUNTLET_TITLE, isGauntletPool, poolChipLines, poolTonightTitle } from '../lib/simGauntlet';
import { draftPlanLine, type DraftPlan } from '../lib/simLeagueDraft';
import { api } from '../lib/api';
import { simErrorText } from '../lib/simErrorText';
import {
  FRIEND_BACK_LABEL,
  FRIEND_DRAFT_POLL_MS,
  FRIEND_KIND_TAG,
  FRIEND_NOT_RANKED,
  friendChipLines,
  friendLastText,
  friendLineupStatus,
  friendListLine,
  friendListTag,
  friendThisWeekTitle,
  friendTonightText,
  isFriendLeague,
  type FriendLeagueExtras,
} from '../lib/simFriendLeague';
import {
  LEAGUES_TITLE,
  MY_LEAGUES_EMPTY,
  MY_LEAGUES_TITLE,
  awayTakenText,
  awayWarning,
  LEAGUE_FIND_PLAYERS,
  LEAGUE_JOIN_NOTE,
  LEAGUE_LOAD_ERROR,
  LEAGUE_LOBBY_NOTE,
  LEAGUE_NAME_HIDDEN_NOTE,
  LEAGUE_REFRESH_ERROR,
  LEAGUE_REVIEW_LINEUP,
  LEAGUE_SIGNUP_CLOSED_NOTE,
  LEAGUE_TAKE_BACK,
  LEAGUE_TEAM_NAME_HINT,
  LEAGUE_TEAM_NAME_MAX,
  REPORT_DONE,
  REPORT_OPEN,
  REPORT_PICK_TEAM,
  asDay,
  asLobby,
  canReportRow,
  chipLines,
  championLine,
  cleanTeamName,
  commandsClosed,
  countdownText,
  finishLine,
  gameTimeLabel,
  groupLeagues,
  joinBlock,
  lastNightText,
  leagueHeadshotId,
  leagueGoneTitle,
  leagueReasonMessage,
  leagueScreen,
  lineupStatusLine,
  mixLine,
  playerStatusText,
  poolAdvanceCount,
  recordText,
  seatsLine,
  signupClosed,
  standingsNote,
  summaryLine,
  tonightText,
  type LeagueDayResponse,
  type LeagueLobbyResponse,
  type LeaguePlayer,
  type LeagueStanding,
  type LeagueSummary,
} from '../lib/simLeagues';
import type { LeagueResult } from '../lib/simLeagueRanks';
import { tradesEntryShown, type TradeCounters } from '../lib/simFriendTrades';
import { radii, spacing, FS } from '../theme';
import { useRequireUsername } from '../context/UsernameGateContext';
import { USERNAME_COPY, subtitleWith } from '../lib/simUsername';
import { metaPartsFromLine } from '../lib/playerMetaFit';
import { AVATAR_BASE_SIZE, PLAYER_ROW_TIER } from '../lib/playerAnatomy';

export { LeagueScroll, NotOpen, ReportReasonChips, useLeagueStyles };

/**
 * Shared ("ranked") Fantasy Sim leagues, app side: the home, then one league as a lobby, a league day or a final page. Web twin:
 * web-next/src/components/SimLeaguesContent.tsx. Words, state mapping and command ids: lib/simLeagues.ts. Nothing about twists is drawn: the server has none yet. Ranks, the leaderboard and profiles: SimLeagueRankViews.tsx.
 */
/** A Sim league player's photo (initials when there is none). League pages use this so a player looks the same in every list. */
export function LeaguePlayerPhoto({ player }: { player: LeaguePlayer }) {
  return <PlayerAvatar playerId={leagueHeadshotId(player)} name={player.name} position={player.pos} team={player.team} size={AVATAR_BASE_SIZE[PLAYER_ROW_TIER]} />;
}

/** One player: photo, name, position, team, a status tag when out or on a bye, and the letter grade. Never a hidden value. */
export function LeaguePlayerRow({ player, action, subtitle, onPress, divider }: { player: LeaguePlayer; action?: React.ReactNode; subtitle?: string; onPress?: () => void; divider?: boolean }) {
  const status = playerStatusText(player);
  const sub = subtitle ?? player.team;
  return (
    <ListRow
      avatar={<LeaguePlayerPhoto player={player} />}
      title={player.name}
      metaParts={metaPartsFromLine(player.pos, sub)}
      trailing={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          {status ? <Tag label={status} tone={player.status === 'out' ? 'caution' : 'neutral'} /> : null}
          <LetterGrade grade={player} />
        </View>
      }
      action={action}
      chevron={false}
      onPress={onPress}
      divider={divider}
      accessibilityLabel={[player.name, player.pos, sub, status].filter(Boolean).join(', ')}
    />
  );
}

/**
 * The table: rank, team logo and name, record. One quiet button under it reports another person's team name (never an AI team or yours).
 * A Gauntlet pool passes `advanceAfter` (a dashed "Top 2 advance" line under that rank) and `highlightYou`.
 */
export function LeagueStandings({ rows, onReport, advanceAfter, advanceLabel, highlightYou = false }: { rows: LeagueStanding[]; onReport?: () => void; advanceAfter?: number; advanceLabel?: string; highlightYou?: boolean }) {
  return (
    <>
    <Surface padding="none">
      {rows.map((row) => (
        <React.Fragment key={row.team_id}>
          <YouWash on={highlightYou && row.is_you}>
            <ListRow
              avatar={<SimTeamLogo name={row.name} seat={row.team_id} size="row" />}
              title={`${row.rank}. ${row.name}`}
              subtitle={subtitleWith(row.username, row.is_you ? 'You' : undefined)}
              value={recordText(row)}
              chevron={false}
            />
          </YouWash>
          {advanceAfter && advanceLabel && row.rank === advanceAfter ? <CutLine label={advanceLabel} /> : null}
        </React.Fragment>
      ))}
    </Surface>
    {onReport && rows.some(canReportRow) ? <Button label={REPORT_OPEN} size="sm" variant="ghost" onPress={onReport} /> : null}
    </>
  );
}

/** Report another person's team name: pick the team, then a reason, send, and a clear confirmation. The reporter stops seeing the name at once. */
export function ReportNameSheet({ leagueId, rows, open, onClose, onSent }: { leagueId: string; rows: LeagueStanding[]; open: boolean; onClose: () => void; onSent: (teamId: string) => void }) {
  const styles = useLeagueStyles();
  const [row, setRow] = useState<LeagueStanding | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [what, setWhat] = useState<'team' | 'username'>('team');
  const close = () => {
    setRow(null);
    setWhat('team');
    setReason('');
    setError('');
    setDone(false);
    onClose();
  };
  const send = async () => {
    if (!row || !reason || busy) return;
    setBusy(true);
    setError('');
    try {
      const res = what === 'username' && row.username ? await api.reportUsername({ league_id: leagueId, team_id: row.team_id }, reason) : await api.reportLeagueName(leagueId, row.team_id, reason);
      if (res.ok) {
        setDone(true);
        onSent(row.team_id);
      } else setError(leagueReasonMessage(res.reason, res.message));
    } catch (e) {
      setError(simErrorText(e, 'Could not send the report. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet
      open={open}
      onClose={close}
      title={what === 'username' && row?.username ? USERNAME_COPY.reportAction : REPORT_OPEN}
      description={row ? `Why is "${row.name}" a problem?` : REPORT_PICK_TEAM}
      footer={done ? <Button label="Done" onPress={close} /> : !row ? undefined : <Button label="Send report" loading={busy} disabled={!reason} disabledReason="Pick a reason first." onPress={() => void send()} />}
    >
      {done ? (
        <AppText style={styles.body} accessibilityLiveRegion="polite">{REPORT_DONE}</AppText>
      ) : !row ? (
        <Surface padding="none">
          {rows.filter(canReportRow).map((r) => (
            <ListRow key={r.team_id} avatar={<SimTeamLogo name={r.name} seat={r.team_id} size="row" />} title={r.name} onPress={() => setRow(r)} />
          ))}
        </Surface>
      ) : (
        <View style={styles.stack}>
          {row.username && row.username !== 'Player' ? <ReportWhat what={what} onPick={setWhat} /> : null}
          <View style={styles.wrap}>
            <ReportReasonChips reason={reason} onPick={setReason} />
          </View>
          {error ? <AppText style={styles.body} accessibilityLiveRegion="polite">{error}</AppText> : null}
        </View>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------------------------------------------------- home

/** `gauntletSlot` is The Gauntlet's card (the screen passes it; it draws nothing when the feature is off). */
export function SimLeaguesHomeView({ onOpen, onLeaderboard, onFriends, gauntletSlot = null }: { onOpen: (id: string) => void; onLeaderboard: () => void; onFriends?: () => void; gauntletSlot?: React.ReactNode }) {
  const styles = useLeagueStyles();
  const requireUsername = useRequireUsername();
  const now = useNow();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [joinError, setJoinError] = useState('');
  const load = useCallback(async () => {
    const [mine, open] = await Promise.all([api.listMyLeagues(), api.listOpenLeagues()]);
    return { ok: mine.ok && open.ok, reason: mine.reason || open.reason, mine: mine.leagues ?? [], open: open.leagues ?? [], ranked: open.ranked_open !== false };
  }, []);
  const res = useLeagueLoad(load, () => null, LEAGUE_LOAD_ERROR, 'home');

  if (res.state === 'off') return <NotOpen />;
  if (res.state === 'loading') return <LeagueScroll><SkeletonCard /><SkeletonCard /></LeagueScroll>;
  if (res.state === 'error' || !res.data) return <LeagueScroll><ErrorState compact message={res.error || LEAGUE_LOAD_ERROR} onRetry={res.reload} /></LeagueScroll>;
  if (!res.data.ok) return <LeagueScroll><ErrorState compact message={leagueReasonMessage(res.data.reason)} onRetry={res.reload} /></LeagueScroll>;

  const groups = groupLeagues(res.data.mine, res.data.open);
  const week = groups.open.find((l) => l.status === 'open') ?? null;
  const block = week ? joinBlock(week, now) : null;

  const joinNow = async (league: LeagueSummary) => {
    if (busy) return;
    setBusy(true);
    setJoinError('');
    try {
      const out = await api.joinLeague(league.id, cleanTeamName(name));
      if (out.ok || out.reason === 'already_joined') onOpen(league.id);
      else {
        setJoinError(leagueReasonMessage(out.reason, out.message));
        res.reload();
      }
    } catch (e) {
      setJoinError(simErrorText(e, 'Could not join. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <LeagueScroll onRefresh={res.reload}>
      <AppText style={styles.pageTitle} accessibilityRole="header">{res.data.ranked ? LEAGUES_TITLE : MY_LEAGUES_TITLE}</AppText>
      {res.refreshFailed ? <RefreshFailedStrip text={LEAGUE_REFRESH_ERROR} onRetry={res.reload} /> : null}
      {res.data.ranked ? <SimRankCard onOpen={onLeaderboard} /> : null}
      {gauntletSlot}
      {week ? (
        <Surface primary>
          <View style={styles.stack} testID="open-league">
            <AppText style={styles.eyebrow}>This week</AppText>
            <AppText style={styles.cardTitle}>{week.name}</AppText>
            <View style={styles.between}>
              <View>
                <AppText style={styles.caption}>Starts in</AppText>
                <AppText style={styles.big}>{countdownText(week.starts_at, now) || 'Soon'}</AppText>
              </View>
              <AppText style={styles.body}>{seatsLine(week)}</AppText>
            </View>
            <TwistLine twist={week.twist} />
            <View style={styles.tight}>
              <AppText style={styles.label}>Your team name</AppText>
              <Input value={name} maxLength={LEAGUE_TEAM_NAME_MAX} placeholder={LEAGUE_TEAM_NAME_HINT} autoCorrect={false} accessibilityLabel="Your team name" onChangeText={setName} />
            </View>
            {joinError ? <AppText style={styles.body} accessibilityLiveRegion="polite">{joinError}</AppText> : null}
            <Button label="Join league" loading={busy} disabled={Boolean(block)} disabledReason={block ?? undefined} onPress={() => void requireUsername(() => joinNow(week), 'Save and join')} />
            <AppText style={[styles.body, styles.centerText]}>{LEAGUE_JOIN_NOTE}</AppText>
          </View>
        </Surface>
      ) : groups.current.length === 0 ? (
        res.data.ranked ? (
          <EmptyState title="No league open right now" subtitle="A new ranked league opens for sign-up every Monday." />
        ) : (
          <EmptyState title={MY_LEAGUES_EMPTY.title} subtitle={MY_LEAGUES_EMPTY.subtitle} actionLabel={onFriends ? MY_LEAGUES_EMPTY.action : undefined} onPressAction={onFriends} />
        )
      ) : null}
      {groups.current.length > 0 ? (
        <>
          {res.data.ranked ? <SectionHeading title="Your leagues" /> : null}
          <LeagueList leagues={groups.current} now={now} onOpen={onOpen} />
        </>
      ) : null}
      {groups.past.length > 0 ? (
        <>
          <SectionHeading title="Past leagues" />
          <LeagueList leagues={groups.past} now={now} onOpen={onOpen} />
        </>
      ) : null}
    </LeagueScroll>
  );
}

/** One line under a league in a list: a friend league plays by the week and never says "night" or "day". */
function lineOf(l: LeagueSummary, now: number): string {
  return isFriendLeague(l) ? `${FRIEND_KIND_TAG}, ${friendListLine(l)}` : summaryLine(l, now);
}

function LeagueList({ leagues, now, onOpen }: { leagues: LeagueSummary[]; now: number; onOpen: (id: string) => void }) {
  return (
    <Surface padding="none">
      {leagues.map((l) => (
        <ListRow
          key={l.id}
          avatar={<SimTeamLogo name={l.team_name ?? l.name} seat={l.team_id} size="row" />}
          title={l.name}
          subtitle={l.team_name ? `${l.team_name} · ${lineOf(l, now)}` : lineOf(l, now)}
          trailing={l.name_hidden ? <Tag label="Name hidden" tone="caution" /> : isFriendLeague(l) ? <Tag label={friendListTag(l)} tone={l.status === 'playing' ? 'accent' : 'neutral'} /> : <Tag label={l.status === 'playing' ? 'Playing' : l.status === 'open' ? 'Lobby' : l.status === 'complete' ? 'Final' : 'Cancelled'} tone={l.status === 'playing' ? 'accent' : 'neutral'} />}
          onPress={() => onOpen(l.id)}
          accessibilityLabel={`${l.name}, ${lineOf(l, now)}`}
        />
      ))}
    </Surface>
  );
}

// ------------------------------------------------------------------------------------------------- one league

export function SimLeagueDetailView({ id, onLeft, onLineup, onPlayers, onLeague, onOpenLeague, onCommissioner, onTrades, onOpenGauntlet, onChat, onOpenDraft, onSeason }: { onOpenDraft?: () => void; onSeason?: () => void; id: string; onLeft: () => void; onLineup: () => void; onPlayers: () => void; onLeague: () => void; onOpenLeague: (id: string) => void; onCommissioner: () => void; onTrades: () => void; onOpenGauntlet: () => void; onChat: () => void }) {
  const res = useLeagueLoad(
    useCallback(() => api.getLeagueHome(id), [id]),
    (d) => (d.league as { next_due_at?: string | null } | undefined)?.next_due_at ?? (d.league as { starts_at?: string | null } | undefined)?.starts_at ?? null,
    LEAGUE_LOAD_ERROR,
    id,
  );
  if (res.state === 'off') return <NotOpen />;
  if (res.state === 'loading') return <LeagueScroll><SkeletonCard /><SkeletonCard /></LeagueScroll>;
  if (res.state === 'error' || !res.data) return <LeagueScroll><ErrorState compact message={res.error || LEAGUE_LOAD_ERROR} onRetry={res.reload} /></LeagueScroll>;
  const screen = leagueScreen(res.data);
  if (screen === 'gone') {
    return (
      <LeagueScroll>
        <EmptyState title={leagueGoneTitle(res.data.reason)} subtitle={leagueReasonMessage(res.data.reason || 'league_not_found')} actionLabel={MY_LEAGUES_TITLE} onPressAction={onLeft} />
      </LeagueScroll>
    );
  }
  const strip = res.refreshFailed ? <RefreshFailedStrip text={LEAGUE_REFRESH_ERROR} onRetry={res.reload} /> : null;
  const lobby = asLobby(res.data);
  const friend = res.data.friend ?? null;
  if (lobby && friend) return <LeagueScroll onRefresh={res.reload}>{strip}<FriendDraftingView data={lobby} friend={friend} plan={res.data.draft ?? null} reload={res.reload} onCommissioner={onCommissioner} onOpenDraft={onOpenDraft} /></LeagueScroll>;
  if (lobby) return <LeagueScroll onRefresh={res.reload}>{strip}<LobbyView id={id} data={lobby} cancelled={screen === 'cancelled'} reload={res.reload} onLeft={onLeft} /></LeagueScroll>;
  const day = asDay(res.data);
  if (day) {
    return (
      <LeagueScroll onRefresh={res.reload}>
        {strip}
        {screen === 'final' ? <FinalView id={id} day={day} friend={friend} trades={res.data.trades ?? null} chat={res.data.chat} result={res.data.result} reload={res.reload} onChat={onChat} onLeft={onLeft} onOpenLeague={onOpenLeague} onCommissioner={onCommissioner} onTrades={onTrades} onOpenGauntlet={onOpenGauntlet} onSeason={onSeason} /> : <DayView id={id} day={day} friend={friend} trades={res.data.trades ?? null} chat={res.data.chat} reload={res.reload} onChat={onChat} onLineup={onLineup} onPlayers={onPlayers} onLeague={onLeague} onLeft={onLeft} onCommissioner={onCommissioner} onTrades={onTrades} onOpenGauntlet={onOpenGauntlet} />}
      </LeagueScroll>
    );
  }
  return <LeagueScroll><ErrorState compact message={LEAGUE_LOAD_ERROR} onRetry={res.reload} /></LeagueScroll>;
}

/** A friend league whose draft has not finished: the draft runs by itself, so this page only waits (and reads again on its own while it is in front). */
function FriendDraftingView({ data, friend, plan, reload, onCommissioner, onOpenDraft }: { data: LeagueLobbyResponse; friend: FriendLeagueExtras; plan: DraftPlan | null; reload: () => void; onCommissioner: () => void; onOpenDraft?: () => void }) {
  const styles = useLeagueStyles();
  const { league, lobby } = data;
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  useEffect(() => {
    const id = setInterval(() => reloadRef.current(), FRIEND_DRAFT_POLL_MS);
    return () => clearInterval(id);
  }, []);
  return (
    <>
      <AppText style={styles.pageTitle} accessibilityRole="header">{league.name}</AppText>
      <FriendDrafting detail={mixLine({ people: lobby.people, ai_seats: lobby.ai_seats })} room={plan && plan.type === 'live' && onOpenDraft ? { onOpen: onOpenDraft, when: draftPlanLine(plan) } : undefined} />
      <FriendLeagueInfo friend={friend} onCommissioner={onCommissioner} />
      <SectionHeading title="Who is in" caption={seatsLine({ people: lobby.people, teams: league.teams })} />
      <Surface padding="none">
        {lobby.seats.map((seat) =>
          seat.kind === 'person' ? (
            <ListRow key={seat.seat} avatar={<SimTeamLogo name={seat.name ?? `Team ${seat.seat}`} seat={seat.seat} size="row" />} title={seat.name ?? `Team ${seat.seat}`} subtitle={subtitleWith(seat.username, seat.is_you ? 'You' : undefined)} />
          ) : (
            <ListRow key={seat.seat} avatar={<AiSeatMark />} title="AI GM" subtitle="Holds an empty seat" />
          ),
        )}
      </Surface>
    </>
  );
}

function LobbyView({ id, data, cancelled, reload, onLeft }: { id: string; data: LeagueLobbyResponse; cancelled: boolean; reload: () => void; onLeft: () => void }) {
  const styles = useLeagueStyles();
  const requireUsername = useRequireUsername();
  const now = useNow();
  const notify = useNotice();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { league, lobby } = data;
  const closed = signupClosed(league, now);
  const block = joinBlock(league, now);
  const mine = lobby.seats.find((s) => s.is_you);

  const joinNow = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const out = await api.joinLeague(id, cleanTeamName(name));
      if (!out.ok && out.reason !== 'already_joined') setError(leagueReasonMessage(out.reason, out.message));
      reload();
    } catch (e) {
      setError(simErrorText(e, 'Could not join. Try again.'));
    } finally {
      setBusy(false);
    }
  };
  const leave = async () => {
    const out = await api.leaveLeague(id);
    if (!out.ok) {
      notify(leagueReasonMessage(out.reason, out.message), 'error');
      reload();
      return false;
    }
    onLeft();
    return true;
  };

  return (
    <>
      <AppText style={styles.pageTitle} accessibilityRole="header">{league.name}</AppText>
      {cancelled ? (
        <EmptyState title="This league was cancelled" subtitle="Not enough people signed up. The next one opens Monday." actionLabel={LEAGUES_TITLE} onPressAction={onLeft} />
      ) : (
        <>
          <Surface primary>
            <View style={styles.stack} testID="lobby-card">
              <AppText style={styles.eyebrow}>Lobby</AppText>
              <View style={styles.between}>
                <View>
                  <AppText style={styles.caption}>{closed ? 'Sign-up closed' : 'Starts in'}</AppText>
                  <AppText style={styles.big}>{closed ? 'Starting' : countdownText(league.starts_at, now)}</AppText>
                </View>
                <AppText style={styles.body}>{mixLine({ people: lobby.people, ai_seats: lobby.ai_seats })}</AppText>
              </View>
              <TwistLine twist={league.twist} />
              <AppText style={styles.body}>{LEAGUE_LOBBY_NOTE}</AppText>
              {mine?.name_hidden ? <AppText style={styles.warn} accessibilityLiveRegion="polite">{LEAGUE_NAME_HIDDEN_NOTE}</AppText> : null}
            </View>
          </Surface>
          {!league.is_member ? (
            <Surface>
              <View style={styles.stack}>
                <View style={styles.tight}>
                  <AppText style={styles.label}>Your team name</AppText>
                  <Input value={name} maxLength={LEAGUE_TEAM_NAME_MAX} placeholder={LEAGUE_TEAM_NAME_HINT} autoCorrect={false} accessibilityLabel="Your team name" onChangeText={setName} />
                </View>
                {error ? <AppText style={styles.body} accessibilityLiveRegion="polite">{error}</AppText> : null}
                <Button label="Join league" loading={busy} disabled={Boolean(block)} disabledReason={block ?? undefined} onPress={() => void requireUsername(() => joinNow(), 'Save and join')} />
              </View>
            </Surface>
          ) : closed ? (
            <AppText style={styles.body}>{LEAGUE_SIGNUP_CLOSED_NOTE}</AppText>
          ) : (
            <ConfirmInPlace label="Leave league" mode="sheet" prompt="Leave this league? Your seat opens up." confirmLabel="Leave" keepLabel="Stay" errorText="Could not leave. Try again." onConfirm={leave} />
          )}
          <SectionHeading title="Who is in" caption={seatsLine({ people: lobby.people, teams: league.teams })} />
          <Surface padding="none">
            {lobby.seats.map((seat) =>
              seat.kind === 'person' ? (
                <ListRow key={seat.seat} avatar={<SimTeamLogo name={seat.name ?? `Team ${seat.seat}`} seat={seat.seat} size="row" />} title={seat.name ?? `Team ${seat.seat}`} subtitle={subtitleWith(seat.username, seat.is_you ? 'You' : undefined)} trailing={seat.is_you && seat.name_hidden ? <Tag label="Name hidden" tone="caution" /> : undefined} />
              ) : (
                <ListRow key={seat.seat} avatar={<AiSeatMark />} title="Open seat" subtitle="An AI GM fills it at the start" trailing={<Tag label="AI GM" />} />
              ),
            )}
          </Surface>
        </>
      )}
    </>
  );
}

/** A seat an AI GM holds: a dashed circle in the crest's place (no team to draw). */
export function AiSeatMark() {
  const { colors } = useThemeMode();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: 28, height: 28, borderRadius: radii.pill, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.glassBorder, alignItems: 'center', justifyContent: 'center' }}>
      <AppText style={{ fontSize: FS.caption, fontWeight: '700', color: colors.textSecondary }}>AI</AppText>
    </View>
  );
}

function DayView({ id, day, friend, trades, chat, onChat, reload, onLineup, onPlayers, onLeague, onLeft, onCommissioner, onTrades, onOpenGauntlet }: { id: string; day: LeagueDayResponse; friend: FriendLeagueExtras | null; trades: TradeCounters | null; chat?: ChatAvailability; onChat: () => void; reload: () => void; onLineup: () => void; onPlayers: () => void; onLeague: () => void; onLeft: () => void; onCommissioner: () => void; onTrades: () => void; onOpenGauntlet: () => void }) {
  const styles = useLeagueStyles();
  const now = useNow();
  const notify = useNotice();
  const cmd = useLeagueCommand(id);
  const [reporting, setReporting] = useState(false);
  const closed = commandsClosed(day.league.commands_close_at, now);
  const mates = friend !== null || isFriendLeague(day.league);
  const pool = isGauntletPool(day.league);
  const tonight = mates ? friendTonightText(day.tonight) : tonightText(day.tonight);
  const last = mates ? friendLastText(day.last_result) : lastNightText(day.last_result);
  const opp = day.tonight?.opponent ?? null;
  const you = day.you;
  const ai = you.mode === 'autopilot';
  const warning = ai ? null : awayWarning(you.away);
  const rx = useReactions(id, day.reactions, reload);
  const lastWeek = day.last_result?.week ?? null;

  const takeBack = async () => {
    const out = await cmd.run({ kind: 'check_in' }, day.league.week);
    if (!out) return;
    if (out.kind === 'done') notify(ai ? 'You are back in control.' : 'Got it. You are here.', 'success');
    else notify(out.message, 'error');
    if (out.kind !== 'retry') reload();
  };

  const chatNode = <SimChatEntry leagueId={id} chat={chat} onOpen={onChat} />;
  const tradesShown = Boolean(friend && trades && tradesEntryShown(trades));
  // Today's home cards: drawn for a league the solo screens cannot show (real NFL players); everything else reads the solo Home.
  const legacyCards = (
    <>
      {chatNode}
      {friend ? <FriendTradesRow friend={friend} trades={trades} onTrades={onTrades} /> : null}
      <View style={styles.wrap} testID="day-chips">
        {(pool ? poolChipLines(day) : mates ? friendChipLines(day) : chipLines(day)).map((c, i) => <Tag key={c} label={c} tone={i === 0 ? 'accent' : 'neutral'} />)}
      </View>
      <Surface primary>
        <View style={styles.stack} testID="tonight-card">
          <View style={styles.between}>
            <AppText style={styles.eyebrow}>{pool ? poolTonightTitle(day) : mates ? friendThisWeekTitle(day.league) : `Tonight, day ${day.league.day}`}</AppText>
            {day.tonight?.kind === 'game' && day.league.next_due_at ? <Tag label={gameTimeLabel(day.league.next_due_at, now)} tone="accent" /> : null}
          </View>
          {day.tonight?.kind === 'game' && opp ? (
            <View style={styles.versus}>
              <SimTeamIdentity name={you.team_name ?? 'Your team'} seat={you.team_id} size="card" stacked />
              <AppText style={styles.caption}>vs</AppText>
              <SimTeamIdentity name={opp.name} seat={opp.team_id} size="card" stacked />
            </View>
          ) : (
            <View style={styles.tight}>
              <AppText style={styles.cardTitle}>{tonight.title}</AppText>
              {tonight.note ? <AppText style={styles.body}>{tonight.note}</AppText> : null}
            </View>
          )}
          {you.name_hidden ? <AppText style={styles.warn} accessibilityLiveRegion="polite">{LEAGUE_NAME_HIDDEN_NOTE}</AppText> : null}
          {ai ? (
            <View style={styles.stack} testID="ai-seat">
              <AppText style={styles.body} accessibilityLiveRegion="polite">{awayTakenText(you.away)}</AppText>
              <Button label={LEAGUE_TAKE_BACK} loading={cmd.busy} disabled={closed} disabledReason={closed ? 'Moves are closed until game time passes.' : undefined} onPress={() => void takeBack()} />
            </View>
          ) : (
            <>
              {warning ? (
                <View style={styles.stack} testID="away-warning">
                  <AppText style={styles.strong}>{warning.title}</AppText>
                  <AppText style={styles.body} accessibilityLiveRegion="polite">{warning.line}</AppText>
                  <Button label={warning.button} loading={cmd.busy} disabled={closed} disabledReason={closed ? 'Moves are closed until game time passes.' : undefined} onPress={() => void takeBack()} />
                </View>
              ) : null}
              <AppText style={styles.body}>{mates ? friendLineupStatus(false, closed) : lineupStatusLine(day, closed)}</AppText>
            </>
          )}
          <Button label={LEAGUE_REVIEW_LINEUP} variant={ai ? 'secondary' : 'primary'} onPress={onLineup} />
          {ai ? null : <Button label={LEAGUE_FIND_PLAYERS} variant="secondary" onPress={onPlayers} />}
          {day.tonight?.kind === 'game' && opp ? <ReactionRow rx={rx} week={day.league.week} when="before" opponent={opp.name} opponentIsPerson={opp.is_person} /> : null}
        </View>
      </Surface>
      {last ? (
        <Surface>
          <View style={styles.stack}>
            <View style={styles.row} testID="last-night">
              <SimTeamLogo name={you.team_name ?? 'Your team'} seat={you.team_id} size="card" />
              <View style={styles.flex}>
                <AppText style={styles.strong}>{last.title}</AppText>
                <AppText style={styles.body}>{last.note}</AppText>
              </View>
            </View>
            <ReactionRow rx={rx} week={lastWeek} when="after" opponent={day.last_result?.you?.opponent ?? 'your opponent'} opponentIsPerson />
          </View>
        </Surface>
      ) : null}
    </>
  );
  // What only a league has beside the solo Home: the name note, where the lineup stands, and a quick reaction before and after a game.
  const drawsBefore = Boolean(day.tonight?.kind === 'game' && opp) && reactionDraws(rx.block, day.league.week, 'before', Boolean(opp?.is_person));
  const drawsAfter = Boolean(last) && reactionDraws(rx.block, lastWeek, 'after', true);
  // On the league's Home this sits under the week; the lineup line moved onto the week card itself.
  const leagueExtras = (
    <>
      {chatNode}
      {you.name_hidden || drawsBefore || drawsAfter ? (
        <Surface>
          <View style={styles.stack} testID="league-extras">
            {you.name_hidden ? <AppText style={styles.warn} accessibilityLiveRegion="polite">{LEAGUE_NAME_HIDDEN_NOTE}</AppText> : null}
            {drawsBefore && opp ? <ReactionRow rx={rx} week={day.league.week} when="before" opponent={opp.name} opponentIsPerson={opp.is_person} /> : null}
            {drawsAfter ? <ReactionRow rx={rx} week={lastWeek} when="after" opponent={day.last_result?.you?.opponent ?? 'your opponent'} opponentIsPerson /> : null}
          </View>
        </Surface>
      ) : null}
    </>
  );

  return (
    <>
      {/* The header already names the league: the page keeps an accessible title and draws no second one (the Gauntlet pool keeps its own). */}
      <AppText style={pool ? styles.pageTitle : styles.srOnly} accessibilityRole="header">{day.league.name}</AppText>
      <TwistLine twist={day.league.twist} tagged />
      <FriendPausedBanner league={day.league} friend={friend} />
      {pool ? legacyCards : <SimLeagueScreens id={id} screen="home" onTab={(tab) => (tab === 'team' ? onLineup() : tab === 'players' ? onPlayers() : tab === 'trades' ? onTrades() : tab === 'league' ? onLeague() : undefined)} fallback={legacyCards} aside={leagueExtras} tradesCard={tradesShown && friend ? <FriendTradesRow friend={friend} trades={trades} onTrades={onTrades} small /> : null} />}
      {pool ? <Button label={GAUNTLET_TITLE} variant="secondary" onPress={onOpenGauntlet} /> : null}
      <SectionHeading title="Standings" caption={pool ? undefined : standingsNote(day)} />
      <LeagueStandings rows={day.standings} onReport={() => setReporting(true)} advanceAfter={pool ? poolAdvanceCount(day.standings) : undefined} advanceLabel={pool ? standingsNote(day) : undefined} highlightYou={pool} />
      {pool ? <AppText style={styles.body}>Leave from The Gauntlet page. An AI GM takes your seat.</AppText> : null}
      {friend ? <FriendLeagueInfo friend={friend} onCommissioner={onCommissioner} /> : null}
      {friend ? <FriendLeaveControl leagueId={id} onLeft={onLeft} /> : null}
      <ReportNameSheet leagueId={id} rows={day.standings} open={reporting} onClose={() => setReporting(false)} onSent={() => reload()} />
    </>
  );
}

function FinalView({ id, day, friend, trades, chat, onChat, result, reload, onLeft, onOpenLeague, onCommissioner, onTrades, onOpenGauntlet, onSeason }: { onSeason?: () => void; id: string; day: LeagueDayResponse; friend: FriendLeagueExtras | null; trades: TradeCounters | null; chat?: ChatAvailability; onChat: () => void; result: LeagueResult | null | undefined; reload: () => void; onLeft: () => void; onOpenLeague: (id: string) => void; onCommissioner: () => void; onTrades: () => void; onOpenGauntlet: () => void }) {
  const styles = useLeagueStyles();
  const pool = isGauntletPool(day.league);
  const mates = friend !== null || isFriendLeague(day.league) || pool;
  const [reporting, setReporting] = useState(false);
  const champ = day.standings.find((r) => r.team_id === day.league.champion_team_id) ?? null;
  return (
    <>
      <AppText style={styles.pageTitle} accessibilityRole="header">{day.league.name}</AppText>
      {mates ? null : <SeasonResult result={result} teamName={day.you.team_name ?? 'Your team'} onJoin={onOpenLeague} />}
      <Surface primary>
        <View style={[styles.stack, styles.centerItems]} testID="final-card">
          <AppText style={styles.eyebrow}>{pool ? 'Pool closed' : 'Season complete'}</AppText>
          {champ ? <SimTeamIdentity name={champ.name} seat={champ.team_id} size="hero" stacked isYou={champ.is_you} /> : null}
          {pool ? null : <AppText style={styles.cardTitle}>{championLine(day)}</AppText>}
          <AppText style={styles.strong} testID="your-finish">{finishLine(day)}</AppText>
          {day.you.name_hidden ? <AppText style={styles.warn} accessibilityLiveRegion="polite">{LEAGUE_NAME_HIDDEN_NOTE}</AppText> : null}
          {mates && !pool && !day.league.real ? <AppText style={styles.body}>{FRIEND_NOT_RANKED}</AppText> : null}
          {pool || !onSeason ? null : <Button label="Your season in review" onPress={onSeason} />}
          <Button label={pool ? GAUNTLET_TITLE : mates ? FRIEND_BACK_LABEL : LEAGUES_TITLE} variant="secondary" onPress={pool ? onOpenGauntlet : onLeft} />
        </View>
      </Surface>
      <SimChatEntry leagueId={id} chat={chat} onOpen={onChat} />
      {friend ? <FriendTradesRow friend={friend} trades={trades} onTrades={onTrades} complete /> : null}
      {friend ? <FriendLeagueInfo friend={friend} onCommissioner={onCommissioner} /> : null}
      <SectionHeading title="Final table" />
      <LeagueStandings rows={day.standings} onReport={() => setReporting(true)} />
      <ReportNameSheet leagueId={id} rows={day.standings} open={reporting} onClose={() => setReporting(false)} onSent={() => reload()} />
    </>
  );
}
