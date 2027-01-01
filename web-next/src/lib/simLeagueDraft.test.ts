// @vitest-environment node
import assert from "node:assert/strict";
import { test } from "vitest";

import {
  betterOffset,
  clockOffsetMs,
  clockSecondsLeft,
  commissionerControls,
  commissionerRoute,
  countdownText,
  createDraftFeed,
  createPickGate,
  DRAFT_CHOICE_DEFAULT,
  draftCardLines,
  draftCardRows,
  draftChoiceSummary,
  draftChoiceBody,
  draftChoiceChanged,
  draftChoiceEffective,
  draftChoiceNew,
  draftChoiceOfRoom,
  draftChoiceProblem,
  draftChoiceStart,
  draftPlanOfRoom,
  draftRoomSettingsBody,
  draftStartPrompt,
  draftStartWithoutPrompt,
  draftTypeChoices,
  draftDayChoices,
  draftOptionsUsable,
  draftPartsOf,
  draftReasonMessage,
  draftStartIso,
  draftStartLocalText,
  isOnTheClock,
  letterForRank,
  mergePoll,
  pollDelayMs,
  POLL_LIVE_MS,
  ROOM_READ_MIN_GAP_MS,
  roomPlayer,
  roomRecap,
  roomToDraftState,
  secondsToStart,
  teamLabel,
  teamTag,
  type DraftPickAnswer, type DraftPlan, type DraftRoom, type FeedStatus, type RoomClock, type RoomPick, type RoomPlayer, type RoomTeam,
} from "./simLeagueDraft";

const player = (id: string, pos: "QB" | "RB" | "WR" | "TE" | "K" | "DEF" = "RB", extra: Record<string, unknown> = {}): RoomPlayer => ({ id, name: `Player ${id}`, pos, team: "AAA", projection: 10, ...extra }) as RoomPlayer;
const team = (id: string, extra: Partial<RoomTeam> = {}): RoomTeam => ({ team_id: id, name: `Team ${id}`, is_you: false, is_person: true, is_ai: false, label: null, here: true, auto: false, picks_made: 0, ...extra });
const pick = (n: number, teamId: string, p: RoomPlayer, extra: Partial<RoomPick> = {}): RoomPick => ({ n, round: Math.ceil(n / 3), pick_in_round: ((n - 1) % 3) + 1, team_id: teamId, player: p, auto: false, ...extra });
const clock = (extra: Partial<RoomClock> = {}): RoomClock => ({ pick: 2, round: 1, pick_in_round: 2, team_id: "b", ends_at: 1000, ends_at_iso: null, seconds_left: 30, paused_seconds_left: null, seconds: 60, time_added: false, short_clock: false, ...extra });
const room = (extra: Partial<DraftRoom> = {}): DraftRoom => ({
  ok: true,
  reason: "",
  state: "live",
  seq: 5,
  picks_made: 1,
  picks_total: 6,
  clock: clock(),
  now: 970,
  draft: { seconds: 60, start_at: "2027-08-29T00:00:00Z", start_text: "Saturday", text: "Live", slots: ["RB", "WR"] as never, rounds: 2 },
  teams: [team("a"), team("b", { is_you: true }), team("c", { is_ai: true, is_person: false, label: "AI GM" })],
  order: [{ pick: 1, team_id: "a", name: "Team a" }, { pick: 2, team_id: "b", name: "Team b" }, { pick: 3, team_id: "c", name: "Team c" }],
  picks: [pick(1, "a", player("p1"))],
  you: { team_id: "b", auto: false, on_the_clock: true },
  my_queue: [player("q1")],
  ...extra,
});

test("the clock counts down by SERVER time, so a device that is an hour off still shows the right seconds", () => {
  const device = Date.parse("2027-01-01T10:00:00Z");
  const serverNowS = Math.floor((device - 3_600_000) / 1000); // the server is an hour behind this device
  const offset = clockOffsetMs(serverNowS, device, device + 100);
  const c = clock({ ends_at: serverNowS + 40 });
  assert.equal(clockSecondsLeft(c, "live", offset, device + 100), 40);
  assert.equal(clockSecondsLeft(c, "live", offset, device + 100 + 5000), 35);
  assert.equal(clockSecondsLeft(c, "live", offset, device + 100 + 90_000), 0);
  assert.equal(secondsToStart("2027-01-01T09:05:00Z", offset, device + 100) !== null, true);
});

