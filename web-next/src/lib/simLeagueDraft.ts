// Twin file: web-next/src/lib/simLeagueDraft.ts and mobile/src/lib/simLeagueDraft.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// The live draft room of a friend or real league (backend: modules/sim/live_draft.py, live_draft_view.py, docs/fantasy-sim-api.md). Pure, no React.
// The league draft reuses the solo draft screens (SimDraftGrid, SimDraftBar, the recent strip and the rest), so this file holds the ONE adapter that
// turns the room answer into the solo `SimDraftState`, plus the parts that are only true of a room with other people in it: the server clock, the
// poller that stays inside the rate limits, the pick gate that never sends a tap twice or loses it, and the commissioner's controls.
import { clockText } from "./autoDraft.ts";
import { createCommandIds } from "./simLeagues.ts";
import { simSlotAccepts, type SimGlyphName, type SimDraftPick, type SimDraftRecap, type SimDraftRecapTeam, type SimDraftState, type SimGamePlayer, type SimSlot } from "./simGame.ts";

// ----------------------------------------------------------------------------------------------------------- types

export type DraftRoomState = "scheduled" | "live" | "paused" | "complete";

export interface RoomPlayer {
  id: string;
  headshot_id?: string | null;
  name: string;
  pos: SimGamePlayer["pos"];
  team: string | null;
  age?: number | null;
  projection?: number;
  /** A real league's overall rank in the pool (it has no projection). */
  overall_rank?: number | null;
  bye_week?: number | null;
  status?: "healthy" | "out" | "bye";
  weeks_out?: number;
  injury?: string | null;
  grade?: SimGamePlayer["grade"];
  grade_range?: SimGamePlayer["grade_range"];
  grade_uncertain?: boolean;
  /** Best available only: could the caller's team take him at its next pick, and is he already in the caller's queue. */
  fits?: boolean;
  queued?: boolean;
}

export interface RoomPick {
  n: number;
  round: number;
  pick_in_round: number;
  team_id: string;
  player: RoomPlayer;
  auto: boolean;
  value_over_adp?: number | null;
}

export interface RoomTeam {
  team_id: string;
  name: string;
  is_you: boolean;
  is_person: boolean;
  is_ai: boolean;
  /** "AI GM" for every AI seat. */
  label: string | null;
  ref?: string | null;
  /** In the room right now; null when the server does not track it. */
  here: boolean | null;
  auto: boolean;
  picks_made: number;
}

export interface RoomClock {
  pick: number;
  round: number;
  pick_in_round: number;
  team_id: string;
  ends_at: number | null;
  ends_at_iso: string | null;
  seconds_left: number | null;
  paused_seconds_left: number | null;
  seconds: number;
  time_added: boolean;
  short_clock: boolean;
}

export interface RoomConfig {
  seconds: number;
  start_at: string;
  start_text: string;
  text: string;
  /** "manual": the commissioner starts it, and `start_at` is only when it starts by itself if nobody does. */
  when?: DraftWhen;
  /** The room's own words for it, Eastern time included. */
  when_text?: string;
  slots?: SimSlot[];
  rounds?: number;
  roster_limit?: number;
  bench?: number;
}

export interface RoomYou {
  team_id: string | null;
  auto: boolean;
  missed_in_a_row?: number;
  on_the_clock?: boolean;
  roster?: RoomPlayer[];
  counts?: Record<string, number>;
  needs?: string[];
  flex_open?: number;
  roster_size?: number;
  rounds?: number;
}

export interface RoomCommissioner {
  is_host: boolean;
  can: { pause: boolean; resume: boolean; undo: boolean; add_time: boolean; start_now: boolean; settings: boolean; auto_all?: boolean; /** The time per pick can change now (before the draft, or while it is paused). */ pick_time?: boolean };
}

export interface RoomBest {
  items: RoomPlayer[];
  total: number;
  page: number;
  page_size: number;
}

export interface DraftEnvelope {
  ok: boolean;
  reason: string;
  message?: string;
  /** With `not_everyone_here`: the teams of the people who are not in the room. */
  waiting_for?: string[];
}

export interface DraftRoom extends DraftEnvelope {
  state: DraftRoomState;
  opened?: boolean;
  seq?: number;
  picks_made?: number;
  picks_total?: number;
  clock?: RoomClock | null;
  now: number;
  now_iso?: string;
  draft: RoomConfig;
  teams?: RoomTeam[];
  order?: { pick: number; team_id: string; name: string }[];
  picks?: RoomPick[];
  next?: { n: number; round: number; pick_in_round: number; team_id: string; name: string }[];
  here?: RoomTeam[];
  you?: RoomYou;
  my_queue?: RoomPlayer[];
  best?: RoomBest;
  commissioner?: RoomCommissioner;
  league_started?: boolean;
  /** Only a new random league's room sends it: the room has a Trade tab while `open` (the solo draft's trade panel on the league's own routes). */
  trade?: { open: boolean };
  /** Only a real NFL league sends it: no projection, grade or ADP value exists there (the same flags the game's capabilities carry). */
  caps?: { real?: boolean; projections?: boolean; grades?: boolean };
}

export interface DraftPoll extends DraftEnvelope {
  state: DraftRoomState;
  opened?: boolean;
  seq?: number;
  picks_made?: number;
  picks_total?: number;
  clock?: RoomClock | null;
  now: number;
  changed?: boolean;
  picks_from?: number;
  picks?: RoomPick[];
  my_queue?: RoomPlayer[];
  you?: { team_id: string | null; auto: boolean };
  /** A room that is not open yet answers with its plan only. */
  draft?: RoomConfig;
}

export interface DraftPickAnswer extends DraftEnvelope {
  n?: number;
  pid?: string;
  seq?: number;
  duplicate?: boolean;
  waiting_for?: string[];
}

export type DraftWhen = "manual" | "set";

export interface DraftOptions extends DraftEnvelope {
  types: { id: "auto" | "live"; text: string }[];
  default_type: "auto" | "live";
  /** Only a server that can start a live draft without a time sends these. */
  whens?: { id: DraftWhen; text: string }[];
  default_when?: DraftWhen;
  seconds: { id: number; text: string }[];
  default_seconds: number;
  first_kickoff_at?: string | null;
}

/** What a lobby or league row says about its draft (`rules.draft` of a lobby, `draft` of a league home). */
export interface DraftPlan {
  type: "auto" | "live";
  text: string;
  seconds: number;
  start_at: string | null;
  start_text: string | null;
  /** "manual": no time was chosen, the commissioner starts it. Null for an automatic draft; missing from an older server. */
  when?: DraftWhen | null;
  when_text?: string | null;
  editable?: boolean;
  room?: string;
}

