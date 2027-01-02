"use client";

import { draftPlanLine, draftRoomPath, type DraftPlan } from "@/lib/simLeagueDraft";
import { useCallback, useEffect, useState } from "react";

import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { Input } from "@/components/Input";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SectionHeading } from "@/components/SectionHeading";
import { SkeletonCard } from "@/components/Skeleton";
import { AiSeatMark, LeagueStandings, ReportNameSheet, TwistLine, muted } from "@/components/SimLeagueParts";
import { useLeagueCommand, useLeagueLoad, useLeagueToast, useNow } from "@/components/SimLeagueHooks";
import { SimGauntletCard } from "@/components/SimGauntlet";
import { SimRankCard, SeasonResult } from "@/components/SimLeagueRanks";
import { FriendDrafting, FriendLeagueInfo, FriendLeaveControl, FriendPausedBanner, FriendTradesRow } from "@/components/SimFriendLeagueParts";
import { ReactionRow, useReactions } from "@/components/SimReactions";
import { reactionDraws } from "@/lib/simReactions";
import { SimTeamIdentity, SimTeamLogo } from "@/components/SimTeamIdentity";
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import { DeskColumns } from "@/components/ui/DeskColumns";
import { ListRow } from "@/components/ui/ListRow";
import { Surface } from "@/components/ui/Surface";
import { Tag } from "@/components/ui/Tag";
import { useRequireUsername } from "@/context/UsernameGateContext";
import { api } from "@/lib/api";
import { simErrorText } from "@/lib/simErrorText";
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
} from "@/lib/simFriendLeague";
import {
  LEAGUES_NOT_OPEN,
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
  asDay,
  asLobby,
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
  leagueGoneTitle,
  leagueReasonMessage,
  leagueScreen,
  lineupStatusLine,
  mixLine,
  poolAdvanceCount,
  seatsLine,
  signupClosed,
  standingsNote,
  summaryLine,
  tonightText,
  type LeagueDayResponse,
  type LeagueLobbyResponse,
  type LeagueSummary,
} from "@/lib/simLeagues";
import { GAUNTLET_PATH, GAUNTLET_TITLE, isGauntletPool, poolChipLines, poolTonightTitle } from "@/lib/simGauntlet";
import type { LeagueResult } from "@/lib/simLeagueRanks";
import { tradesEntryShown, type TradeCounters } from "@/lib/simFriendTrades";
import type { ChatAvailability } from "@/lib/simChat";
import { SimChatEntry } from "@/components/SimChat";
import { SimLeagueScreens } from "@/components/SimLeagueGame";
import { subtitleWith } from "@/lib/simUsername";
import { useRouter } from "@/lib/useAppRouter";
import { LargeTitle } from "@/components/ui/TitleKit";

/**
 * Shared ("ranked") Fantasy Sim leagues: the home, then one league as a lobby, a league day or a final page. Mobile twin:
 * mobile/src/components/SimLeagueViews.tsx. Words, state mapping and command ids: lib/simLeagues.ts. Nothing about twists is drawn: the
 * server has none yet. Ranks, the leaderboard and profiles: SimLeagueRanks.tsx.
 */
function Shell({ children }: { children: React.ReactNode }) {
  return <main className="page-shell page-shell-desk flex flex-col gap-4">{children}</main>;
}

function NotOpen() {
  return (
    <Shell>
      <EmptyState title={LEAGUES_NOT_OPEN.title} subtitle={LEAGUES_NOT_OPEN.subtitle} centered />
    </Shell>
  );
}

// ---------------------------------------------------------------------------------------------------------- home