test("a paused clock keeps its seconds and a finished draft has none", () => {
  const c = clock({ paused_seconds_left: 22, ends_at: null });
  assert.equal(clockSecondsLeft(c, "paused", 0, 123456), 22);
  assert.equal(clockSecondsLeft(c, "complete", 0, 0), null);
  assert.equal(clockSecondsLeft(null, "live", 0, 0), null);
});

test("the quickest answer sets the offset", () => {
  const a = betterOffset(null, { offset: 100, rtt: 400 });
  assert.deepEqual(betterOffset(a, { offset: 900, rtt: 50 }), { offset: 900, rtt: 50 });
  assert.deepEqual(betterOffset(a, { offset: 900, rtt: 900 }), a);
});

test("countdown words", () => {
  assert.equal(countdownText(90061), "1 day 1 hr");
  assert.equal(countdownText(7500), "2 hr 5 min");
  assert.equal(countdownText(65), "01:05");
});

test("the adapter turns the room into the solo draft state: a snake order, who is on the clock, my turns, my roster and queue", () => {
  const r = room({ picks: [pick(1, "a", player("p1")), pick(2, "b", player("p2", "WR"))], picks_made: 2, clock: clock({ pick: 3, team_id: "c", pick_in_round: 3 }) });
  const d = roomToDraftState(r);
  assert.deepEqual(d.order?.map((o) => o.team_id), ["a", "b", "c", "c", "b", "a"]);
  assert.equal(d.pick_no, 3);
  assert.equal(d.status, "in_progress");
  assert.deepEqual(d.on_the_clock, { team_id: "c", name: "Team c", is_you: false });
  assert.deepEqual(d.your_pick_numbers, [5]);
  assert.equal(d.picks_until_you, 2);
  assert.deepEqual(d.your_roster.map((p) => p.id), ["p2"]);
  assert.deepEqual(d.queue, ["q1"]);
  assert.equal(d.total_picks, 6);
  assert.equal(d.teams?.find((t) => t.is_you)?.team_id, "b");
  const done = roomToDraftState(room({ state: "complete", clock: null }));
  assert.equal(done.status, "complete");
  assert.equal(done.on_the_clock, null);
});

test("a room player keeps what the room knows and invents nothing", () => {
  const p = roomPlayer(player("x", "TE", { age: 24, bye_week: 9, status: "out", weeks_out: 3, grade: "B+" }));
  assert.equal(p.age, 24);
  assert.equal(p.bye_week, 9);
  assert.equal(p.status, "out");
  assert.equal(p.out_weeks, 3);
  assert.equal(p.adp, null);
});

test("labels: AI GMs and people on autopick are named, everybody else is not", () => {
  assert.equal(teamTag(team("c", { is_ai: true, label: "AI GM" })), "AI GM");
  assert.equal(teamTag(team("a", { auto: true })), "Autopick");
  assert.equal(teamTag(team("a")), null);
  assert.equal(teamLabel(team("b", { is_you: true })), "Team b (you)");
});

test("on the clock needs a live draft and my own team", () => {
  assert.equal(isOnTheClock(room({ clock: clock({ team_id: "b" }) })), true);
  assert.equal(isOnTheClock(room({ clock: clock({ team_id: "a" }) })), false);
  assert.equal(isOnTheClock(room({ state: "paused", clock: clock({ team_id: "b" }) })), false);
  assert.equal(isOnTheClock(null), false);
});

test("a poll adds only the new picks, and a taken-back pick or a pick of mine asks for the whole room", () => {
  const base = room();
  const added = mergePoll(base, { ok: true, reason: "", state: "live", seq: 6, now: 971, changed: true, picks_from: 1, picks: [pick(2, "c", player("p9"))], my_queue: [], you: { team_id: "b", auto: false }, clock: clock({ pick: 3 }), picks_made: 2 });
  assert.deepEqual(added.room.picks?.map((p) => p.player.id), ["p1", "p9"]);
  assert.equal(added.needRoom, false);
  assert.deepEqual(added.room.my_queue, []);
  const mine = mergePoll(base, { ok: true, reason: "", state: "live", seq: 6, now: 971, changed: true, picks_from: 1, picks: [pick(2, "b", player("p9"))], you: { team_id: "b", auto: false } });
  assert.equal(mine.needRoom, true);
  assert.deepEqual(mine.room.you?.roster?.map((p) => p.id), ["p9"]);
  const undone = mergePoll(room({ picks: [pick(1, "a", player("p1")), pick(2, "c", player("p2"))] }), { ok: true, reason: "", state: "paused", seq: 7, now: 980, changed: true, picks_from: 0, picks: [pick(1, "a", player("p1"))] });
  assert.equal(undone.room.picks?.length, 1);
  assert.equal(undone.needRoom, true);
  const gap = mergePoll(base, { ok: true, reason: "", state: "live", seq: 9, now: 980, changed: true, picks_from: 4, picks: [] });
  assert.equal(gap.needRoom, true);
  const same = mergePoll(base, { ok: true, reason: "", state: "live", seq: 5, now: 972, changed: false, clock: clock() });
  assert.equal(same.needRoom, false);
  assert.equal(same.room.now, 972);
});