// ------------------------------------------------------------------------------------------------------------ words

export const DRAFT_ROOM_TITLE = "Draft room";
export const DRAFT_OPEN_ROOM = "Open the draft room";
export const DRAFT_GO_TO_LEAGUE = "Open your league";
export const DRAFT_ON_CLOCK = "You're on the clock";
export const DRAFT_PAUSED = "The draft is paused";
export const DRAFT_PAUSED_NOTE = "The commissioner paused the draft. The clock keeps its time.";
export const DRAFT_STARTS_IN = "Draft starts in";
export const DRAFT_WAITING = "Waiting for the commissioner to start";
export const DRAFT_DONE_TITLE = "The draft is over";
export const DRAFT_AI_LABEL = "AI GM";
export const DRAFT_AUTO_LABEL = "Autopick";
export const DRAFT_AUTO_NOTE = "Autopick takes your queue first, then the best player that fits.";
/** The folded draft order: your spot, then how many of the people are in the room. */
export function draftOrderParts(room: Pick<DraftRoom, "order" | "you" | "teams">): { key: string; text: string; strong?: boolean }[] {
  const order = room.order ?? [];
  const mine = order.find((o) => o.team_id === room.you?.team_id)?.pick;
  const people = (room.teams ?? []).filter((t) => !t.is_ai);
  const out: { key: string; text: string; strong?: boolean }[] = [];
  if (mine) out.push({ key: "mine", text: `You pick #${mine} of ${order.length}`, strong: true });
  if (people.length > 1) out.push({ key: "here", text: `${people.filter((t) => t.here).length} of ${people.length} people here` });
  return out;
}
export const DRAFT_AUTO_EARLY_ON = "Autopick is on. Your picks go in right away, so nobody waits for you.";
export const DRAFT_AUTO_EARLY_OFF = "Can't make it? Turn this on and your picks go in right away, from your queue first.";
export const DRAFT_AUTO_MISSED = "You missed two picks, so autopick is on. Turn it off when you are back.";
export const DRAFT_QUEUE_NOT_SAVED = "Queue not saved. Autopick may use an older queue until it saves.";
export const DRAFT_LOAD_ERROR = "Could not open the draft room.";
export const DRAFT_GONE = "This league does not have a live draft.";
export const DRAFT_OFFLINE = "Reconnecting. The draft keeps going without you.";
export const DRAFT_LIMITED = "Too many requests. Waiting a moment before asking again.";
export const DRAFT_PICK_UNSENT = "Your pick was not sent. Check your connection and try again.";
export const DRAFT_PICK_LIMITED = "Too many tries. Wait a moment and try again.";
export const DRAFT_CHOICE_LABEL = "Draft";
export const DRAFT_CHOICE_AUTO = "Automatic draft";
export const DRAFT_CHOICE_LIVE = "Live draft";
export const DRAFT_CHOICE_AUTO_NOTE = "The computer drafts every team for you in seconds when the league starts.";
export const DRAFT_CHOICE_LIVE_NOTE = "Everyone picks their own players in a draft room, one at a time. AI teams fill empty seats.";
export const DRAFT_WHEN_LABEL = "When it starts";
export const DRAFT_WHEN_MANUAL = "When I start it";
export const DRAFT_WHEN_SET = "At a set time";
export const DRAFT_WHEN_MANUAL_NOTE = "You start it from the draft room. If you do not, it starts by itself a day after the league starts.";
export const DRAFT_CARD_TITLE = "Draft";
export const DRAFT_CARD_CHANGE = "Change";
export const DRAFT_CARD_AUTO = "Automatic draft";
export const DRAFT_CARD_LIVE = "Live draft";
export const DRAFT_SHEET_SAVE = "Save draft";
export const DRAFT_SHEET_NOTE = "You can change this until the first pick.";
export const DRAFT_SHEET_NOTHING = "Change something to save.";
export const DRAFT_AUTO_ALL = "Let the computer draft for everyone";
export const DRAFT_AUTO_ALL_PROMPT = "The computer drafts every team now, using each person's list first. The draft starts right away.";
export const DRAFT_AUTO_ALL_CONFIRM = "Start the computer draft";
export const DRAFT_START_ANYWAY_CONFIRM = "Start anyway";
export const DRAFT_START_ANYWAY_KEEP = "Wait";
export const DRAFT_SECONDS_LABEL = "Time per pick";
/** The times a commissioner can choose (modules/sim/draft_config.py SECONDS_CHOICES). */
export const DRAFT_PICK_TIMES = [15, 30, 45, 60, 90, 120, 180, 300] as const;
/** "45 seconds", "90 seconds", then "2 minutes" (the server's own words). */
export const pickTimeText = (seconds: number): string => (seconds < 120 || seconds % 60 ? `${seconds} seconds` : `${seconds / 60} minutes`);
/** The same on a small tab: "45s", "2m". */
export const pickTimeShort = (seconds: number): string => (seconds < 120 || seconds % 60 ? `${seconds}s` : `${seconds / 60}m`);
export const DRAFT_START_LABEL = "Draft starts";
export const DRAFT_NEEDS_TIME = "Pick a day and time for the draft.";

const REASONS: Record<string, string> = {
  league_not_found: "That league was not found.",
  draft_not_available: DRAFT_GONE,
  not_host: "Only the commissioner can do that.",
  draft_not_open: "The draft room is opening. Try again in a minute.",
  draft_not_live: "The draft has not started yet.",
  draft_paused: "The draft is paused.",
  draft_over: "The draft is over.",
  not_your_turn: "It is not your turn to pick.",
  time_ran_out: "Your time ran out, so a pick was made for you.",
  player_taken: "That player was already drafted.",
  unknown_player: "That player is not in this draft.",
  lineup_needs: "Your team still needs a starter at another position. Pick a player who fits.",
  position_limit: "Your team has all it can hold at that position.",
  already_started: "The draft already started.",
  pause_for_time: "Pause the draft before changing the time per pick.",
  not_paused: "The draft is not paused.",
  already_paused: "The draft is already paused.",
  pause_first: "Pause the draft before taking a pick back.",
  nothing_to_undo: "There is no pick to take back.",
  time_already_added: "Time was already added to this pick.",
  not_everyone_here: "Not everybody is in the room yet.",
  rate_limited: DRAFT_PICK_LIMITED,
  draft_time_passed: "The draft start time has already passed. Pick a new time.",
};

/** The words for a refused draft call. The server's own message wins; "Request failed" is never shown. */
export function draftReasonMessage(reason: string, message?: string): string {
  if (message && !/^Request failed/.test(message)) return message;
  return REASONS[reason] ?? "Could not do that. Try again.";
}