export function SimLeaguesHome() {
  const router = useRouter();
  const requireUsername = useRequireUsername();
  const now = useNow();
  const toast = useLeagueToast();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [joinError, setJoinError] = useState("");
  const load = useCallback(async () => {
    const [mine, open] = await Promise.all([api.listMyLeagues(), api.listOpenLeagues()]);
    return { ok: mine.ok && open.ok, reason: mine.reason || open.reason, mine: mine.leagues ?? [], open: open.leagues ?? [], ranked: open.ranked_open !== false };
  }, []);
  const res = useLeagueLoad(load, () => null, LEAGUE_LOAD_ERROR, "home");

  if (res.state === "off") return <NotOpen />;
  if (res.state === "loading") return <Shell><SkeletonCard lines={5} /><SkeletonCard lines={3} /></Shell>;
  if (res.state === "error" || !res.data) return <Shell><ErrorState compact message={res.error || LEAGUE_LOAD_ERROR} onRetry={res.reload} /></Shell>;
  if (!res.data.ok) return <Shell><ErrorState compact message={leagueReasonMessage(res.data.reason)} onRetry={res.reload} /></Shell>;

  const groups = groupLeagues(res.data.mine, res.data.open);
  const week = groups.open.find((l) => l.status === "open") ?? null;
  const block = week ? joinBlock(week, now) : null;

  const joinNow = async (league: LeagueSummary) => {
    if (busy) return;
    setBusy(true);
    setJoinError("");
    try {
      const out = await api.joinLeague(league.id, cleanTeamName(name));
      if (out.ok || out.reason === "already_joined") router.push(`/sim-leagues/${league.id}`);
      else {
        setJoinError(leagueReasonMessage(out.reason, out.message));
        res.reload();
      }
    } catch (e) {
      setJoinError(simErrorText(e, "Could not join. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const join = (league: LeagueSummary) => requireUsername(() => joinNow(league), "Save and join"); // asks for a username first, only when one is needed

  return (
    <Shell>
      <LargeTitle>{res.data.ranked ? LEAGUES_TITLE : MY_LEAGUES_TITLE}</LargeTitle>
      {res.refreshFailed ? <RefreshFailedStrip text={LEAGUE_REFRESH_ERROR} onRetry={res.reload} /> : null}
      <DeskColumns
        main={
          <>
            {res.data.ranked ? <SimRankCard /> : null}
            <SimGauntletCard />
            {week ? (
              <Surface variant="primary">
                <div className="flex flex-col gap-3" data-testid="open-league">
                  <span className="text-label font-semibold" style={muted}>This week</span>
                  <h2 className="text-lg font-bold">{week.name}</h2>
                  <div className="flex items-end justify-between gap-3">
                    <div className="flex flex-col">
                      <span className="text-caption" style={muted}>Starts in</span>
                      <span className="text-headline font-extrabold tabular-nums" aria-live="off">{countdownText(week.starts_at, now) || "Soon"}</span>
                    </div>
                    <span className="text-sm text-right" style={muted}>{seatsLine(week)}</span>
                  </div>
                  <TwistLine twist={week.twist} />
                  <label className="flex flex-col gap-2 text-sm font-semibold">
                    Your team name
                    <Input value={name} maxLength={LEAGUE_TEAM_NAME_MAX} placeholder={LEAGUE_TEAM_NAME_HINT} autoComplete="off" onChange={(e) => setName(e.target.value)} />
                  </label>
                  {joinError ? <p role="alert" className="text-sm" style={muted}>{joinError}</p> : null}
                  <Button fullWidth loading={busy} disabled={Boolean(block)} disabledReason={block ?? undefined} onClick={() => join(week)}>Join league</Button>
                  <p className="text-center text-sm" style={muted}>{LEAGUE_JOIN_NOTE}</p>
                </div>
              </Surface>
            ) : groups.current.length === 0 ? (
              res.data.ranked ? (
                <EmptyState title="No league open right now" subtitle="A new ranked league opens for sign-up every Monday." centered />
              ) : (
                <EmptyState title={MY_LEAGUES_EMPTY.title} subtitle={MY_LEAGUES_EMPTY.subtitle} centered>
                  <ButtonLink href="/sim-lobby">{MY_LEAGUES_EMPTY.action}</ButtonLink>
                </EmptyState>
              )
            ) : null}
            {groups.current.length > 0 ? (
              <>
                {res.data.ranked ? <SectionHeading>Your leagues</SectionHeading> : null}
                <LeagueList leagues={groups.current} now={now} />
              </>
            ) : null}
          </>
        }
        side={
          groups.past.length > 0 ? (
            <>
              <SectionHeading>Past leagues</SectionHeading>
              <LeagueList leagues={groups.past} now={now} />
            </>
          ) : null
        }
      />
      {toast.node}
    </Shell>
  );
}

/** One line under a league in a list: a friend league plays by the week and never says "night" or "day". */
function lineOf(l: LeagueSummary, now: number): string {
  return isFriendLeague(l) ? `${FRIEND_KIND_TAG}, ${friendListLine(l)}` : summaryLine(l, now);
}

function LeagueList({ leagues, now }: { leagues: LeagueSummary[]; now: number }) {
  const router = useRouter();
  return (
    <Surface padding="none">
      {leagues.map((l) => (
        <ListRow
          key={l.id}
          avatar={<SimTeamLogo name={l.team_name ?? l.name} seat={l.team_id} size="row" />}
          title={l.name}
          subtitle={l.team_name ? `${l.team_name} · ${lineOf(l, now)}` : lineOf(l, now)}
          trailing={l.name_hidden ? <Tag label="Name hidden" tone="caution" /> : isFriendLeague(l) ? <Tag label={friendListTag(l)} tone={l.status === "playing" ? "accent" : "neutral"} /> : <Tag label={l.status === "playing" ? "Playing" : l.status === "open" ? "Lobby" : l.status === "complete" ? "Final" : "Cancelled"} tone={l.status === "playing" ? "accent" : "neutral"} />}
          onPress={() => router.push(`/sim-leagues/${l.id}`)}
          ariaLabel={`${l.name}, ${lineOf(l, now)}`}
        />
      ))}
    </Surface>
  );
}

// ------------------------------------------------------------------------------------------------- one league

export function SimLeagueDetail({ id }: { id: string }) {
  const res = useLeagueLoad(
    useCallback(() => api.getLeagueHome(id), [id]),
    (d) => (d.league as { next_due_at?: string | null } | undefined)?.next_due_at ?? (d.league as { starts_at?: string | null } | undefined)?.starts_at ?? null,
    LEAGUE_LOAD_ERROR,
    id,
  );
  if (res.state === "off") return <NotOpen />;
  if (res.state === "loading") return <Shell><SkeletonCard lines={5} /><SkeletonCard lines={6} /></Shell>;
  if (res.state === "error" || !res.data) return <Shell><ErrorState compact message={res.error || LEAGUE_LOAD_ERROR} onRetry={res.reload} /></Shell>;
  const screen = leagueScreen(res.data);
  if (screen === "gone") {
    return (
      <Shell>
        <EmptyState title={leagueGoneTitle(res.data.reason)} subtitle={leagueReasonMessage(res.data.reason || "league_not_found")} centered>
          <ButtonLink href="/sim-leagues" variant="secondary">{MY_LEAGUES_TITLE}</ButtonLink>
        </EmptyState>
      </Shell>
    );
  }
  const strip = res.refreshFailed ? <RefreshFailedStrip text={LEAGUE_REFRESH_ERROR} onRetry={res.reload} /> : null;
  const lobby = asLobby(res.data);
  const friend = res.data.friend ?? null;
  if (lobby && friend) return <Shell>{strip}<FriendDraftingView data={lobby} friend={friend} plan={res.data.draft ?? null} reload={res.reload} /></Shell>;
  if (lobby) return <Shell>{strip}<LobbyView id={id} data={lobby} cancelled={screen === "cancelled"} reload={res.reload} /></Shell>;
  const day = asDay(res.data);
  if (day) return <Shell>{strip}{screen === "final" ? <FinalView id={id} day={day} friend={friend} trades={res.data.trades ?? null} chat={res.data.chat} result={res.data.result} reload={res.reload} /> : <DayView id={id} day={day} friend={friend} trades={res.data.trades ?? null} chat={res.data.chat} reload={res.reload} />}</Shell>;
  return <Shell><ErrorState compact message={LEAGUE_LOAD_ERROR} onRetry={res.reload} /></Shell>;
}

/** A friend league whose draft has not finished: the draft runs by itself, so this page only waits (and reads again on its own while it is in front). */
function FriendDraftingView({ data, friend, plan, reload }: { data: LeagueLobbyResponse; friend: FriendLeagueExtras; plan: DraftPlan | null; reload: () => void }) {
  const { league, lobby } = data;
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, FRIEND_DRAFT_POLL_MS);
    return () => window.clearInterval(id);
  }, [reload]);
  return (
    <>
      <h1 className="text-xl font-extrabold">{league.name}</h1>
      <DeskColumns
        sideSize="wide"
        main={
          <>
            <FriendDrafting detail={mixLine({ people: lobby.people, ai_seats: lobby.ai_seats })} room={plan && plan.type === "live" ? { href: draftRoomPath(league.id), when: draftPlanLine(plan) } : undefined} />
            <FriendLeagueInfo friend={friend} leagueId={league.id} />
          </>
        }
        side={
          <>
            <SectionHeading note={seatsLine({ people: lobby.people, teams: league.teams })}>Who is in</SectionHeading>
            <Surface padding="none">
              {lobby.seats.map((seat) =>
                seat.kind === "person" ? (
                  <ListRow key={seat.seat} avatar={<SimTeamLogo name={seat.name ?? `Team ${seat.seat}`} seat={seat.seat} size="row" />} title={seat.name ?? `Team ${seat.seat}`} subtitle={subtitleWith(seat.username, seat.is_you ? "You" : undefined)} />
                ) : (
                  <ListRow key={seat.seat} avatar={<AiSeatMark />} title="AI GM" subtitle="Holds an empty seat" />
                ),
              )}
            </Surface>
          </>
        }
      />
    </>
  );
}

function LobbyView({ id, data, cancelled, reload }: { id: string; data: LeagueLobbyResponse; cancelled: boolean; reload: () => void }) {
  const router = useRouter();
  const requireUsername = useRequireUsername();
  const now = useNow();
  const toast = useLeagueToast();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { league, lobby } = data;
  const closed = signupClosed(league, now);
  const block = joinBlock(league, now);
  const mine = lobby.seats.find((s) => s.is_you);

  const joinNow = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const out = await api.joinLeague(id, cleanTeamName(name));
      if (!out.ok && out.reason !== "already_joined") setError(leagueReasonMessage(out.reason, out.message));
      reload();
    } catch (e) {
      setError(simErrorText(e, "Could not join. Try again."));
    } finally {
      setBusy(false);
    }
  };
  const join = () => requireUsername(() => joinNow(), "Save and join");
  const leave = async () => {
    const out = await api.leaveLeague(id);
    if (!out.ok) {
      toast.say(leagueReasonMessage(out.reason, out.message), "error");
      reload();
      return false;
    }
    router.replace("/sim-leagues");
    return true;
  };

  return (
    <>
      <h1 className="text-xl font-extrabold">{league.name}</h1>
      {cancelled ? (
        <EmptyState title="This league was cancelled" subtitle="Not enough people signed up. The next one opens Monday." centered>
          <ButtonLink href="/sim-leagues" variant="secondary">{LEAGUES_TITLE}</ButtonLink>
        </EmptyState>
      ) : (
        <DeskColumns
          sideSize="wide"
          main={
            <>
              <Surface variant="primary">
                <div className="flex flex-col gap-2" data-testid="lobby-card">
                  <span className="text-label font-semibold" style={muted}>Lobby</span>
                  <div className="flex items-end justify-between gap-3">
                    <div className="flex flex-col">
                      <span className="text-caption" style={muted}>{closed ? "Sign-up closed" : "Starts in"}</span>
                      <span className="text-headline font-extrabold tabular-nums">{closed ? "Starting" : countdownText(league.starts_at, now)}</span>
                    </div>
                    <span className="text-sm text-right" style={muted}>{mixLine({ people: lobby.people, ai_seats: lobby.ai_seats })}</span>
                  </div>
                  <TwistLine twist={league.twist} />
                  <p className="text-sm" style={muted}>{LEAGUE_LOBBY_NOTE}</p>
                  {mine?.name_hidden ? <p className="text-sm" role="status" style={{ color: "var(--color-warning)" }}>{LEAGUE_NAME_HIDDEN_NOTE}</p> : null}
                </div>
              </Surface>
              {!league.is_member ? (
                <Surface>
                  <div className="flex flex-col gap-3">
                    <label className="flex flex-col gap-2 text-sm font-semibold">
                      Your team name
                      <Input value={name} maxLength={LEAGUE_TEAM_NAME_MAX} placeholder={LEAGUE_TEAM_NAME_HINT} autoComplete="off" onChange={(e) => setName(e.target.value)} />
                    </label>
                    {error ? <p role="alert" className="text-sm" style={muted}>{error}</p> : null}
                    <Button fullWidth loading={busy} disabled={Boolean(block)} disabledReason={block ?? undefined} onClick={join}>Join league</Button>
                  </div>
                </Surface>
              ) : closed ? (
                <p className="text-sm" style={muted}>{LEAGUE_SIGNUP_CLOSED_NOTE}</p>
              ) : (
                <ConfirmInPlace variant="button" label="Leave league" mode="sheet" prompt="Leave this league? Your seat opens up." confirmLabel="Leave" keepLabel="Stay" errorText="Could not leave. Try again." onConfirm={leave} />
              )}
            </>
          }
          side={
            <>
              <SectionHeading note={seatsLine({ people: lobby.people, teams: league.teams })}>Who is in</SectionHeading>
              <Surface padding="none">
                {lobby.seats.map((seat) =>
                  seat.kind === "person" ? (
                    <ListRow key={seat.seat} avatar={<SimTeamLogo name={seat.name ?? `Team ${seat.seat}`} seat={seat.seat} size="row" />} title={seat.name ?? `Team ${seat.seat}`} subtitle={subtitleWith(seat.username, seat.is_you ? "You" : undefined)} trailing={seat.is_you && seat.name_hidden ? <Tag label="Name hidden" tone="caution" /> : undefined} />
                  ) : (
                    <ListRow key={seat.seat} avatar={<AiSeatMark />} title="Open seat" subtitle="An AI GM fills it at the start" trailing={<Tag label="AI GM" />} />
                  ),
                )}
              </Surface>
            </>
          }
        />
      )}
      {toast.node}
    </>
  );
}