test("a computer's own pick needs no whole-room read; the clock picking for a person does, and the counts stay right", () => {
  const poll = (n: number, teamId: string, auto: boolean) => ({ ok: true, reason: "", state: "live" as const, seq: 6, now: 971, changed: true, picks_from: 1, picks: [pick(n, teamId, player("p9"), { auto })], you: { team_id: "b", auto: false } });
  const ai = mergePoll(room(), poll(2, "c", true));
  assert.equal(ai.needRoom, false);
  assert.deepEqual(ai.room.teams?.map((t) => t.picks_made), [1, 0, 1]);
  assert.equal(mergePoll(room(), poll(2, "a", true)).needRoom, true); // it may have switched their autopick on
  assert.equal(mergePoll(room({ teams: [team("a", { auto: true }), team("b", { is_you: true })] }), poll(2, "a", true)).needRoom, false);
  assert.equal(mergePoll(room({ teams: undefined }), poll(2, "a", true)).needRoom, true);
});

test("the list of players is read again once half the page is taken, and not when there is nothing more to show", () => {
  const merged = (total: number) => mergePoll(room({ best: { items: [player("p9"), player("p8")], total, page: 1, page_size: 4 } }), { ok: true, reason: "", state: "live", seq: 6, now: 971, changed: true, picks_from: 1, picks: [pick(2, "c", player("p9"), { auto: true })], you: { team_id: "b", auto: false } });
  assert.equal(merged(40).needRoom, true);
  assert.equal(merged(2).needRoom, false);
});

test("players taken by others leave the best available list at once", () => {
  const base = room({ best: { items: [player("p9"), player("p8")], total: 40, page: 1, page_size: 25 } });
  const merged = mergePoll(base, { ok: true, reason: "", state: "live", seq: 6, now: 971, changed: true, picks_from: 1, picks: [pick(2, "c", player("p9"))], you: { team_id: "b", auto: false } });
  assert.deepEqual(merged.room.best?.items.map((p) => p.id), ["p8"]);
  assert.equal(merged.room.best?.total, 39);
});

test("how long to wait: live every 2 seconds, doubling back-off to 30, a 429 waits at least 15, nothing once the draft is over", () => {
  assert.equal(pollDelayMs({ state: "live", toStart: null, errors: 0 }), 2000);
  assert.equal(pollDelayMs({ state: "paused", toStart: null, errors: 0 }), 4000);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 9].map((errors) => pollDelayMs({ state: "live", toStart: null, errors })), [2000, 4000, 8000, 16000, 30000, 30000, 30000]);
  assert.equal(pollDelayMs({ state: "live", toStart: null, errors: 1, limited: true, retryAfter: 40 }), 40000);
  assert.equal(pollDelayMs({ state: "live", toStart: null, errors: 1, limited: true }), 15000);
  assert.equal(pollDelayMs({ state: "complete", toStart: null, errors: 0 }), null);
  assert.equal(pollDelayMs({ state: "scheduled", toStart: 30, errors: 0 }), 2000);
  assert.equal(pollDelayMs({ state: "scheduled", toStart: 90000, errors: 0 }), 30000);
  const worstCase = 60_000 / (POLL_LIVE_MS * 1.15);
  assert.equal(worstCase + 60_000 / ROOM_READ_MIN_GAP_MS < 120, true, "a live poll plus the fastest room reads stays under 120 reads a minute");
});