// -------------------------------------------------------------------------------------------------------- server clock

/**
 * How far the device clock is from the server's, in ms (add it to Date.now() to get server time). `serverNow` is whole seconds (it is cut,
 * so the middle of that second is used) and the answer took `receivedAt - sentAt`: the server stamped it about half way through.
 */
export function clockOffsetMs(serverNowS: number, sentAt: number, receivedAt: number): number {
  const rtt = Math.max(0, receivedAt - sentAt);
  return serverNowS * 1000 + 500 - (sentAt + rtt / 2);
}

/** Keep the sample from the quickest answer: a slow answer says less about the server's time than a quick one. */
export function betterOffset(prev: { offset: number; rtt: number } | null, next: { offset: number; rtt: number }): { offset: number; rtt: number } {
  if (!prev) return next;
  return next.rtt <= prev.rtt + 250 ? next : prev;
}

/** Whole seconds left on a clock by SERVER time, never the device's. Null when the clock is not running (no clock, or none yet). */
export function clockSecondsLeft(clock: RoomClock | null | undefined, state: DraftRoomState, offsetMs: number, localNowMs: number): number | null {
  if (!clock || state === "complete") return null;
  if (state === "paused" || state === "scheduled") return clock.paused_seconds_left ?? clock.seconds_left ?? null;
  if (clock.ends_at == null) return clock.seconds_left;
  return Math.max(0, Math.ceil((clock.ends_at * 1000 - (localNowMs + offsetMs)) / 1000));
}

/** Whole seconds until the draft starts, by server time (0 once it is time). */
export function secondsToStart(startAtIso: string | null | undefined, offsetMs: number, localNowMs: number): number | null {
  if (!startAtIso) return null;
  const at = Date.parse(startAtIso);
  if (!Number.isFinite(at)) return null;
  return Math.max(0, Math.ceil((at - (localNowMs + offsetMs)) / 1000));
}

/** "2 days 3 hr", "3 hr 20 min", "4:05" for the last hour: a countdown people can read at a glance. */
export function countdownText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s >= 86400) return `${Math.floor(s / 86400)} day${s >= 172800 ? "s" : ""} ${Math.floor((s % 86400) / 3600)} hr`;
  if (s >= 3600) return `${Math.floor(s / 3600)} hr ${Math.floor((s % 3600) / 60)} min`;
  return clockText(s);
}

// ----------------------------------------------------------------------------------------------------- the adapter

const ZERO_PLAYER = { adp: null, floor: 0, ceiling: 0, out_weeks: 0 } as const;

/** A solo player plus what only the room knows about him: whether the caller's team can take him at its next pick. */
export type RoomRowPlayer = SimGamePlayer & { fits?: boolean };

/** A room player as the solo player shape (what every solo row, bar and strip draws). Numbers the room does not send stay empty, never invented. */
export function roomPlayer(p: RoomPlayer): RoomRowPlayer {
  return {
    ...ZERO_PLAYER,
    id: p.id,
    headshot_id: p.headshot_id ?? null,
    name: p.name,
    pos: p.pos,
    team: p.team || null,
    age: p.age ?? null,
    projection: p.projection ?? 0,
    status: p.status ?? "healthy",
    out_weeks: p.weeks_out ?? 0,
    injury: p.injury ?? null,
    bye_week: p.bye_week ?? null,
    grade: p.grade ?? null,
    grade_range: p.grade_range ?? null,
    grade_uncertain: p.grade_uncertain ?? false,
    ...(p.fits === undefined ? {} : { fits: p.fits }),
    ...(p.overall_rank == null ? {} : { overall_rank: p.overall_rank }),
  } as RoomRowPlayer;
}

/** The full draft order, pick by pick, from the first round's order: a snake. */
export function snakeOrder(first: string[], rounds: number): { pick_no: number; round: number; team_id: string }[] {
  const out: { pick_no: number; round: number; team_id: string }[] = [];
  for (let r = 0; r < rounds; r += 1) {
    const row = r % 2 === 0 ? first : [...first].reverse();
    row.forEach((team_id, i) => out.push({ pick_no: r * first.length + i + 1, round: r + 1, team_id }));
  }
  return out;
}

export function roomRounds(room: Pick<DraftRoom, "picks_total" | "teams" | "draft" | "order">): number {
  const teams = room.teams?.length || room.order?.length || 1;
  return room.draft.rounds ?? Math.max(1, Math.round((room.picks_total ?? teams) / teams));
}

/** The room as the solo `SimDraftState`, so the solo grid, bar, strips and recap draw it unchanged. */
export function roomToDraftState(room: DraftRoom, queueIds?: string[]): SimDraftState {
  const teams = room.teams ?? [];
  const you = room.you?.team_id ?? null;
  const first = (room.order ?? []).map((o) => o.team_id);
  const rounds = roomRounds(room);
  const order = snakeOrder(first, rounds);
  const total = room.picks_total ?? order.length;
  const done = room.state === "complete";
  const made = room.picks_made ?? room.picks?.length ?? 0;
  const pickNo = room.clock?.pick ?? Math.min(total, made + 1);
  const picks: SimDraftPick[] = (room.picks ?? []).map((p) => ({
    pick_no: p.n,
    round: p.round,
    team_id: p.team_id,
    player: roomPlayer(p.player),
    adp: null,
    value_over_adp: p.value_over_adp ?? null,
    auto: p.auto,
  }));
  const mine = you ? order.filter((o) => o.team_id === you && o.pick_no >= pickNo).map((o) => o.pick_no) : [];
  const holder = room.clock ? teams.find((t) => t.team_id === room.clock?.team_id) : undefined;
  const roster = you ? picks.filter((p) => p.team_id === you).map((p) => p.player) : [];
  return {
    status: done ? "complete" : "in_progress",
    pick_no: pickNo,
    round: room.clock?.round ?? rounds,
    total_picks: total,
    on_the_clock: room.clock && holder ? { team_id: holder.team_id, name: holder.name, is_you: holder.team_id === you } : null,
    your_pick_numbers: mine,
    picks_until_you: mine.length && !done ? Math.max(0, mine[0] - pickNo) : 0,
    order,
    picks,
    queue: queueIds ?? (room.my_queue ?? []).map((p) => p.id),
    your_roster: roster,
    teams: teams.map((t) => ({ team_id: t.team_id, name: t.name, is_you: t.team_id === you })),
  };
}

/** Everyone's name as the room shows it, with who is an AI GM or on autopick. */
export function teamLabel(team: RoomTeam | undefined): string {
  if (!team) return "Team";
  return team.is_you ? `${team.name} (you)` : team.name;
}