function DayView({ id, day, friend, trades, chat, reload }: { id: string; day: LeagueDayResponse; friend: FriendLeagueExtras | null; trades: TradeCounters | null; chat?: ChatAvailability; reload: () => void }) {
  const router = useRouter();
  const now = useNow();
  const toast = useLeagueToast();
  const cmd = useLeagueCommand(id);
  const [reporting, setReporting] = useState(false);
  const closed = commandsClosed(day.league.commands_close_at, now);
  const mates = friend !== null || isFriendLeague(day.league);
  const pool = isGauntletPool(day.league);
  const tonight = mates ? friendTonightText(day.tonight) : tonightText(day.tonight);
  const last = mates ? friendLastText(day.last_result) : lastNightText(day.last_result);
  const opp = day.tonight?.opponent ?? null;
  const you = day.you;
  const ai = you.mode === "autopilot";
  const warning = ai ? null : awayWarning(you.away);
  const rx = useReactions(id, day.reactions, reload);
  const lastWeek = day.last_result?.week ?? null;

  const takeBack = async () => {
    const out = await cmd.run({ kind: "check_in" }, day.league.week);
    if (!out) return;
    if (out.kind === "done") toast.say(ai ? "You are back in control." : "Got it. You are here.", "success");
    else toast.say(out.message, "error");
    if (out.kind !== "retry") reload();
  };

  const quickBlock = (
    <div className="flex flex-col gap-3 min-[1440px]:hidden" data-testid="league-quick">
      <SimChatEntry leagueId={id} chat={chat} />
      {friend ? <FriendTradesRow friend={friend} leagueId={id} trades={trades} /> : null}
    </div>
  );
  // On the league's own Home the Trades card sits in a small row under the week (Trades and the recap), so the chat entry is all that is left of this block.
  const chatBlock = (
    <div className="flex flex-col gap-3 min-[1440px]:hidden empty:hidden" data-testid="league-quick">
      <SimChatEntry leagueId={id} chat={chat} />
    </div>
  );
  const tradesCard = friend && trades && tradesEntryShown(trades) ? <FriendTradesRow friend={friend} leagueId={id} trades={trades} small /> : null;
  // Today's home cards: drawn for a league the solo screens cannot show (real NFL players); everything else reads the solo Home.
  const legacyCards = (
    <>
      {pool ? null : quickBlock}
      <div className="flex flex-wrap gap-2" data-testid="day-chips">
        {(pool ? poolChipLines(day) : mates ? friendChipLines(day) : chipLines(day)).map((c, i) => <Tag key={c} label={c} tone={i === 0 ? "accent" : "neutral"} />)}
      </div>
            <Surface variant="primary">
              <div className="flex flex-col gap-3" data-testid="tonight-card">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-label font-semibold" style={muted}>{pool ? poolTonightTitle(day) : mates ? friendThisWeekTitle(day.league) : `Tonight, day ${day.league.day}`}</span>
                  {day.tonight?.kind === "game" && day.league.next_due_at ? <Tag label={gameTimeLabel(day.league.next_due_at, now)} tone="accent" /> : null}
                </div>
                {day.tonight?.kind === "game" && opp ? (
                  <div className="flex items-start justify-around gap-2">
                    <SimTeamIdentity name={you.team_name ?? "Your team"} seat={you.team_id} size="card" stacked />
                    <span className="self-center text-sm font-bold" style={muted}>vs</span>
                    <SimTeamIdentity name={opp.name} seat={opp.team_id} size="card" stacked />
                  </div>
                ) : (
                  <div className="flex flex-col gap-1">
                    <h2 className="text-lg font-bold">{tonight.title}</h2>
                    {tonight.note ? <p className="text-sm" style={muted}>{tonight.note}</p> : null}
                  </div>
                )}
                {you.name_hidden ? <p className="text-sm" role="status" style={{ color: "var(--color-warning)" }}>{LEAGUE_NAME_HIDDEN_NOTE}</p> : null}
                {ai ? (
                  <div className="flex flex-col gap-2" data-testid="ai-seat">
                    <p className="text-sm" role="status">{awayTakenText(you.away)}</p>
                    <Button fullWidth loading={cmd.busy} disabled={closed} disabledReason={closed ? "Moves are closed until game time passes." : undefined} onClick={takeBack}>{LEAGUE_TAKE_BACK}</Button>
                  </div>
                ) : (
                  <>
                    {warning ? (
                      <div className="flex flex-col gap-2" data-testid="away-warning">
                        <p className="text-base font-semibold">{warning.title}</p>
                        <p className="text-sm" role="status">{warning.line}</p>
                        <Button fullWidth loading={cmd.busy} disabled={closed} disabledReason={closed ? "Moves are closed until game time passes." : undefined} onClick={takeBack}>{warning.button}</Button>
                      </div>
                    ) : null}
                    <p className="text-sm" style={muted} role={closed ? "status" : undefined}>{mates ? friendLineupStatus(false, closed) : lineupStatusLine(day, closed)}</p>
                  </>
                )}
                <ButtonLink href={`/sim-leagues/${id}/lineup`} variant={ai ? "secondary" : "primary"} fullWidth>{LEAGUE_REVIEW_LINEUP}</ButtonLink>
                {ai ? null : <ButtonLink href={`/sim-leagues/${id}/players`} variant="secondary" fullWidth>{LEAGUE_FIND_PLAYERS}</ButtonLink>}
                {day.tonight?.kind === "game" && opp ? <ReactionRow rx={rx} week={day.league.week} when="before" opponent={opp.name} opponentIsPerson={opp.is_person} /> : null}
              </div>
            </Surface>
            {last ? (
              <Surface>
                <div className="flex flex-col gap-3">
                  <div className="flex items-center gap-3" data-testid="last-night">
                    <SimTeamLogo name={you.team_name ?? "Your team"} seat={you.team_id} size="card" />
                    <div className="min-w-0">
                      <p className="text-base font-bold">{last.title}</p>
                      <p className="text-sm" style={muted}>{last.note}</p>
                    </div>
                  </div>
                  <ReactionRow rx={rx} week={lastWeek} when="after" opponent={day.last_result?.you?.opponent ?? "your opponent"} opponentIsPerson />
                </div>
              </Surface>
            ) : null}
    </>
  );
  // What only a league has beside the solo Home: the name note, where the lineup stands, and a quick reaction before and after a game.
  const drawsBefore = Boolean(day.tonight?.kind === "game" && opp) && reactionDraws(rx.block, day.league.week, "before", Boolean(opp?.is_person));
  const drawsAfter = Boolean(last) && reactionDraws(rx.block, lastWeek, "after", true);
  const extrasShow = Boolean(you.name_hidden) || drawsBefore || drawsAfter;
  // Phones and mid-width pages: the chat entry and the trades row sit right above the solo screen. From 1440px they sit in the side column (one copy at a time: the other is display none).
  const leagueExtras = (
    <>
      {chatBlock}
      {extrasShow ? (
        <Surface>
          <div className="flex flex-col gap-3" data-testid="league-extras">
            {you.name_hidden ? <p className="text-sm" role="status" style={{ color: "var(--color-warning)" }}>{LEAGUE_NAME_HIDDEN_NOTE}</p> : null}
            {drawsBefore && opp ? <ReactionRow rx={rx} week={day.league.week} when="before" opponent={opp.name} opponentIsPerson={opp.is_person} /> : null}
            {drawsAfter ? <ReactionRow rx={rx} week={lastWeek} when="after" opponent={day.last_result?.you?.opponent ?? "your opponent"} opponentIsPerson /> : null}
          </div>
        </Surface>
      ) : null}
    </>
  );

  return (
    <>
      <h1 className={pool ? "text-xl font-extrabold" : "sr-only"}>{day.league.name}</h1>
      <TwistLine twist={day.league.twist} tagged />
      <DeskColumns
        sideSize="wide"
        main={
          <>
            <FriendPausedBanner league={day.league} friend={friend} />
            {pool ? legacyCards : <SimLeagueScreens id={id} screen="home" fallback={legacyCards} aside={leagueExtras} tradesCard={tradesCard} />}
          </>
        }
        side={
          <>
            <div className={pool ? "flex flex-col gap-3" : "hidden flex-col gap-3 min-[1440px]:flex"} data-testid="league-quick-side">
              <SimChatEntry leagueId={id} chat={chat} />
              {friend ? <FriendTradesRow friend={friend} leagueId={id} trades={trades} /> : null}
            </div>
            {pool ? (
              <ButtonLink href={GAUNTLET_PATH} variant="secondary" fullWidth>{GAUNTLET_TITLE}</ButtonLink>
            ) : null}
            <SectionHeading note={pool ? undefined : standingsNote(day)}>Standings</SectionHeading>
            <LeagueStandings rows={day.standings} onReport={() => setReporting(true)} advanceAfter={pool ? poolAdvanceCount(day.standings) : undefined} advanceLabel={pool ? standingsNote(day) : undefined} highlightYou={pool} />
            {pool ? <p className="text-sm" style={muted}>Leave from The Gauntlet page. An AI GM takes your seat.</p> : null}
            {friend ? <FriendLeagueInfo friend={friend} leagueId={id} /> : null}
            {friend ? <FriendLeaveControl leagueId={id} onLeft={() => router.replace("/sim-leagues")} /> : null}
          </>
        }
      />
      <ReportNameSheet leagueId={id} rows={day.standings} open={reporting} onClose={() => setReporting(false)} onSent={() => reload()} />
      {toast.node}
    </>
  );
}