function harness(over: Partial<{ visible: boolean }> = {}) {
  const timers = new Map<number, { fn: () => void; at: number }>();
  let id = 0;
  let nowMs = 1_000_000;
  let visible = over.visible ?? true;
  const calls: string[] = [];
  const pending: { resolve: (v: never) => void; reject: (e: unknown) => void; kind: string }[] = [];
  const views: { room: DraftRoom | null; status: FeedStatus }[] = [];
  const feed = createDraftFeed({
    readRoom: () => new Promise((resolve, reject) => { calls.push("room"); pending.push({ resolve: resolve as never, reject, kind: "room" }); }),
    readPoll: (since, have) => new Promise((resolve, reject) => { calls.push(`poll:${since}:${have}`); pending.push({ resolve: resolve as never, reject, kind: "poll" }); }),
    now: () => nowMs,
    setTimer: (fn, ms) => { id += 1; timers.set(id, { fn, at: nowMs + ms }); return id; },
    clearTimer: (h) => { timers.delete(h as number); },
    visible: () => visible,
    random: () => 0,
    onChange: (v) => views.push({ room: v.room, status: v.status }),
  });
  const flush = async () => { for (let i = 0; i < 6; i += 1) await Promise.resolve(); };
  return {
    feed, calls, views, timers,
    answer: async (value: unknown) => { pending.shift()?.resolve(value as never); await flush(); },
    fail: async (error: unknown) => { pending.shift()?.reject(error); await flush(); },
    advance: async (ms: number) => { nowMs += ms; for (const [k, t] of [...timers]) if (t.at <= nowMs) { timers.delete(k); t.fn(); } await flush(); },
    setVisible: (v: boolean) => { visible = v; },
    outstanding: () => pending.length,
  };
}

test("the feed reads the room, then polls one at a time and never piles requests up", async () => {
  const h = harness();
  h.feed.start();
  assert.deepEqual(h.calls, ["room"]);
  h.feed.refresh();
  h.feed.refresh({ room: true });
  assert.equal(h.outstanding(), 1, "a refresh while a read is out does not start a second one");
  await h.answer(room());
  await h.advance(6000);
  assert.equal(h.outstanding() <= 1, true);
  assert.equal(h.feed.snapshot().status.phase, "ready");
});

test("polls carry what the page holds: the seq it saw and how many picks it has", async () => {
  const h = harness();
  h.feed.start();
  await h.answer(room({ seq: 11, picks: [pick(1, "a", player("p1"))] }));
  await h.advance(2100);
  assert.equal(h.calls.at(-1), "poll:11:1");
});

test("a failed read backs off, says the page is behind, and recovers on the next good answer", async () => {
  const h = harness();
  h.feed.start();
  await h.answer(room());
  await h.advance(2100);
  await h.fail(Object.assign(new Error("Network request failed"), { status: 0 }));
  assert.equal(h.feed.snapshot().status.problem, "offline");
  assert.equal(h.feed.snapshot().errors, 1);
  const before = h.calls.length;
  await h.advance(1000);
  assert.equal(h.calls.length, before, "no read before the back-off ends");
  await h.advance(1500);
  assert.equal(h.calls.length, before + 1);
  await h.fail(Object.assign(new Error("x"), { status: 503 }));
  assert.equal(h.feed.snapshot().errors, 2);
  await h.advance(4100);
  await h.answer({ ok: true, reason: "", state: "live", seq: 5, now: 990, changed: false, clock: clock() });
  assert.equal(h.feed.snapshot().errors, 0);
  assert.equal(h.feed.snapshot().status.problem, null);
});

test("a 429 waits at least 15 seconds", async () => {
  const h = harness();
  h.feed.start();
  await h.answer(room());
  await h.advance(2100);
  await h.fail(Object.assign(new Error("Too many tries"), { status: 429 }));
  assert.equal(h.feed.snapshot().status.problem, "limited");
  const n = h.calls.length;
  await h.advance(10_000);
  assert.equal(h.calls.length, n);
  await h.advance(6000);
  assert.equal(h.calls.length, n + 1);
});

test("nothing is read while the page is hidden, and coming back reads at once", async () => {
  const h = harness();
  h.feed.start();
  await h.answer(room());
  h.setVisible(false);
  h.feed.setVisible(false);
  const n = h.calls.length;
  await h.advance(60_000);
  assert.equal(h.calls.length, n);
  h.setVisible(true);
  h.feed.setVisible(true);
  assert.equal(h.calls.length, n + 1);
});

test("a finished draft stops reading", async () => {
  const h = harness();
  h.feed.start();
  await h.answer(room({ state: "complete", clock: null }));
  const n = h.calls.length;
  await h.advance(120_000);
  assert.equal(h.calls.length, n);
});

test("a league without a live draft ends the page there", async () => {
  const h = harness();
  h.feed.start();
  await h.answer({ ok: false, reason: "draft_not_available", message: "This league does not have a live draft." });
  assert.equal(h.feed.snapshot().status.phase, "gone");
  const n = h.calls.length;
  await h.advance(60_000);
  assert.equal(h.calls.length, n);
});