/** The small tag after a name: "AI GM", "Autopick", or nothing. */
export function teamTag(team: Pick<RoomTeam, "is_ai" | "label" | "auto"> | undefined): string | null {
  if (!team) return null;
  if (team.is_ai) return team.label || DRAFT_AI_LABEL;
  if (team.auto) return DRAFT_AUTO_LABEL;
  return null;
}

/** True when the page holds this person's turn: the clock is running and it is their team's pick. */
export function isOnTheClock(room: Pick<DraftRoom, "state" | "clock" | "you"> | null | undefined): boolean {
  if (!room || room.state !== "live") return false;
  return Boolean(room.clock && room.you?.team_id && room.clock.team_id === room.you.team_id);
}

// ------------------------------------------------------------------------------------------ recap built from the log

function starterProjection(players: RoomPlayer[], slots: SimSlot[]): number {
  const left = [...players].sort((a, b) => (b.projection ?? 0) - (a.projection ?? 0));
  const take = (slot: SimSlot): number => {
    const i = left.findIndex((p) => simSlotAccepts(slot, p.pos));
    if (i < 0) return 0;
    return left.splice(i, 1)[0].projection ?? 0;
  };
  const isExact = (s: SimSlot) => s === "QB" || s === "RB" || s === "WR" || s === "TE" || s === "K" || s === "DEF";
  const ordered = [...slots.filter(isExact), ...slots.filter((s) => !isExact(s))];
  return ordered.reduce((sum, slot) => sum + take(slot), 0);
}

const LETTERS = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-"];

/** Rank 0 is the best team. Bands run A+ to D- across the league, so a 10 team league and a 14 team league both use the whole range. */
export function letterForRank(rank: number, count: number): string {
  if (count <= 1) return LETTERS[1];
  return LETTERS[Math.min(LETTERS.length - 1, Math.floor((rank / count) * LETTERS.length))];
}

/** The same recap the solo draft ends with, from the pick log: starters ranked by their public projection, best pick and biggest reach by ADP. */
export function roomRecap(room: DraftRoom): SimDraftRecap {
  const picks = room.picks ?? [];
  const slots = room.draft.slots ?? [];
  const teams = room.teams ?? [];
  const rows = teams.map((t) => {
    const mine = picks.filter((p) => p.team_id === t.team_id);
    const valued = mine.filter((p) => p.value_over_adp != null);
    const best = [...valued].sort((a, b) => (b.value_over_adp ?? 0) - (a.value_over_adp ?? 0) || a.n - b.n)[0];
    const worst = [...valued].sort((a, b) => (a.value_over_adp ?? 0) - (b.value_over_adp ?? 0) || a.n - b.n)[0];
    return {
      team_id: t.team_id,
      name: t.name,
      is_you: t.is_you,
      starter_projection: Math.round(starterProjection(mine.map((p) => p.player), slots) * 10) / 10,
      best_pick: best ? { player: roomPlayer(best.player) } : null,
      worst_pick: worst && (worst.value_over_adp ?? 0) < 0 ? { player: roomPlayer(worst.player) } : null,
    };
  });
  const ranked = [...rows].sort((a, b) => b.starter_projection - a.starter_projection);
  const graded: SimDraftRecapTeam[] = ranked.map((r, i) => ({ ...r, grade: letterForRank(i, ranked.length) }));
  return { teams: graded, your_team: graded.find((t) => t.is_you) ?? null };
}

// ----------------------------------------------------------------------------------------------- merging a poll

export interface PollMerge {
  room: DraftRoom;
  /** The page should read the whole room now: something it cannot work out from a poll changed. */
  needRoom: boolean;
}

/** Fold a light poll into the room the page holds. Anything a poll cannot say (a team's autopick flag, a new state, an undo) asks for a full read. */
export function mergePoll(room: DraftRoom, poll: DraftPoll): PollMerge {
  if (poll.reason === "league_not_found" || !poll.ok) return { room, needRoom: false };
  let next: DraftRoom = { ...room, state: poll.state, seq: poll.seq ?? room.seq, clock: poll.clock ?? null, now: poll.now, picks_made: poll.picks_made ?? room.picks_made, picks_total: poll.picks_total ?? room.picks_total };
  if (!poll.changed) return { room: next, needRoom: room.state !== poll.state };
  let needRoom = room.state !== poll.state || poll.state === "scheduled";
  const have = room.picks ?? [];
  const from = poll.picks_from ?? 0;
  if (from > have.length) return { room: next, needRoom: true };
  const fresh = poll.picks ?? [];
  if (from === 0 && have.length > fresh.length) needRoom = true; // a pick was taken back
  const picks = from === 0 ? fresh : [...have.slice(0, from), ...fresh];
  const you = poll.you?.team_id ?? room.you?.team_id ?? null;
  // A pick made for an AI GM, or for somebody already on autopick, says everything by itself. One the clock made for a person can have
  // switched their autopick on, which only the room says.
  const teamOf = new Map((room.teams ?? []).map((t) => [t.team_id, t]));
  const clockMade = (p: RoomPick) => {
    const team = teamOf.get(p.team_id);
    return p.auto && (!team || (!team.is_ai && !team.auto));
  };
  if (fresh.some((p) => clockMade(p) || (you && p.team_id === you))) needRoom = true;
  next = { ...next, picks, my_queue: poll.my_queue ?? room.my_queue, picks_made: picks.length };
  if (room.you && poll.you) {
    const roster = picks.filter((p) => p.team_id === you).map((p) => p.player);
    next = { ...next, you: { ...room.you, auto: poll.you.auto, roster, on_the_clock: Boolean(poll.clock && you && poll.clock.team_id === you) } };
  }
  if (room.teams) {
    const made = new Map<string, number>();
    for (const p of picks) made.set(p.team_id, (made.get(p.team_id) ?? 0) + 1);
    next = { ...next, teams: room.teams.map((t) => ({ ...t, picks_made: made.get(t.team_id) ?? 0 })) };
  }
  if (next.best) {
    const taken = new Set(picks.map((p) => p.player.id));
    const items = next.best.items.filter((p) => !taken.has(p.id));
    const total = Math.max(0, next.best.total - (next.best.items.length - items.length));
    // Picks thin out the page of players the room sent: read it again once half of it is gone and there are more to show.
    if (items.length < next.best.page_size / 2 && total > (next.best.page - 1) * next.best.page_size + items.length) needRoom = true;
    next = { ...next, best: { ...next.best, items, total } };
  }
  return { room: next, needRoom };
}

// -------------------------------------------------------------------------------------------------------- polling