function FinalView({ id, day, friend, trades, chat, result, reload }: { id: string; day: LeagueDayResponse; friend: FriendLeagueExtras | null; trades: TradeCounters | null; chat?: ChatAvailability; result: LeagueResult | null | undefined; reload: () => void }) {
  const pool = isGauntletPool(day.league);
  const mates = friend !== null || isFriendLeague(day.league) || pool;
  const [reporting, setReporting] = useState(false);
  const champ = day.standings.find((r) => r.team_id === day.league.champion_team_id) ?? null;
  return (
    <>
      <h1 className="text-xl font-extrabold">{day.league.name}</h1>
      <DeskColumns
        sideSize="wide"
        main={
          <>
          {mates ? null : <SeasonResult result={result} teamName={day.you.team_name ?? "Your team"} />}
          <Surface variant="primary">
            <div className="flex flex-col items-center gap-3 text-center" data-testid="final-card">
              <span className="text-label font-semibold" style={muted}>{pool ? "Pool closed" : "Season complete"}</span>
              {champ ? <SimTeamIdentity name={champ.name} seat={champ.team_id} size="hero" stacked isYou={champ.is_you} /> : null}
              {pool ? null : <p className="text-lg font-bold">{championLine(day)}</p>}
              <p className="text-base" data-testid="your-finish">{finishLine(day)}</p>
              {day.you.name_hidden ? <p className="text-sm" role="status" style={{ color: "var(--color-warning)" }}>{LEAGUE_NAME_HIDDEN_NOTE}</p> : null}
              {mates && !pool && !day.league.real ? <p className="text-sm" style={muted}>{FRIEND_NOT_RANKED}</p> : null}
              {pool ? null : <ButtonLink href={`/sim-leagues/${encodeURIComponent(id)}/season`} fullWidth>Your season in review</ButtonLink>}
              <ButtonLink href={pool ? GAUNTLET_PATH : "/sim-leagues"} variant="secondary" fullWidth>{pool ? GAUNTLET_TITLE : mates ? FRIEND_BACK_LABEL : LEAGUES_TITLE}</ButtonLink>
            </div>
          </Surface>
          {friend ? <FriendTradesRow friend={friend} leagueId={id} trades={trades} complete /> : null}
          {friend ? <FriendLeagueInfo friend={friend} leagueId={id} /> : null}
          </>
        }
        side={
          <>
            <SimChatEntry leagueId={id} chat={chat} />
            <SectionHeading>Final table</SectionHeading>
            <LeagueStandings rows={day.standings} onReport={() => setReporting(true)} />
          </>
        }
      />
      <ReportNameSheet leagueId={id} rows={day.standings} open={reporting} onClose={() => setReporting(false)} onSent={() => reload()} />
    </>
  );
}