test("a pick goes out once however many times it is tapped, and the same player keeps one command id", async () => {
  const sent: { pid: string; id: string }[] = [];
  let release: (a: DraftPickAnswer) => void = () => {};
  const gate = createPickGate((pid, id) => { sent.push({ pid, id }); return new Promise((r) => { release = r; }); });
  const first = gate.tap("p1");
  const again = await gate.tap("p1");
  const other = await gate.tap("p2");
  assert.deepEqual(again, { kind: "ignored" });
  assert.deepEqual(other, { kind: "ignored" });
  release({ ok: true, reason: "", n: 3 });
  assert.deepEqual(await first, { kind: "picked", duplicate: false });
  assert.equal(sent.length, 1);
});

test("a pick whose answer got lost is not lost: it is tried again with the same command id", async () => {
  const ids: string[] = [];
  let calls = 0;
  const gate = createPickGate(async (_pid, id) => {
    ids.push(id);
    calls += 1;
    if (calls === 1) throw Object.assign(new Error("Network request failed"), { status: 0 });
    return { ok: true, reason: "", duplicate: true };
  });
  const first = await gate.tap("p1");
  assert.equal(first.kind, "unsent");
  assert.equal(gate.unsent(), "p1");
  const second = await gate.tap("p1");
  assert.deepEqual(second, { kind: "picked", duplicate: true });
  assert.equal(ids[0], ids[1]);
  assert.equal(gate.unsent(), null);
});

test("a refused pick shows the server's words and ends its command id", async () => {
  const ids: string[] = [];
  const gate = createPickGate(async (_pid, id) => { ids.push(id); return { ok: false, reason: "player_taken", message: "That player was already drafted." }; });
  assert.deepEqual(await gate.tap("p1"), { kind: "refused", reason: "player_taken", message: "That player was already drafted." });
  await gate.tap("p1");
  assert.notEqual(ids[0], ids[1]);
});

test("a stale pick with no message still gets plain words, never Request failed", async () => {
  const gate = createPickGate(async () => ({ ok: false, reason: "not_your_turn" }));
  const out = await gate.tap("p1");
  assert.equal(out.kind === "refused" && out.message, "It is not your turn to pick.");
  assert.equal(draftReasonMessage("anything_else", "Request failed (409)"), "Could not do that. Try again.");
});

test("a 429 on a pick keeps the id so the same tap can be sent again", async () => {
  const ids: string[] = [];
  let n = 0;
  const gate = createPickGate(async (_p, id) => { ids.push(id); n += 1; if (n === 1) throw Object.assign(new Error("slow down"), { status: 429 }); return { ok: true, reason: "" }; });
  assert.equal((await gate.tap("p1")).kind, "limited");
  assert.equal((await gate.tap("p1")).kind, "picked");
  assert.equal(ids[0], ids[1]);
});

test("only the commissioner is given controls, and the server's word decides which work", () => {
  const live = room({ commissioner: { is_host: true, can: { pause: true, resume: false, undo: false, add_time: true, start_now: false, settings: false } } });
  assert.deepEqual(commissionerControls(live).map((c) => [c.key, c.enabled]), [["pause", true], ["undo", false], ["add30", true], ["add60", true]]);
  const paused = room({ state: "paused", commissioner: { is_host: true, can: { pause: false, resume: true, undo: true, add_time: true, start_now: false, settings: false } } });
  assert.deepEqual(commissionerControls(paused).map((c) => [c.key, c.enabled]), [["resume", true], ["undo", true], ["add30", true], ["add60", true]]);
  const before = room({ state: "scheduled", commissioner: { is_host: true, can: { pause: false, resume: false, undo: false, add_time: false, start_now: true, settings: true } } });
  assert.deepEqual(commissionerControls(before).map((c) => c.key), ["start"]);
  const withAuto = room({ state: "scheduled", commissioner: { is_host: true, can: { pause: false, resume: false, undo: false, add_time: false, start_now: true, settings: true, auto_all: true } } });
  assert.deepEqual(commissionerControls(withAuto).map((c) => [c.key, c.label, c.enabled]), [["start", "Start now", true], ["autoAll", "Let the computer draft for everyone", true]]);
  const member = room({ commissioner: { is_host: false, can: { pause: false, resume: false, undo: false, add_time: false, start_now: false, settings: false } } });
  assert.deepEqual(commissionerControls(member), []);
  assert.deepEqual(commissionerControls(room({ commissioner: undefined })), []);
  assert.deepEqual(commissionerRoute("add60"), { route: "add-time", body: { seconds: 60 } });
  assert.deepEqual(commissionerRoute("start"), { route: "start" });
  assert.deepEqual(commissionerRoute("startAnyway"), { route: "start", body: { anyway: true } });
  assert.deepEqual(commissionerRoute("autoAll"), { route: "auto-all" });
});