export interface PollInput {
  state: DraftRoomState;
  /** Seconds to the draft start, by server time (scheduled only). */
  toStart: number | null;
  /** Consecutive failed reads. */
  errors: number;
  /** Seconds a 429 asked us to wait, when it said. */
  retryAfter?: number;
  /** The last answer was a 429. */
  limited?: boolean;
  /** A number from 0 to 1 for a little spread, so a room of people does not all ask in the same moment. */
  jitter?: number;
}

export const POLL_LIVE_MS = 2000;
export const POLL_PAUSED_MS = 4000;
export const POLL_MAX_BACKOFF_MS = 30_000;
export const POLL_LIMITED_MS = 15_000;
export const ROOM_READ_MIN_GAP_MS = 3000;
export const ROOM_READ_FULL_EVERY_MS = 20_000;

/**
 * How long to wait before the next read, or null to stop (the draft is over). Reads allowed are 120 a minute and a live poll is 30 of them, so a
 * room read, the board's own reads and a few taps all fit. Errors back off by doubling to 30 seconds; a 429 waits at least 15.
 */
export function pollDelayMs(input: PollInput): number | null {
  const j = 1 + 0.15 * (input.jitter ?? 0);
  if (input.state === "complete") return null;
  if (input.limited) return Math.round(Math.max(POLL_LIMITED_MS, (input.retryAfter ?? 0) * 1000) * j);
  if (input.errors > 0) return Math.round(Math.min(POLL_MAX_BACKOFF_MS, 2000 * 2 ** (input.errors - 1)) * j);
  if (input.state === "live") return Math.round(POLL_LIVE_MS * j);
  if (input.state === "paused") return Math.round(POLL_PAUSED_MS * j);
  const to = input.toStart ?? 3600;
  const base = to <= 60 ? 2000 : to <= 300 ? 5000 : to <= 3600 ? 10_000 : 30_000;
  return Math.round(base * j);
}

export interface FeedStatus {
  phase: "loading" | "ready" | "gone" | "error";
  /** Why the page is behind, if it is. */
  problem: null | "offline" | "limited";
  message: string;
}

export interface FeedDeps {
  readRoom: () => Promise<DraftRoom>;
  readPoll: (since: number, have: number) => Promise<DraftPoll>;
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  visible: () => boolean;
  random?: () => number;
  /** Called after every change the page should draw. */
  onChange: (view: { room: DraftRoom | null; offsetMs: number; status: FeedStatus }) => void;
}

export interface DraftFeed {
  start(): void;
  stop(): void;
  /** The page became visible or hidden. Visible reads again at once; hidden stops every timer. */
  setVisible(visible: boolean): void;
  /** Read now (after a pick or a command). `room` asks for the whole room. Never starts a second request while one is out. */
  refresh(opts?: { room?: boolean }): void;
  /** Put a room the page already holds (a command's own answer) in. */
  replace(room: DraftRoom): void;
  snapshot(): { room: DraftRoom | null; offsetMs: number; status: FeedStatus; inFlight: boolean; errors: number };
}

function failure(error: unknown): { status: number; retryAfter: number } {
  const e = (typeof error === "object" && error !== null ? error : {}) as { status?: unknown; retryAfterSeconds?: unknown };
  return { status: typeof e.status === "number" ? e.status : 0, retryAfter: typeof e.retryAfterSeconds === "number" ? e.retryAfterSeconds : 0 };
}

/**
 * Keeps one live copy of the room: one read at a time (never a pile of them), waiting the right time between reads, only while the page is
 * visible, backing off on errors, and reading again at once when the person comes back. Pure: the clock, timers and visibility are handed in.
 */
export function createDraftFeed(deps: FeedDeps): DraftFeed {
  const random = deps.random ?? Math.random;
  let room: DraftRoom | null = null;
  let offset: { offset: number; rtt: number } | null = null;
  let status: FeedStatus = { phase: "loading", problem: null, message: "" };
  let timer: unknown = null;
  let inFlight = false;
  let running = false;
  let visible = deps.visible();
  let errors = 0;
  let limited = false;
  let retryAfter = 0;
  let wantRoom = true;
  let again = false;
  let lastRoomAt = -Infinity;
  let lastStartAt = -Infinity;

  const emit = () => deps.onChange({ room, offsetMs: offset?.offset ?? 0, status });
  const clear = () => {
    if (timer !== null) deps.clearTimer(timer);
    timer = null;
  };
  const schedule = () => {
    clear();
    if (!running || !visible || inFlight || status.phase === "gone") return;
    const toStart = room?.state === "scheduled" ? secondsToStart(room.draft.start_at, offset?.offset ?? 0, deps.now()) : null;
    const wait = pollDelayMs({ state: room?.state ?? "live", toStart, errors, retryAfter, limited, jitter: random() });
    if (wait === null) return;
    timer = deps.setTimer(() => void run(), wait);
  };
  const sample = (serverNow: number, sentAt: number, receivedAt: number) => {
    offset = betterOffset(offset, { offset: clockOffsetMs(serverNow, sentAt, receivedAt), rtt: receivedAt - sentAt });
  };
  const gone = (answer: DraftEnvelope) => answer.reason === "league_not_found" || answer.reason === "draft_not_available";

  async function run(): Promise<void> {
    clear();
    if (!running || !visible) return;
    if (inFlight) {
      again = true;
      return;
    }
    inFlight = true;
    lastStartAt = deps.now();
    const sentAt = lastStartAt;
    const asRoom = wantRoom || !room || room.opened === false;
    try {
      if (asRoom) {
        const got = await deps.readRoom();
        const receivedAt = deps.now();
        if (gone(got)) {
          status = { phase: "gone", problem: null, message: draftReasonMessage(got.reason, got.message) };
          emit();
          return;
        }
        if (got.ok === false && got.reason) throw Object.assign(new Error(got.message ?? got.reason), { status: 422 });
        sample(got.now, sentAt, receivedAt);
        room = got;
        wantRoom = false;
        lastRoomAt = receivedAt;
      } else if (room) {
        const got = await deps.readPoll(room.seq ?? 0, room.picks?.length ?? 0);
        const receivedAt = deps.now();
        if (gone(got)) {
          status = { phase: "gone", problem: null, message: draftReasonMessage(got.reason, got.message) };
          emit();
          return;
        }
        sample(got.now, sentAt, receivedAt);
        const merged = mergePoll(room, got);
        room = merged.room;
        if (merged.needRoom || receivedAt - lastRoomAt >= ROOM_READ_FULL_EVERY_MS) wantRoom = true;
      }
      errors = 0;
      limited = false;
      retryAfter = 0;
      status = { phase: "ready", problem: null, message: "" };
      emit();
    } catch (error) {
      const f = failure(error);
      errors += 1;
      limited = f.status === 429;
      retryAfter = f.retryAfter;
      status = { phase: room ? "ready" : "error", problem: limited ? "limited" : "offline", message: limited ? DRAFT_LIMITED : DRAFT_OFFLINE };
      if (!room && f.status >= 400 && f.status < 500 && f.status !== 429) status = { phase: "error", problem: null, message: DRAFT_LOAD_ERROR };
      emit();
    } finally {
      inFlight = false;
      if (again) {
        again = false;
        // A read was asked for while one was out: do it right after, but never closer than the room-read gap when it wants the whole room.
        const gap = wantRoom ? Math.max(0, ROOM_READ_MIN_GAP_MS - (deps.now() - lastRoomAt)) : 0;
        if (gap > 0 && errors === 0) {
          clear();
          timer = deps.setTimer(() => void run(), gap);
        } else if (errors === 0) void run();
        else schedule();
      } else if (wantRoom && errors === 0 && room && status.phase === "ready") {
        const gap = Math.max(0, ROOM_READ_MIN_GAP_MS - (deps.now() - lastRoomAt));
        clear();
        timer = running && visible ? deps.setTimer(() => void run(), Math.max(gap, 250)) : null;
      } else schedule();
    }
  }

  return {
    start() {
      running = true;
      visible = deps.visible();
      if (visible) void run();
    },
    stop() {
      running = false;
      clear();
    },
    setVisible(next) {
      visible = next;
      if (!next) {
        clear();
        return;
      }
      if (!running) return;
      // Back on the page: read at once (but not twice within a blink of a read that just started).
      if (inFlight) again = true;
      else if (deps.now() - lastStartAt < 400) schedule();
      else void run();
    },
    refresh(opts) {
      if (opts?.room) wantRoom = true;
      if (!running || !visible) return;
      if (inFlight) {
        again = true;
        return;
      }
      void run();
    },
    replace(next) {
      room = next;
      emit();
    },
    snapshot() {
      return { room, offsetMs: offset?.offset ?? 0, status, inFlight, errors };
    },
  };
}

// -------------------------------------------------------------------------------------------------------- the pick

export type PickOutcome =
  | { kind: "picked"; duplicate: boolean }
  | { kind: "refused"; reason: string; message: string }
  | { kind: "unsent"; message: string }
  | { kind: "limited"; message: string }
  | { kind: "ignored" };

/**
 * One pick at a time. A second tap while one is out is ignored (two taps in the same frame still send once). The command id stays the same for
 * the same player until the server has answered, so a pick whose answer got lost can be tried again and the server finds its own pick
 * instead of picking twice. A refusal ends the id; a lost answer, a server fault or a 429 keeps it.
 */
export function createPickGate(send: (pid: string, commandId: string) => Promise<DraftPickAnswer>, ids = createCommandIds()) {
  let out: string | null = null;
  let unsent: string | null = null;
  return {
    pending: () => out,
    /** The player whose pick did not get an answer and can be sent again with the same id. */
    unsent: () => unsent,
    async tap(pid: string): Promise<PickOutcome> {
      if (out) return { kind: "ignored" };
      if (unsent && unsent !== pid) {
        ids.settle(`pick:${unsent}`);
        unsent = null;
      }
      out = pid;
      const intent = `pick:${pid}`;
      try {
        const answer = await send(pid, ids.idFor(intent));
        ids.settle(intent);
        unsent = null;
        if (answer.ok) return { kind: "picked", duplicate: Boolean(answer.duplicate) };
        if (answer.reason === "rate_limited") {
          ids.idFor(intent);
          unsent = pid;
          return { kind: "limited", message: draftReasonMessage(answer.reason, answer.message) };
        }
        return { kind: "refused", reason: answer.reason, message: draftReasonMessage(answer.reason, answer.message) };
      } catch (error) {
        const f = failure(error);
        if (f.status === 429) {
          unsent = pid;
          return { kind: "limited", message: DRAFT_PICK_LIMITED };
        }
        if (f.status >= 400 && f.status < 500) {
          ids.settle(intent);
          unsent = null;
          // A refused call (4xx) is an ApiError whose message is the server's plain sentence (same rule as errorMessages.toUserErrorMessage).
          const said = (error as { [key: string]: unknown })["message"];
          return { kind: "refused", reason: "failed", message: draftReasonMessage("failed", typeof said === "string" ? said : undefined) };
        }
        unsent = pid;
        return { kind: "unsent", message: DRAFT_PICK_UNSENT };
      } finally {
        out = null;
      }
    },
  };
}

export type PickGate = ReturnType<typeof createPickGate>;

// ----------------------------------------------------------------------------------------------- commissioner

export type CommissionerKey = "start" | "startAnyway" | "autoAll" | "pause" | "resume" | "undo" | "add30" | "add60";

export interface CommissionerControl {
  key: CommissionerKey;
  label: string;
  enabled: boolean;
  /** Why it is not allowed right now, in plain words (only for a control that is shown but off). */
  why?: string;
}

/**
 * The commissioner's controls, and ONLY for the commissioner. The server decides what is allowed (`can`); the page shows what it says. Undo
 * stays shown while live so the rule (pause first) is visible, but off.
 */
export function commissionerControls(room: Pick<DraftRoom, "commissioner" | "state"> | null | undefined): CommissionerControl[] {
  const c = room?.commissioner;
  if (!c || !c.is_host) return [];
  const out: CommissionerControl[] = [];
  if (room?.state === "scheduled") {
    out.push({ key: "start", label: "Start now", enabled: c.can.start_now });
    if (c.can.auto_all) out.push({ key: "autoAll", label: DRAFT_AUTO_ALL, enabled: true });
    return out;
  }
  if (room?.state === "complete") return out;
  if (room?.state === "paused") out.push({ key: "resume", label: "Resume", enabled: c.can.resume });
  else out.push({ key: "pause", label: "Pause", enabled: c.can.pause });
  out.push({ key: "undo", label: "Take back last pick", enabled: c.can.undo, why: c.can.undo ? undefined : room?.state === "paused" ? "There is no pick to take back yet." : REASONS.pause_first });
  out.push({ key: "add30", label: "Add 30 seconds", enabled: c.can.add_time, why: c.can.add_time ? undefined : REASONS.time_already_added });
  out.push({ key: "add60", label: "Add 60 seconds", enabled: c.can.add_time, why: c.can.add_time ? undefined : REASONS.time_already_added });
  return out;
}