test("before starting without people, the commissioner is asked in plain words, naming them", () => {
  assert.equal(draftStartWithoutPrompt(["Sam"]), "Start without Sam? The computer picks for them until they join.");
  assert.equal(draftStartWithoutPrompt(["Sam", "Jo"]), "Start without Sam and Jo? The computer picks for them until they join.");
  assert.equal(draftStartWithoutPrompt(["Sam", "Jo", "Al"]), "Start without Sam, Jo and Al? The computer picks for them until they join.");
});

const MANUAL_OPTIONS = { ok: true, reason: "", types: [{ id: "live" as const, text: "l" }, { id: "auto" as const, text: "a" }], default_type: "live" as const, whens: [{ id: "manual" as const, text: "m" }, { id: "set" as const, text: "s" }], default_when: "manual" as const, seconds: [], default_seconds: 90 };
const OLD_OPTIONS = { ok: true, reason: "", types: [{ id: "auto" as const, text: "a" }, { id: "live" as const, text: "l" }], default_type: "auto" as const, seconds: [], default_seconds: 90 };

test("the lobby choice: live and 'when I start it' is the default, an automatic draft sends only its type, a set time is sent in UTC", () => {
  assert.deepEqual(DRAFT_CHOICE_DEFAULT, { type: "live", when: "manual", seconds: 90, startAt: "" });
  assert.deepEqual(draftChoiceNew(MANUAL_OPTIONS), { type: "live", when: "manual", seconds: 90, startAt: "" });
  assert.deepEqual(draftChoiceNew(OLD_OPTIONS), { type: "live", when: "set", seconds: 90, startAt: "" });  // an older server cannot start one without a time
  assert.deepEqual(draftTypeChoices(OLD_OPTIONS).map((t) => t.id), ["live", "auto"]);  // live is listed first whatever order the server sent
  assert.deepEqual(draftChoiceBody({ type: "auto", when: "manual", seconds: 90, startAt: "" }), { draft: { type: "auto" } });
  assert.deepEqual(draftChoiceBody({ type: "live", when: "manual", seconds: 60, startAt: "" }), { draft: { type: "live", when: "manual", seconds: 60 } });
  assert.deepEqual(draftChoiceBody({ type: "live", when: "set", seconds: 60, startAt: "2027-08-29T00:00:00Z" }), { draft: { type: "live", seconds: 60, start_at: "2027-08-29T00:00:00Z" } });
  assert.equal(draftChoiceProblem({ type: "live", when: "set", seconds: 60, startAt: "" }), "Pick a day and time for the draft.");
  assert.equal(draftChoiceProblem({ type: "live", when: "manual", seconds: 60, startAt: "" }), "");  // no time is asked for
  assert.equal(draftChoiceProblem({ type: "auto", when: "manual", seconds: 60, startAt: "" }), "");
  assert.deepEqual(draftChoiceEffective(OLD_OPTIONS, DRAFT_CHOICE_DEFAULT), { type: "live", when: "set", seconds: 90, startAt: "" });
  assert.deepEqual(draftChoiceEffective(MANUAL_OPTIONS, DRAFT_CHOICE_DEFAULT), DRAFT_CHOICE_DEFAULT);
  const plan: DraftPlan = { type: "live", text: "x", seconds: 60, start_at: "2027-08-29T00:00:00Z", start_text: "y", when: "set" };
  assert.deepEqual(draftChoiceStart(plan), { type: "live", when: "set", seconds: 60, startAt: "2027-08-29T00:00:00Z" });
  assert.equal(draftChoiceChanged({ type: "live", when: "set", seconds: 60, startAt: "2027-08-29T00:00:00Z" }, plan), false);
  assert.equal(draftChoiceChanged({ type: "live", when: "set", seconds: 90, startAt: "2027-08-29T00:00:00Z" }, plan), true);
  assert.equal(draftChoiceChanged({ type: "live", when: "manual", seconds: 60, startAt: "" }, plan), true);
  assert.equal(draftChoiceChanged({ type: "auto", when: "manual", seconds: 90, startAt: "" }, null), false);  // no plan from the server: it is the automatic draft
  assert.equal(draftChoiceChanged({ type: "auto", when: "manual", seconds: 90, startAt: "" }, plan), true);
  const manual: DraftPlan = { type: "live", text: "x", seconds: 60, start_at: null, start_text: null, when: "manual" };
  assert.deepEqual(draftChoiceStart(manual), { type: "live", when: "manual", seconds: 60, startAt: "" });
  assert.equal(draftChoiceChanged({ type: "live", when: "manual", seconds: 60, startAt: "" }, manual), false);
});

test("the draft card says the current choice in plain words, for each kind", () => {
  assert.deepEqual(draftCardLines(null), { headline: "Automatic draft", lines: ["The computer drafts every team for you in seconds when the league starts."] });
  assert.deepEqual(draftCardLines({ type: "auto", text: "t", seconds: 90, start_at: null, start_text: null, when: null }), draftCardLines(null));
  assert.deepEqual(draftCardLines({ type: "live", text: "t", seconds: 60, start_at: null, start_text: null, when: "manual", when_text: "Starts when the commissioner starts it." }),
    { headline: "Live draft", lines: ["Starts when the commissioner starts it.", "60 seconds a pick."] });
  assert.deepEqual(draftCardLines({ type: "live", text: "t", seconds: 90, start_at: "2027-08-29T00:00:00Z", start_text: "Saturday, Aug 28 at 8:00 PM ET" }),
    { headline: "Live draft", lines: ["Starts Saturday, Aug 28 at 8:00 PM ET.", "90 seconds a pick."] });  // an older server sends no when_text
  assert.match(draftStartPrompt(null), /computer drafts every team right away/);
  assert.match(draftStartPrompt({ type: "live", text: "t", seconds: 90, start_at: null, start_text: null }), /draft room/);
  assert.doesNotMatch(draftStartPrompt({ type: "live", text: "t", seconds: 90, start_at: null, start_text: null }), /by itself/);
});

test("the room's own choice: only what changed is sent, and a switch to a set time needs one", () => {
  const set = { seconds: 60, when: "set" as const, start_at: "2027-08-29T00:00:00Z" };
  const manual = { seconds: 60, when: "manual" as const, start_at: "2027-08-29T00:00:00Z" };
  assert.deepEqual(draftRoomSettingsBody(draftChoiceOfRoom(set), set), {});
  assert.deepEqual(draftRoomSettingsBody({ ...draftChoiceOfRoom(set), seconds: 30 }, set), { seconds: 30 });
  assert.deepEqual(draftRoomSettingsBody({ ...draftChoiceOfRoom(set), when: "manual", startAt: "" }, set), { when: "manual" });
  assert.deepEqual(draftRoomSettingsBody(draftChoiceOfRoom(manual), manual), {});
  assert.deepEqual(draftRoomSettingsBody({ type: "live", when: "set", seconds: 60, startAt: "2027-08-30T00:00:00Z" }, manual), { when: "set", start_at: "2027-08-30T00:00:00Z" });
  assert.deepEqual(draftRoomSettingsBody({ type: "live", when: "set", seconds: 60, startAt: "2027-08-30T00:00:00Z" }, set), { when: "set", start_at: "2027-08-30T00:00:00Z" });
  assert.equal(draftPlanOfRoom({ ...manual, start_text: "Sat", text: "t", when_text: "Starts when the commissioner starts it. If nobody does, it starts by itself Sat." }).when, "manual");
});

test("the day and time pickers give the same moment back", () => {
  const days = draftDayChoices(Date.parse("2027-08-20T15:00:00Z"), 3);
  assert.equal(days.length, 3);
  assert.equal(days[0].label, "Today");
  const iso = draftStartIso({ day: days[2].key, hour: 8, minute: 30, pm: true });
  assert.match(iso, /^\d{4}-\d{2}-\d{2}T\d{2}:30:00Z$|^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00Z$/);
  const parts = draftPartsOf(iso);
  assert.deepEqual(parts, { day: days[2].key, hour: 8, minute: 30, pm: true });
  assert.match(draftStartLocalText(iso), /at 8:30 PM$/);
  assert.equal(draftStartIso(null), "");
  assert.equal(draftStartIso({ day: "", hour: 8, minute: 0, pm: false }), "");
  assert.equal(draftStartIso({ day: days[0].key, hour: 12, minute: 0, pm: false }).length > 0, true);
});

test("the options route answering with a live choice shows it, anything else hides it", () => {
  assert.equal(draftOptionsUsable(null), false);
  assert.equal(draftOptionsUsable({ ok: true, reason: "", types: [{ id: "auto", text: "a" }], default_type: "auto", seconds: [], default_seconds: 90 }), false);
  assert.equal(draftOptionsUsable({ ok: true, reason: "", types: [{ id: "auto", text: "a" }, { id: "live", text: "l" }], default_type: "auto", seconds: [], default_seconds: 90 }), true);
});