/** "Sam", "Sam and Jo", "Sam, Jo and Al". */
export function draftNamesText(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** What the commissioner is asked before the draft starts with people missing from the room. */
export function draftStartWithoutPrompt(names: string[]): string {
  return `Start without ${draftNamesText(names)}? The computer picks for them until they join.`;
}

export function commissionerRoute(key: CommissionerKey): { route: string; body?: Record<string, unknown> } {
  switch (key) {
    case "start":
      return { route: "start" };
    case "startAnyway":
      return { route: "start", body: { anyway: true } };
    case "autoAll":
      return { route: "auto-all" };
    case "pause":
      return { route: "pause" };
    case "resume":
      return { route: "resume" };
    case "undo":
      return { route: "undo" };
    case "add30":
      return { route: "add-time", body: { seconds: 30 } };
    case "add60":
      return { route: "add-time", body: { seconds: 60 } };
  }
}

// ------------------------------------------------------------------------------------------------- the lobby choice

export interface DraftChoice {
  type: "auto" | "live";
  /** Only for a live draft: "manual" starts it from the room, "set" at `startAt`. */
  when: DraftWhen;
  seconds: number;
  /** ISO time in UTC, or "" when none is chosen yet. */
  startAt: string;
}

/** What a new league starts with: a live draft that the commissioner starts. */
export const DRAFT_CHOICE_DEFAULT: DraftChoice = { type: "live", when: "manual", seconds: 90, startAt: "" };

/** The pill choices in the order shown: live first, then automatic. */
export function draftTypeChoices(options: Pick<DraftOptions, "types">): { id: "live" | "auto"; label: string }[] {
  const has = (id: string) => options.types.some((t) => t.id === id);
  return [...(has("live") ? [{ id: "live" as const, label: DRAFT_CHOICE_LIVE }] : []), ...(has("auto") ? [{ id: "auto" as const, label: DRAFT_CHOICE_AUTO }] : [])];
}

/** Can this server start a live draft without a time? An older one cannot, so the choice of "when" is not drawn and a time is asked for. */
export function draftSupportsManual(options: Pick<DraftOptions, "whens"> | null | undefined): boolean {
  return Boolean(options?.whens?.some((w) => w.id === "manual"));
}

/** The create form starts here: live when the server offers it, and "when I start it" when it can. */
export function draftChoiceNew(options: Pick<DraftOptions, "types" | "default_seconds" | "whens"> | null | undefined): DraftChoice {
  const seconds = options?.default_seconds ?? DRAFT_CHOICE_DEFAULT.seconds;
  const live = !options || options.types.some((t) => t.id === "live");
  return { type: live ? "live" : "auto", when: draftSupportsManual(options) || !options ? "manual" : "set", seconds, startAt: "" };
}

/** The choice as the server in front of us can take it: an older one has no "when I start it", so a live draft there is at a set time. */
export function draftChoiceEffective(options: Pick<DraftOptions, "types" | "whens"> | null | undefined, choice: DraftChoice): DraftChoice {
  if (!options) return choice;
  const type = choice.type === "live" && !options.types.some((t) => t.id === "live") ? "auto" : choice.type;
  return { ...choice, type, when: draftSupportsManual(options) ? choice.when : "set" };
}

/**
 * The body for the commissioner's choice, for the create call and for the lobby's settings. An automatic draft sends only its type; a live one
 * sends `when` only for "When I start it" (an older server does not know the word, and a set time is the shape it always had).
 */
export type DraftChoiceBody = { type: "auto" } | { type: "live"; when: "manual"; seconds: number } | { type: "live"; seconds: number; start_at: string };

export function draftChoiceBody(choice: DraftChoice): { draft: DraftChoiceBody } {
  if (choice.type === "auto") return { draft: { type: "auto" } };
  if (choice.when === "manual") return { draft: { type: "live", when: "manual", seconds: choice.seconds } };
  return { draft: { type: "live", seconds: choice.seconds, start_at: choice.startAt } };
}

/** What the lobby already says, as the choice the editor starts from. A lobby with no draft in its answer is an automatic one. */
export function draftChoiceStart(plan: DraftPlan | null | undefined, options?: Pick<DraftOptions, "default_seconds"> | null): DraftChoice {
  if (plan && plan.type === "live") return { type: "live", when: plan.when === "manual" || (plan.when === undefined && !plan.start_at) ? "manual" : "set", seconds: plan.seconds, startAt: plan.when === "manual" ? "" : plan.start_at ?? "" };
  return { type: "auto", when: "manual", seconds: options?.default_seconds ?? plan?.seconds ?? DRAFT_CHOICE_DEFAULT.seconds, startAt: "" };
}

/** Has the choice changed from what is saved? (Saving nothing is not offered.) */
export function draftChoiceChanged(choice: DraftChoice, plan: DraftPlan | null | undefined): boolean {
  const saved = draftChoiceStart(plan);
  if (choice.type !== saved.type) return true;
  if (choice.type === "auto") return false;
  if (choice.when !== saved.when) return true;
  return choice.seconds !== saved.seconds || (choice.when === "set" && choice.startAt !== saved.startAt);
}

/** The refusal to show before sending: a draft at a set time needs a time. Everything else (too soon, too far, too late for kickoff) is the server's to say. */
export function draftChoiceProblem(choice: DraftChoice): string {
  if (choice.type === "live" && choice.when === "set" && !choice.startAt) return DRAFT_NEEDS_TIME;
  return "";
}

/** The body for the room's own settings: only what changed (seconds, when, and a time). Empty when nothing did. */
export function draftRoomSettingsBody(choice: DraftChoice, room: Pick<RoomConfig, "seconds" | "when" | "start_at"> | undefined): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (!room) return body;
  const was: DraftWhen = room.when === "manual" ? "manual" : "set";
  if (choice.seconds !== room.seconds) body.seconds = choice.seconds;
  if (choice.when === "manual") {
    if (was !== "manual") body.when = "manual";
  } else if (was === "manual" || choice.startAt !== room.start_at) {
    body.when = "set";
    if (choice.startAt) body.start_at = choice.startAt;
  }
  return body;
}

/** The room's saved choice, for the sheet to start from. */
export function draftChoiceOfRoom(room: Pick<RoomConfig, "seconds" | "when" | "start_at">): DraftChoice {
  return room.when === "manual" ? { type: "live", when: "manual", seconds: room.seconds, startAt: "" } : { type: "live", when: "set", seconds: room.seconds, startAt: room.start_at };
}

/** The room's saved choice as a plan, so the same card can show it. */
export function draftPlanOfRoom(room: RoomConfig): DraftPlan {
  return { type: "live", text: room.text, seconds: room.seconds, start_at: room.start_at, start_text: room.start_text, when: room.when ?? "set", when_text: room.when_text ?? `Starts ${room.start_text}.` };
}

/** The draft card's words: the current choice in plain language. */
export function draftCardLines(plan: DraftPlan | null | undefined): { headline: string; lines: string[] } {
  if (!plan || plan.type !== "live") return { headline: DRAFT_CARD_AUTO, lines: [DRAFT_CHOICE_AUTO_NOTE] };
  const when = plan.when_text ?? (plan.start_text ? `Starts ${plan.start_text}.` : "");
  return { headline: DRAFT_CARD_LIVE, lines: [when, `${pickTimeText(plan.seconds)} a pick.`].filter(Boolean) };
}

export const DRAFT_STARTS_MANUAL = "When the commissioner starts it";
export const DRAFT_TYPE_LIVE_SHORT = "Live";
export const DRAFT_TYPE_AUTO_SHORT = "Automatic";

/** One line of the draft card: glyph, short name, short value, and the longer words for when the row is opened. */
export interface DraftRow {
  key: "type" | "starts" | "per_pick" | "order";
  glyph: SimGlyphName;
  label: string;
  value: string;
  detail: string;
}

/**
 * The draft card as rows: Type, Starts, Per pick, Order. `order` is the short order the caller read from the rules (nothing in a room, where the
 * header already says it). `inRoom` has no rows: the card's own line says the type, the room's header when it starts and the pick clock.
 */
export function draftCardRows(plan: DraftPlan | null | undefined, order?: { value: string; detail: string }, inRoom = false): DraftRow[] {
  if (inRoom) return [];
  const live = Boolean(plan && plan.type === "live");
  const rows: DraftRow[] = [
    { key: "type", glyph: "draft", label: "Type", value: live ? DRAFT_TYPE_LIVE_SHORT : DRAFT_TYPE_AUTO_SHORT, detail: live ? DRAFT_CHOICE_LIVE_NOTE : DRAFT_CHOICE_AUTO_NOTE },
  ];
  if (plan && live) {
    const manual = plan.when === "manual";
    const starts = manual ? DRAFT_STARTS_MANUAL : plan.start_text ?? "";
    if (starts) rows.push({ key: "starts", glyph: "calendar", label: "Starts", value: starts, detail: manual ? (plan.when_text ?? "") : "" });
    rows.push({ key: "per_pick", glyph: "clock", label: "Per pick", value: pickTimeText(plan.seconds), detail: "" });
  }
  if (order?.value) rows.push({ key: "order", glyph: "shuffle", label: "Order", value: order.value, detail: order.detail });
  return rows;
}

/** The create form's one-line draft summary, following the choice: "Live, you start it, 90 seconds a pick". */
export function draftChoiceSummary(choice: DraftChoice, manualAllowed = true): string {
  if (choice.type !== "live") return "Automatic, the computer drafts";
  const when = manualAllowed && choice.when === "manual" ? "you start it" : choice.startAt ? draftStartLocalText(choice.startAt) : "pick a time";
  return `Live, ${when}, ${pickTimeText(choice.seconds)} a pick`;
}

/** What the start button asks before it starts the league, by the kind of draft the league has. */
export function draftStartPrompt(plan: DraftPlan | null | undefined, firstGame?: string): string {
  const tail = firstGame ? ` ${firstGame}` : "";
  if (plan && plan.type === "live") return `Start now? Your league moves to its draft room. New people can only join a team you open later.${tail}`;
  return `Start now? The computer drafts every team right away. New people can only join a team you open later.${tail}`;
}

export interface DayChoice {
  key: string;
  label: string;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** The next days a draft can be set on, in the device's own time zone. */
export function draftDayChoices(nowMs: number, days = 21): DayChoice[] {
  const out: DayChoice[] = [];
  for (let i = 0; i < days; i += 1) {
    const d = new Date(nowMs);
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() + i);
    out.push({ key: dayKey(d), label: i === 0 ? "Today" : i === 1 ? "Tomorrow" : `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}` });
  }
  return out;
}

export interface TimeParts {
  day: string;
  /** 1 to 12. */
  hour: number;
  minute: 0 | 15 | 30 | 45;
  pm: boolean;
}

/** The chosen day and clock time (device time zone) as an ISO time in UTC. Empty when the day is not chosen. */
export function draftStartIso(parts: TimeParts | null): string {
  if (!parts || !/^\d{4}-\d{2}-\d{2}$/.test(parts.day)) return "";
  const [y, m, d] = parts.day.split("-").map(Number);
  const h = (parts.hour % 12) + (parts.pm ? 12 : 0);
  const at = new Date(y, m - 1, d, h, parts.minute, 0, 0);
  if (Number.isNaN(at.getTime())) return "";
  return at.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** The chosen time as the person's own clock reads it: "Sat, Aug 28 at 8:00 PM". */
export function draftStartLocalText(iso: string): string {
  const at = new Date(iso);
  if (!iso || Number.isNaN(at.getTime())) return "";
  const h = at.getHours() % 12 || 12;
  return `${WEEKDAYS[at.getDay()]}, ${MONTHS[at.getMonth()]} ${at.getDate()} at ${h}:${String(at.getMinutes()).padStart(2, "0")} ${at.getHours() < 12 ? "AM" : "PM"}`;
}

/** The parts a saved time starts the pickers from. */
export function draftPartsOf(iso: string): TimeParts | null {
  const at = new Date(iso);
  if (!iso || Number.isNaN(at.getTime())) return null;
  const minute = ([0, 15, 30, 45] as const).reduce((best, m) => (Math.abs(m - at.getMinutes()) < Math.abs(best - at.getMinutes()) ? m : best), 0 as 0 | 15 | 30 | 45);
  return { day: dayKey(at), hour: at.getHours() % 12 || 12, minute, pm: at.getHours() >= 12 };
}

/** The line the lobby and league show for a draft plan: the server's own words (Eastern time), plus the person's local time when it differs. */
export function draftPlanLine(plan: DraftPlan | null | undefined): string {
  if (!plan || plan.type !== "live") return "";
  return plan.text;
}

export function planIsLive(plan: DraftPlan | null | undefined): plan is DraftPlan {
  return Boolean(plan && plan.type === "live");
}

/** Where the draft room lives for a league. */
export function draftRoomPath(leagueId: string): string {
  return `/sim-leagues/${encodeURIComponent(leagueId)}/draft`;
}

/** The options route answered 404 (an older server): hide the choice. Any other failure leaves the lobby as it was too, since the choice cannot be saved. */
export function draftOptionsUsable(options: DraftOptions | null | undefined): options is DraftOptions {
  return Boolean(options && options.ok !== false && Array.isArray(options.types) && options.types.some((t) => t.id === "live"));
}