test("the recap ranks teams by their starters' public projection and names a best pick and a reach", () => {
  const r = room({
    state: "complete",
    clock: null,
    picks: [
      pick(1, "a", player("a1", "RB", { projection: 15 }), { value_over_adp: 5 }),
      pick(2, "b", player("b1", "RB", { projection: 20 }), { value_over_adp: -4 }),
      pick(3, "c", player("c1", "RB", { projection: 5 }), { value_over_adp: 1 }),
      pick(4, "c", player("c2", "WR", { projection: 9 }), { value_over_adp: 2 }),
      pick(5, "b", player("b2", "WR", { projection: 12 }), { value_over_adp: 3 }),
      pick(6, "a", player("a2", "WR", { projection: 8 }), { value_over_adp: -1 }),
    ],
  });
  const recap = roomRecap(r);
  assert.deepEqual(recap.teams.map((t) => t.team_id), ["b", "a", "c"]);
  assert.equal(recap.teams[0].starter_projection, 32);
  assert.equal(recap.your_team?.team_id, "b");
  assert.equal((recap.your_team?.best_pick as { player: { id: string } }).player.id, "b2");
  assert.equal((recap.your_team?.worst_pick as { player: { id: string } }).player.id, "b1");
  assert.equal(letterForRank(0, 12), "A+");
  assert.equal(letterForRank(11, 12), "D-");
});

test("the draft card as rows: type, start, pick clock and order, and only the type inside the room", () => {
  const manual = { type: "live" as const, text: "t", seconds: 90, start_at: null, start_text: null, when: "manual" as const, when_text: "Starts when the commissioner starts it." };
  const rows = draftCardRows(manual, { value: "Drawn by lot", detail: "Drawn by lot when the league starts" });
  assert.deepEqual(rows.map((r) => [r.key, r.label, r.value]), [["type", "Type", "Live"], ["starts", "Starts", "When the commissioner starts it"], ["per_pick", "Per pick", "90 seconds"], ["order", "Order", "Drawn by lot"]]);
  assert.deepEqual(rows.map((r) => r.glyph), ["draft", "calendar", "clock", "shuffle"]);
  const set = { ...manual, when: "set" as const, start_at: "2027-01-04T14:00:00Z", start_text: "Monday, Jan 4 at 9:00 AM ET", seconds: 60 };
  assert.deepEqual(draftCardRows(set).map((r) => [r.key, r.value]), [["type", "Live"], ["starts", "Monday, Jan 4 at 9:00 AM ET"], ["per_pick", "60 seconds"]]);
  assert.deepEqual(draftCardRows(set, { value: "Drawn by lot", detail: "" }, true), []);  // the card's line says the type, the room's header the rest
  assert.deepEqual(draftCardRows(null, { value: "Drawn by lot", detail: "" }).map((r) => [r.key, r.value]), [["type", "Automatic"], ["order", "Drawn by lot"]]);
  assert.equal(draftCardRows(null)[0].detail, "The computer drafts every team for you in seconds when the league starts.");
});

test("the create form's draft summary follows the choice", () => {
  assert.equal(draftChoiceSummary({ type: "live", when: "manual", seconds: 90, startAt: "" }), "Live, you start it, 90 seconds a pick");
  assert.equal(draftChoiceSummary({ type: "live", when: "set", seconds: 60, startAt: "" }), "Live, pick a time, 60 seconds a pick");
  assert.match(draftChoiceSummary({ type: "live", when: "set", seconds: 60, startAt: "2027-01-04T14:00:00Z" }), /^Live, \w{3}, \w{3} \d+ at \d+:\d{2} [AP]M, 60 seconds a pick$/);
  assert.equal(draftChoiceSummary({ type: "live", when: "manual", seconds: 60, startAt: "" }, false), "Live, pick a time, 60 seconds a pick");  // a server without "when I start it"
  assert.equal(draftChoiceSummary({ type: "auto", when: "manual", seconds: 90, startAt: "" }), "Automatic, the computer drafts");
});

test("the start prompt does not say nobody else can join: a team the commissioner opens later can be taken", () => {
  assert.doesNotMatch(draftStartPrompt(null), /nobody else can join/);
  assert.match(draftStartPrompt(null), /join a team you open later/);
  assert.match(draftStartPrompt({ type: "live", text: "t", seconds: 90, start_at: null, start_text: null }), /join a team you open later/);
});
