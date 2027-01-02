// @vitest-environment node
import assert from "node:assert/strict";
import { describe, it } from "vitest";

import {
  CHAT_MAX_CHARS,
  CHAT_POLL_FAILED,
  actionDestructive,
  actionLabel,
  announceText,
  arrivedFromOthers,
  authorLine,
  blockedLine,
  canSendText,
  chatAbsent,
  chatGone,
  chatReduce,
  chatRows,
  createChatController,
  countText,
  dayKey,
  dayLabel,
  dropIds,
  dropTeam,
  entryLine,
  initialChat,
  isUnder13,
  ageAsked,
  isRateReason,
  mergeMessages,
  messageActions,
  needsTerms,
  newPending,
  personActions,
  personPlace,
  pollDelay,
  pollNotice,
  previewLine,
  profilePath,
  readPoint,
  reasonText,
  sendOutcome,
  sendsOnKey,
  shouldPoll,
  timeLabel,
  unreadBadge,
  type ChatDeps,
  type ChatMessage,
  type ChatReadResponse,
  type ChatSendResponse,
  type ChatState,
} from "./simChat.ts";
import { createCommandIds } from "./simLeagues.ts";

const TZ = { timeZone: "America/Chicago", locale: "en-US" };
const msg = (id: number, over: Partial<ChatMessage> = {}): ChatMessage => ({
  id,
  deleted: false,
  text: `text ${id}`,
  at: "2027-01-05T23:00:00Z",
  you: false,
  from: { team_id: "t1", team_name: "Harbor Foxes" },
  ...over,
});
const at = (min: number, day = "2027-01-05") => new Date(Date.parse(`${day}T23:00:00Z`) + min * 60000).toISOString();
const NOW = Date.parse("2027-01-06T01:00:00Z");

describe("unread badge", () => {
  it("shows the count, nothing at zero, and 99+ above 99", () => {
    assert.equal(unreadBadge(0), null);
    assert.equal(unreadBadge(undefined), null);
    assert.equal(unreadBadge(3), "3");
    assert.equal(unreadBadge(99), "99");
    assert.equal(unreadBadge(99, true), "99+");
    assert.equal(unreadBadge(150), "99+");
    assert.equal(unreadBadge(-4), null);
  });
});

describe("league card", () => {
  it("previews the newest message in one line and skips deleted ones", () => {
    assert.equal(previewLine([msg(1), msg(2, { from: { team_id: "t2", team_name: "Pike Street Owls" }, text: "Anyone want a running back?" })]), "Pike Street Owls: Anyone want a running back?");
    assert.equal(previewLine([msg(1), msg(2, { deleted: true, text: undefined })]), "Harbor Foxes: text 1");
    assert.equal(previewLine([msg(3, { you: true, text: "hi" })]), "You: hi");
    assert.equal(previewLine([]), null);
    assert.equal(previewLine(null), null);
  });
  it("says what it can without messages", () => {
    assert.equal(entryLine({ ok: true, messages: [] }), "No messages yet. Say hi.");
    assert.equal(entryLine({ ok: false, reason: "terms_needed" }), "Chat with your league.");
    assert.equal(entryLine({ ok: true, off: true, messages: [] }), "Chat is off");
    assert.equal(entryLine(null), "Chat with your league.");
  });
  it("treats a missing birth date like the terms step, and under 13 as its own calm answer", () => {
    assert.equal(needsTerms("age_needed"), true);
    assert.equal(isUnder13({ reason: "under_13" }), true);
    assert.equal(isUnder13({ reason: "chat_off" }), false);
    assert.equal(ageAsked(undefined), true);
    assert.equal(ageAsked({ status: "needed" }), true);
    assert.equal(ageAsked({ status: "ok" }), false);
    assert.equal(ageAsked({ status: "under_13" }), false);
    assert.equal(sendOutcome({ ok: false, reason: "under_13", message: "Thanks for telling us." }).kind, "closed");
    assert.equal(sendOutcome({ ok: false, reason: "age_needed" }).kind, "terms");
  });
  it("tells terms, absent and gone answers apart", () => {
    assert.equal(needsTerms("terms_needed"), true);
    assert.equal(needsTerms("terms_changed"), true);
    assert.equal(needsTerms("chat_off"), false);
    assert.equal(chatAbsent({ ok: false, reason: "chat_not_available" }), true);
    assert.equal(chatAbsent({ ok: false, reason: "chat_unavailable" }), true);
    assert.equal(chatAbsent({ ok: true }), false);
    assert.equal(chatGone({ ok: false, reason: "league_not_found" }), true);
    assert.equal(chatGone({ ok: true }), false);
  });
});

describe("merging", () => {
  it("merges by id, oldest first, a repeat replaces", () => {
    const out = mergeMessages([msg(3), msg(1)], [msg(2), msg(3, { text: "changed" })]);
    assert.deepEqual(out.map((m) => m.id), [1, 2, 3]);
    assert.equal(out[2]!.text, "changed");
  });
  it("picks up a late message with a lower id", () => {
    const out = mergeMessages([msg(5), msg(7)], [msg(6)], [msg(7)]);
    assert.deepEqual(out.map((m) => m.id), [5, 6, 7]);
  });
  it("never shows a deleted message", () => {
    assert.deepEqual(mergeMessages([], [msg(1, { deleted: true })]).length, 0);
  });
  it("drops every id in gone", () => {
    assert.deepEqual(dropIds([msg(1), msg(2), msg(3)], [1, 3]).map((m) => m.id), [2]);
    assert.deepEqual(dropIds([msg(1)], null).map((m) => m.id), [1]);
  });
  it("drops a team but never your own", () => {
    const list = [msg(1), msg(2, { you: true }), msg(3, { from: { team_id: "t2", team_name: "Other" } })];
    assert.deepEqual(dropTeam(list, "t1").map((m) => m.id), [2, 3]);
    assert.deepEqual(dropTeam(list, null).length, 3);
  });
});

describe("the store", () => {
  const first = (messages: ChatMessage[], over = {}): ChatState => chatReduce(initialChat(), { type: "first", res: { ok: true, messages, latest: messages.at(-1)?.id ?? 0, can_send: true, has_more: true, next_before: 10, unread: 2, ...over } });
  it("takes the first page", () => {
    const s = first([msg(10), msg(11)]);
    assert.equal(s.loaded, true);
    assert.equal(s.latest, 11);
    assert.equal(s.canSend, true);
    assert.equal(s.nextBefore, 10);
    assert.equal(s.unread, 2);
  });
  it("puts an older page before and moves the cursor", () => {
    const s = chatReduce(first([msg(10), msg(11)]), { type: "older", res: { ok: true, messages: [msg(8), msg(9)], has_more: false, next_before: null } });
    assert.deepEqual(s.messages.map((m) => m.id), [8, 9, 10, 11]);
    assert.equal(s.hasMore, false);
    assert.equal(s.nextBefore, null);
    assert.equal(s.latest, 11);
  });
  it("a poll adds new messages, removes gone ids and takes late lower ids from recent", () => {
    const s0 = first([msg(10), msg(12)]);
    const s1 = chatReduce(s0, { type: "poll", res: { ok: true, messages: [msg(13)], recent: [msg(11), msg(12)], gone: [10], latest: 13 } });
    assert.deepEqual(s1.messages.map((m) => m.id), [11, 12, 13]);
    assert.equal(s1.latest, 13);
    assert.equal(s1.quiet, 0);
    assert.equal(s1.polls, 1);
  });
  it("counts every poll, so the next one is scheduled even when the quiet count stays at zero", () => {
    let s = first([msg(1)]);
    s = chatReduce(s, { type: "poll", res: { ok: true, messages: [msg(2)], recent: [], gone: [], latest: 2 } });
    const again = chatReduce(s, { type: "poll", res: { ok: true, messages: [msg(3)], recent: [], gone: [], latest: 3 } });
    assert.equal(s.quiet, 0);
    assert.equal(again.quiet, 0);
    assert.equal(again.polls, s.polls + 1);
    assert.equal(chatReduce(again, { type: "pollFailed" }).polls, again.polls + 1);
  });
  it("counts quiet polls and a failure does not lose messages", () => {
    let s = first([msg(1)]);
    s = chatReduce(s, { type: "poll", res: { ok: true, unchanged: true, messages: [], recent: [msg(1)], gone: [], latest: 1 } });
    assert.equal(s.quiet, 1);
    s = chatReduce(s, { type: "pollFailed" });
    s = chatReduce(s, { type: "pollFailed" });
    assert.equal(s.failures, 2);
    assert.equal(s.messages.length, 1);
    s = chatReduce(s, { type: "poll", res: { ok: true, unchanged: true, messages: [], recent: [msg(1)], gone: [], latest: 1 } });
    assert.equal(s.failures, 0);
  });
  it("an unchanged poll keeps the same list object", () => {
    const s = first([msg(1), msg(2)]);
    const next = chatReduce(s, { type: "poll", res: { ok: true, unchanged: true, messages: [], recent: [s.messages[0]!, s.messages[1]!], gone: [], latest: 2 } });
    assert.equal(next.messages, s.messages);
  });
  it("a removal counts as something happening", () => {
    const s = first([msg(1), msg(2)]);
    const next = chatReduce({ ...s, quiet: 5 }, { type: "poll", res: { ok: true, messages: [], recent: [], gone: [2], latest: 2 } });
    assert.equal(next.quiet, 0);
    assert.deepEqual(next.messages.map((m) => m.id), [1]);
  });
  it("a sent message replaces its pending one and does not move the read cursor", () => {
    let s = first([msg(1)]);
    s = chatReduce(s, { type: "addPending", pending: newPending("hello", "c-12345678", at(0)) });
    assert.equal(s.pending.length, 1);
    s = chatReduce(s, { type: "sent", key: "c-12345678", message: msg(9, { you: true, text: "hello" }) });
    assert.equal(s.pending.length, 0);
    assert.deepEqual(s.messages.map((m) => m.id), [1, 9]);
    assert.equal(s.latest, 1);
  });
  it("a later poll that returns the same message does not double it", () => {
    let s = first([msg(1)]);
    s = chatReduce(s, { type: "sent", key: "k", message: msg(2, { you: true }) });
    s = chatReduce(s, { type: "poll", res: { ok: true, messages: [msg(2, { you: true })], recent: [], gone: [], latest: 2 } });
    assert.deepEqual(s.messages.map((m) => m.id), [1, 2]);
  });
  it("a failed pending message stays with its command id until it is removed", () => {
    let s = first([]);
    s = chatReduce(s, { type: "addPending", pending: newPending("x", "c-aaaaaaaa", at(0)) });
    s = chatReduce(s, { type: "pendingState", key: "c-aaaaaaaa", state: "failed" });
    assert.equal(s.pending[0]!.state, "failed");
    assert.equal(s.pending[0]!.command_id, "c-aaaaaaaa");
    s = chatReduce(s, { type: "pendingState", key: "c-aaaaaaaa", state: "sending" });
    assert.equal(s.pending[0]!.state, "sending");
    s = chatReduce(s, { type: "removePending", key: "c-aaaaaaaa" });
    assert.equal(s.pending.length, 0);
  });
  it("removes one message or a whole team at once", () => {
    const s = first([msg(1), msg(2, { from: { team_id: "t2", team_name: "B" } }), msg(3)]);
    assert.deepEqual(chatReduce(s, { type: "removeId", id: 2 }).messages.map((m) => m.id), [1, 3]);
    assert.deepEqual(chatReduce(s, { type: "removeTeam", teamId: "t1" }).messages.map((m) => m.id), [2]);
  });
  it("chat off clears the screen; muted stops sending", () => {
    const s = first([msg(1)]);
    assert.equal(chatReduce(s, { type: "setOff", off: true }).messages.length, 0);
    const m = chatReduce(s, { type: "setMuted", muted: true });
    assert.equal(m.canSend, false);
    assert.equal(m.muted, true);
  });
  it("reads can and cannot send and the limit from the answer", () => {
    const s = chatReduce(initialChat(), { type: "first", res: { ok: true, messages: [], can_send: false, muted: true, max_chars: 280 } });
    assert.equal(s.canSend, false);
    assert.equal(s.muted, true);
    assert.equal(s.maxChars, 280);
  });
});

describe("time", () => {
  it("makes day keys in the viewer's own time", () => {
    // 02:30 UTC on the 6th is still the 5th in Chicago.
    assert.equal(dayKey("2027-01-06T02:30:00Z", TZ), "2027-01-05");
    assert.equal(dayKey("2027-01-06T02:30:00Z", { timeZone: "Asia/Tokyo" }), "2027-01-06");
  });
  it("labels today, yesterday, a weekday, then a date", () => {
    assert.equal(dayLabel("2027-01-06T01:00:00Z", NOW, TZ), "Today");
    assert.equal(dayLabel("2027-01-04T20:00:00Z", NOW, TZ), "Yesterday");
    assert.equal(dayLabel("2027-01-01T20:00:00Z", NOW, TZ), "Friday");
    assert.equal(dayLabel("2026-12-20T20:00:00Z", NOW, TZ), "Dec 20, 2026");
    assert.equal(dayLabel("2027-01-05T20:00:00Z", Date.parse("2027-03-01T18:00:00Z"), TZ), "Jan 5");
  });
  it("shows the time of day", () => {
    assert.equal(timeLabel("2027-01-05T23:02:00Z", TZ), "5:02 PM");
  });
});

describe("rows", () => {
  it("adds one separator per day and groups a run within five minutes", () => {
    const list = [msg(1, { at: at(0) }), msg(2, { at: at(3) }), msg(3, { at: at(9) }), msg(4, { at: at(10), from: { team_id: "t2", team_name: "Owls" } }), msg(5, { at: at(11, "2027-01-06") })];
    const rows = chatRows(list, [], NOW + 90 * 60000, TZ);
    const kinds = rows.map((r) => r.kind + (r.kind === "message" ? `:${r.message.id}:${r.head ? "H" : "-"}${r.tail ? "T" : "-"}` : ""));
    assert.deepEqual(kinds, ["day", "message:1:H-", "message:2:-T", "message:3:HT", "message:4:HT", "day", "message:5:HT"]);
  });
  it("your own messages group by you, not by team", () => {
    const rows = chatRows([msg(1, { you: true, at: at(0) }), msg(2, { you: true, at: at(1) })], [], NOW, TZ);
    const m = rows.filter((r) => r.kind === "message");
    assert.deepEqual(m.map((r) => (r.kind === "message" ? [r.mine, r.head] : [])), [[true, true], [true, false]]);
  });
  it("a person after someone else starts a new run, and a gap of exactly five minutes does too", () => {
    const rows = chatRows([msg(1, { at: at(0) }), msg(2, { at: at(5) })], [], NOW, TZ);
    assert.equal(rows.filter((r) => r.kind === "message" && r.head).length, 2);
  });
  it("shows a time only on the newest message and before a long quiet spell or a new day", () => {
    const rows = chatRows([msg(1, { at: at(0) }), msg(2, { you: true, at: at(1) }), msg(3, { at: at(16) }), msg(4, { you: true, at: at(17) })], [], NOW, TZ);
    assert.deepEqual(rows.flatMap((r) => (r.kind === "message" ? [r.stamp] : [])), [false, true, false, true]);
  });
  it("a tap on a person offers their profile first, then block, and never this message's own actions", () => {
    const from = { team_id: "2", team_name: "Test Team", public_id: "pub1" };
    assert.deepEqual(personActions(msg(1, { from }), { commissioner: false }), ["profile", "block"]);
    assert.deepEqual(personActions(msg(1, { from }), { commissioner: true, muted: new Set(["2"]) }), ["profile", "unmute", "block"]);
    assert.deepEqual(personActions(msg(1, { from: { ...from, public_id: undefined } }), { commissioner: false }), ["block"]);
  });
  it("says where the person stands in this league", () => {
    const m = msg(1, { from: { team_id: "2", team_name: "Test Team" } });
    assert.equal(personPlace(m, [{ team_id: "2", rank: 2, wins: 3, losses: 1, ties: 0 }]), "2nd place, 3-1");
    assert.equal(personPlace(m, [{ team_id: "2", rank: 1, wins: 0, losses: 0, ties: 0 }]), "No games played yet");
    assert.equal(personPlace(m, null), "");
  });
  it("pending messages come last", () => {
    const p = newPending("hello", "c-00000001", at(20));
    const rows = chatRows([msg(1, { at: at(0) })], [p], NOW, TZ);
    assert.equal(rows.at(-1)!.kind, "pending");
  });
  it("skips deleted messages", () => {
    assert.equal(chatRows([msg(1, { deleted: true })], [], NOW, TZ).length, 0);
  });
  it("labels the time in the viewer's zone", () => {
    const rows = chatRows([msg(1, { at: "2027-01-05T23:02:00Z" })], [], NOW, TZ);
    const m = rows.find((r) => r.kind === "message");
    assert.equal(m && m.kind === "message" ? m.time : "", "5:02 PM");
  });
});

describe("polling", () => {
  it("is 5 seconds, then 15, then 30 as nothing happens", () => {
    assert.equal(pollDelay(0), 5000);
    assert.equal(pollDelay(5), 5000);
    assert.equal(pollDelay(6), 15000);
    assert.equal(pollDelay(11), 15000);
    assert.equal(pollDelay(12), 30000);
    assert.equal(pollDelay(500), 30000);
  });
  it("only polls a visible, focused page", () => {
    assert.equal(shouldPoll(true, true), true);
    assert.equal(shouldPoll(false, true), false);
    assert.equal(shouldPoll(true, false), false);
    assert.equal(shouldPoll(true, true, true), false);
  });
  it("says so quietly after a few failures", () => {
    assert.equal(pollNotice(2), null);
    assert.equal(pollNotice(3), CHAT_POLL_FAILED);
  });
  it("finds arrivals from others and says them once", () => {
    const before = [msg(1)];
    const after = [msg(1), msg(2), msg(3, { you: true })];
    assert.deepEqual(arrivedFromOthers(before, after).map((m) => m.id), [2]);
    assert.equal(announceText([]), "");
    assert.equal(announceText([msg(2)]), "New message from Harbor Foxes: text 2");
    assert.equal(announceText([msg(2), msg(4)]), "2 new messages");
  });
});

describe("reading position", () => {
  it("marks only what was on screen, and only forward", () => {
    assert.equal(readPoint([4, 5, 6], 3), 6);
    assert.equal(readPoint([4, 5], 5), null);
    assert.equal(readPoint([], 3), null);
    assert.equal(readPoint([2], 9), null);
  });
});

describe("sending", () => {
  it("shows the count only near the limit", () => {
    assert.equal(countText(0), null);
    assert.equal(countText(239), null);
    assert.equal(countText(240), "240 / 300");
    assert.equal(countText(301), "301 / 300");
  });
  it("needs text and at most the limit", () => {
    assert.equal(canSendText(""), false);
    assert.equal(canSendText("   "), false);
    assert.equal(canSendText("hi"), true);
    assert.equal(canSendText("a".repeat(CHAT_MAX_CHARS)), true);
    assert.equal(canSendText("a".repeat(CHAT_MAX_CHARS + 1)), false);
  });
  it("sends on Return, not Shift+Return, not while composing", () => {
    assert.equal(sendsOnKey({ key: "Enter" }), true);
    assert.equal(sendsOnKey({ key: "Enter", shiftKey: true }), false);
    assert.equal(sendsOnKey({ key: "Enter", isComposing: true }), false);
    assert.equal(sendsOnKey({ key: "a" }), false);
  });
  it("reads the answers", () => {
    const sent = sendOutcome({ ok: true, reason: "", message: msg(4, { you: true }) });
    assert.equal(sent.kind, "sent");
    const dup = sendOutcome({ ok: true, reason: "", message: msg(4, { you: true }), duplicate: true });
    assert.equal(dup.kind === "sent" && dup.duplicate, true);
    const refused = sendOutcome({ ok: false, reason: "no_links", message: "Links can't be sent in chat." });
    assert.deepEqual(refused, { kind: "refused", reason: "Links can't be sent in chat.", calm: false, code: "no_links" });
    const slow = sendOutcome({ ok: false, reason: "slow_down" });
    assert.equal(slow.kind === "refused" && slow.calm, true);
    assert.equal(sendOutcome({ ok: false, reason: "terms_changed", message: "x" }).kind, "terms");
    assert.equal(sendOutcome({ ok: false, reason: "chat_off" }).kind, "closed");
    assert.equal(sendOutcome({ ok: false, reason: "league_not_found" }).kind, "closed");
    const muted = sendOutcome({ ok: false, reason: "muted" });
    assert.equal(muted.kind === "refused" && muted.reason, "You can't send messages here right now.");
  });
  it("falls back to its own words when the answer has none", () => {
    assert.equal(reasonText({ ok: false, reason: "too_long" }), "A message can be at most 300 characters.");
    assert.equal(reasonText({ ok: false, reason: "weird" }), "That did not work. Try again.");
    assert.equal(reasonText(null), "That did not work. Try again.");
    assert.equal(isRateReason("too_many"), true);
    assert.equal(isRateReason("no_links"), false);
  });
  it("a retry uses the same command id until it settles", () => {
    let n = 0;
    const ids = createCommandIds(() => `c-id-0000000${++n}`);
    const a = ids.idFor("send:1");
    assert.equal(ids.idFor("send:1"), a);
    ids.settle("send:1");
    assert.notEqual(ids.idFor("send:1"), a);
  });
});

describe("message menu", () => {
  it("offers yours only Delete", () => {
    assert.deepEqual(messageActions(msg(1, { you: true }), { commissioner: true }), ["delete"]);
  });
  it("offers others Report and Block, and View profile only with a public id", () => {
    assert.deepEqual(messageActions(msg(1), { commissioner: false }), ["report", "block"]);
    const withId = msg(1, { from: { team_id: "t1", team_name: "A", public_id: "p1" } });
    assert.deepEqual(messageActions(withId, { commissioner: false }), ["report", "block", "profile"]);
    assert.equal(profilePath(withId), "/sim-leagues/profile/p1");
    assert.equal(profilePath(msg(1)), null);
  });
  it("gives the commissioner Delete and Mute, or Let them chat again once known", () => {
    assert.deepEqual(messageActions(msg(1), { commissioner: true }), ["report", "block", "delete", "mute", "unmute"]);
    assert.deepEqual(messageActions(msg(1), { commissioner: true, muted: new Set(["t1"]) }), ["report", "block", "delete", "unmute"]);
    assert.deepEqual(messageActions(msg(1, { from: { team_id: null, team_name: "A" } }), { commissioner: true }), ["report", "block", "delete"]);
  });
  it("shows exactly one of Mute and Let them chat again once the server has said who is muted", () => {
    assert.deepEqual(messageActions(msg(1), { commissioner: true, muted: new Set(), mutedKnown: true }), ["report", "block", "delete", "mute"]);
    assert.deepEqual(messageActions(msg(1), { commissioner: true, muted: new Set(["t1"]), mutedKnown: true }), ["report", "block", "delete", "unmute"]);
  });
  it("keeps the muted teams from a full read and follows a mute or unmute at once", () => {
    let s = chatReduce(initialChat(), { type: "first", res: { ok: true, messages: [], muted_teams: ["t3"] } });
    assert.deepEqual(s.mutedTeams, ["t3"]);
    s = chatReduce(s, { type: "teamMuted", teamId: "t4", muted: true });
    s = chatReduce(s, { type: "teamMuted", teamId: "t3", muted: false });
    assert.deepEqual(s.mutedTeams, ["t4"]);
    assert.equal(chatReduce(initialChat(), { type: "first", res: { ok: true, messages: [] } }).mutedTeams, null);
  });
  it("offers nothing on a deleted message", () => {
    assert.deepEqual(messageActions(msg(1, { deleted: true }), { commissioner: true }), []);
  });
  it("words and colours the actions", () => {
    assert.equal(actionLabel("report"), "Report message");
    assert.equal(actionLabel("block", msg(1, { from: { team_id: "t", team_name: "A", username: "bisonbeth" } })), "Block @bisonbeth");
    assert.equal(actionLabel("block", msg(1)), "Block");
    assert.equal(actionLabel("unmute"), "Let them chat again");
    assert.equal(actionDestructive("delete"), true);
    assert.equal(actionDestructive("block"), true);
    assert.equal(actionDestructive("report"), false);
    assert.equal(actionDestructive("mute"), false);
  });
  it("shows the @username only when the server sends one", () => {
    assert.deepEqual(authorLine(msg(1, { from: { team_id: "t", team_name: "Owls", username: "nightowl" } })), { name: "Owls", handle: "@nightowl", team_id: "t" });
    assert.deepEqual(authorLine(msg(1)), { name: "Harbor Foxes", handle: null, team_id: "t1" });
    assert.deepEqual(authorLine(msg(1, { you: true })), { name: "You", handle: null, team_id: "t1" });
  });
});

// ------------------------------------------------------------------ the controller

type Timer = { id: number; fn: () => void; ms: number };
function harness(over: Partial<ChatDeps> = {}) {
  const timers: Timer[] = [];
  let next = 1;
  const reads: Array<{ q: { before?: number; since?: number; limit?: number }; resolve: (r: ChatReadResponse) => void; reject: (e: unknown) => void }> = [];
  const sends: Array<{ text: string; id: string; resolve: (r: ChatSendResponse) => void; reject: (e: unknown) => void }> = [];
  const marks: number[] = [];
  let ids = 0;
  const deps: ChatDeps = {
    read: (q) => new Promise((resolve, reject) => reads.push({ q, resolve, reject })),
    send: (text, id) => new Promise((resolve, reject) => sends.push({ text, id, resolve, reject })),
    markRead: async (n) => {
      marks.push(n);
      return { ok: true };
    },
    setTimer: (fn, ms) => {
      const t = { id: next++, fn, ms };
      timers.push(t);
      return t.id;
    },
    clearTimer: (h) => {
      const i = timers.findIndex((t) => t.id === h);
      if (i >= 0) timers.splice(i, 1);
    },
    nowIso: () => "2027-01-05T23:00:00Z",
    isOff: (e) => (e as { status?: number })?.status === 404,
    errorText: (_e, fallback) => fallback,
    newId: () => `c-id-${String(++ids).padStart(8, "0")}`,
    ...over,
  };
  const c = createChatController(deps);
  const settle = async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  };
  const answer = async (res: ChatReadResponse | Error) => {
    await settle();
    const r = reads.shift();
    assert.ok(r, "a read was expected");
    if (res instanceof Error) r.reject(res);
    else r.resolve(res);
    await settle();
    return r.q;
  };
  const fire = async () => {
    const t = timers.shift();
    assert.ok(t, "a timer was expected");
    t.fn();
    await settle();
    return t.ms;
  };
  const page = (messages: ChatMessage[], over: Partial<ChatReadResponse> = {}): ChatReadResponse => ({ ok: true, messages, gone: [], recent: [], latest: messages.at(-1)?.id ?? 0, can_send: true, has_more: false, next_before: null, ...over });
  return { c, timers, reads, sends, marks, answer, fire, settle, page };
}

describe("the controller", () => {
  it("loads the first page, then polls since the newest id after 5 seconds", async () => {
    const h = harness();
    h.c.start();
    assert.equal(h.c.getSnapshot().phase, "loading");
    await h.answer(h.page([msg(1), msg(2)]));
    assert.equal(h.c.getSnapshot().phase, "ready");
    assert.equal(h.timers.length, 1);
    assert.equal(await h.fire(), 5000);
    const q = await h.answer(h.page([], { unchanged: true, recent: [msg(1), msg(2)], latest: 2 }));
    assert.deepEqual(q, { since: 2 });
  });
  it("merges a poll by id, drops gone, picks up a late lower id", async () => {
    const h = harness();
    h.c.start();
    await h.answer(h.page([msg(10), msg(12)]));
    await h.fire();
    await h.answer(h.page([msg(13)], { recent: [msg(11), msg(12), msg(13)], gone: [10], latest: 13 }));
    assert.deepEqual(h.c.getSnapshot().chat.messages.map((x) => x.id), [11, 12, 13]);
    assert.equal(h.timers.length, 1);
  });
  it("slows to 15 then 30 seconds as polls bring nothing, and speeds up again when something comes", async () => {
    const h = harness();
    h.c.start();
    await h.answer(h.page([msg(1)]));
    const calm = () => h.page([], { unchanged: true, recent: [msg(1)], latest: 1 });
    const delays: number[] = [];
    for (let i = 0; i < 14; i++) {
      delays.push(await h.fire());
      await h.answer(calm());
    }
    assert.deepEqual(delays, [5000, 5000, 5000, 5000, 5000, 5000, 15000, 15000, 15000, 15000, 15000, 15000, 30000, 30000]);
    await h.fire();
    await h.answer(h.page([msg(2)], { recent: [msg(1), msg(2)], latest: 2 }));
    assert.equal(await h.fire(), 5000);
  });
  it("stops in the background (no timer, no read) and reads once at once on return", async () => {
    const h = harness();
    h.c.start();
    await h.answer(h.page([msg(1)]));
    h.c.setActive(false);
    assert.equal(h.timers.length, 0);
    assert.equal(h.reads.length, 0);
    h.c.setActive(true);
    await h.settle();
    assert.equal(h.reads.length, 1);
    assert.deepEqual(h.reads[0]!.q, { since: 1 });
    await h.answer(h.page([], { unchanged: true, recent: [msg(1)], latest: 1 }));
    assert.equal(h.timers.length, 1);
  });
  it("never has two reads out at once", async () => {
    const h = harness();
    h.c.start();
    await h.answer(h.page([msg(1)], { has_more: true, next_before: 1 }));
    const first = h.c.poll();
    void h.c.poll();
    void h.c.loadOlder();
    await h.settle();
    assert.equal(h.reads.length, 1);
    await h.answer(h.page([], { unchanged: true, recent: [msg(1)], latest: 1 }));
    await first;
  });
  it("does not poll while it is not ready, and ignores answers after stop", async () => {
    const h = harness();
    h.c.start();
    await h.c.poll();
    assert.equal(h.reads.length, 1);
    h.c.stop();
    await h.answer(h.page([msg(1)]));
    assert.equal(h.c.getSnapshot().phase, "loading");
    assert.equal(h.timers.length, 0);
  });
  it("keeps messages through failed polls and counts them", async () => {
    const h = harness();
    h.c.start();
    await h.answer(h.page([msg(1)]));
    for (let i = 0; i < 3; i++) {
      await h.fire();
      await h.answer(new Error("offline"));
    }
    const s = h.c.getSnapshot();
    assert.equal(s.chat.failures, 3);
    assert.equal(pollNotice(s.chat.failures), CHAT_POLL_FAILED);
    assert.equal(s.chat.messages.length, 1);
    assert.equal(s.phase, "ready");
  });
  it("goes to the right screen for terms, under 13, absent, gone, error and a 404", async () => {
    let h = harness();
    h.c.start();
    await h.answer({ ok: false, reason: "terms_changed", terms: { version: "v2", points: ["a"] } });
    assert.equal(h.c.getSnapshot().phase, "terms");
    assert.deepEqual(h.c.getSnapshot().terms, { version: "v2", points: ["a"], changed: true });
    h = harness();
    h.c.start();
    await h.answer({ ok: false, reason: "under_13", message: "Thanks for telling us." });
    assert.equal(h.c.getSnapshot().phase, "under_13");
    assert.equal(h.c.getSnapshot().error, "Thanks for telling us.");
    assert.equal(h.timers.length, 0);
    h = harness();
    h.c.start();
    await h.answer({ ok: false, reason: "chat_not_available" });
    assert.equal(h.c.getSnapshot().phase, "absent");
    h = harness();
    h.c.start();
    await h.answer({ ok: false, reason: "league_not_found" });
    assert.equal(h.c.getSnapshot().phase, "gone");
    h = harness();
    h.c.start();
    await h.answer(Object.assign(new Error("x"), { status: 404 }));
    assert.equal(h.c.getSnapshot().phase, "absent");
    h = harness();
    h.c.start();
    await h.answer(new Error("boom"));
    assert.equal(h.c.getSnapshot().phase, "error");
    assert.equal(h.timers.length, 0);
  });
  it("loads older pages from the cursor and reports a failure without losing anything", async () => {
    const h = harness();
    h.c.start();
    await h.answer(h.page([msg(10), msg(11)], { has_more: true, next_before: 10 }));
    void h.c.loadOlder();
    assert.equal(h.c.getSnapshot().older, "loading");
    assert.deepEqual(await h.answer(new Error("offline")), { before: 10 });
    assert.equal(h.c.getSnapshot().older, "failed");
    void h.c.loadOlder();
    await h.answer(h.page([msg(8), msg(9)], { has_more: false }));
    assert.deepEqual(h.c.getSnapshot().chat.messages.map((x) => x.id), [8, 9, 10, 11]);
    assert.equal(h.c.getSnapshot().older, "idle");
  });
  it("shows a sent message at once, then replaces it with the stored one", async () => {
    const h = harness();
    h.c.start();
    await h.answer(h.page([msg(1)]));
    const done = h.c.send("  Owls by 10 ");
    await h.settle();
    assert.equal(h.c.getSnapshot().chat.pending.length, 1);
    assert.equal(h.c.getSnapshot().chat.pending[0]!.state, "sending");
    assert.equal(h.sends[0]!.text, "Owls by 10");
    h.sends[0]!.resolve({ ok: true, message: msg(9, { you: true, text: "Owls by 10" }) });
    const out = await done;
    assert.equal(out?.kind, "sent");
    assert.equal(h.c.getSnapshot().chat.pending.length, 0);
    assert.deepEqual(h.c.getSnapshot().chat.messages.map((x) => x.id), [1, 9]);
    assert.equal(h.c.getSnapshot().chat.latest, 1);
  });
  it("sends nothing for an empty box, and a retry (even tapped twice) goes out under the same command id", async () => {
    const h = harness();
    h.c.start();
    await h.answer(h.page([msg(1)]));
    assert.equal(await h.c.send("   "), null);
    assert.equal(h.sends.length, 0);
    void h.c.send("hello");
    await h.settle();
    const key = h.c.getSnapshot().chat.pending[0]!.key;
    h.sends[0]!.reject(new Error("offline"));
    await h.settle();
    assert.equal(h.c.getSnapshot().chat.pending[0]!.state, "failed");
    void h.c.retry(key);
    void h.c.retry(key);
    await h.settle();
    assert.equal(h.sends.length, 2);
    assert.equal(h.sends[1]!.id, h.sends[0]!.id);
    h.sends[1]!.resolve({ ok: true, duplicate: true, message: msg(9, { you: true, text: "hello" }) });
    await h.settle();
    assert.equal(h.c.getSnapshot().chat.pending.length, 0);
    assert.equal(h.c.getSnapshot().chat.messages.length, 2);
  });
  it("two different messages get two different command ids", async () => {
    const h = harness();
    h.c.start();
    await h.answer(h.page([]));
    void h.c.send("one");
    void h.c.send("two");
    await h.settle();
    assert.notEqual(h.sends[0]!.id, h.sends[1]!.id);
  });
  it("a refused text leaves the pending list and answers with the reason; a failed one can be removed", async () => {
    const h = harness();
    h.c.start();
    await h.answer(h.page([]));
    const done = h.c.send("see example.com");
    await h.settle();
    h.sends[0]!.resolve({ ok: false, reason: "no_links", message: "Links can't be sent in chat." });
    const out = await done;
    assert.deepEqual(out, { kind: "refused", reason: "Links can't be sent in chat.", calm: false, code: "no_links" });
    assert.equal(h.c.getSnapshot().chat.pending.length, 0);
    void h.c.send("x");
    await h.settle();
    h.sends[1]!.reject(new Error("offline"));
    await h.settle();
    h.c.discard(h.c.getSnapshot().chat.pending[0]!.key);
    assert.equal(h.c.getSnapshot().chat.pending.length, 0);
  });
  it("sending asks for the terms again when the server says so, and shows the calm page for under 13", async () => {
    let h = harness();
    h.c.start();
    await h.answer(h.page([]));
    let done = h.c.send("hi");
    await h.settle();
    h.sends[0]!.resolve({ ok: false, reason: "terms_changed", message: "The chat terms changed. Read them again." });
    assert.equal((await done)?.kind, "terms");
    assert.equal(h.c.getSnapshot().phase, "loading");
    await h.answer({ ok: false, reason: "terms_changed", terms: { version: "v3", points: ["p"] } });
    assert.equal(h.c.getSnapshot().phase, "terms");
    h = harness();
    h.c.start();
    await h.answer(h.page([]));
    done = h.c.send("hi");
    await h.settle();
    h.sends[0]!.resolve({ ok: false, reason: "under_13", message: "Thanks for telling us." });
    assert.equal((await done)?.kind, "closed");
    await h.answer({ ok: false, reason: "under_13", message: "Thanks for telling us." });
    assert.equal(h.c.getSnapshot().phase, "under_13");
  });
  it("the username gate stops a send when it says no", async () => {
    const h = harness({ usernameGate: async () => false });
    h.c.start();
    await h.answer(h.page([]));
    assert.deepEqual(await h.c.send("hello"), { kind: "declined", reason: "" });
    assert.equal(h.sends.length, 0);
    assert.equal(h.c.getSnapshot().chat.pending.length, 0);
  });
  it("marks read only what was on screen, only forward, only in front, one at a time", async () => {
    const h = harness();
    h.c.start();
    await h.answer(h.page([msg(1), msg(2), msg(3)]));
    h.c.markVisible([1, 2]);
    await h.settle();
    h.c.markVisible([1, 2]);
    await h.settle();
    h.c.markVisible([2, 3]);
    await h.settle();
    assert.deepEqual(h.marks, [2, 3]);
    h.c.setActive(false);
    h.c.markVisible([9]);
    await h.settle();
    assert.deepEqual(h.marks, [2, 3]);
  });
  it("chat off stops the polling", async () => {
    const h = harness();
    h.c.start();
    await h.answer(h.page([msg(1)]));
    h.c.dispatch({ type: "setOff", off: true });
    h.c.wake();
    assert.equal(h.timers.length, 0);
  });
  it("never drops what was typed: a closed username step sends nothing and says so", async () => {
    const h = harness({ usernameGate: async () => false });
    h.c.start();
    await h.answer(h.page([msg(1)]));
    const out = await h.c.send("  hello there ");
    assert.deepEqual(out, { kind: "declined", reason: "" });
    assert.equal(h.sends.length, 0);
    assert.equal(h.c.getSnapshot().chat.pending.length, 0);
  });
  it("keeps a Not sent message through a reload and Try again reuses its command_id", async () => {
    const h = harness();
    h.c.start();
    await h.answer(h.page([msg(1)]));
    const sent = h.c.send("one");
    await h.settle();
    h.sends[0]!.reject(new Error("offline"));
    await sent;
    assert.equal(h.c.getSnapshot().chat.pending[0]!.state, "failed");
    const id = h.c.getSnapshot().chat.pending[0]!.command_id;
    void h.c.reload();
    await h.answer(h.page([msg(1), msg(2)]));
    assert.equal(h.c.getSnapshot().chat.pending.length, 1);
    assert.equal(h.c.getSnapshot().chat.pending[0]!.state, "failed");
    void h.c.retry(h.c.getSnapshot().chat.pending[0]!.key);
    await h.settle();
    assert.equal(h.sends[1]!.id, id);
  });
  it("a changed-terms answer to a send gives the text back (a terms outcome) and reloads", async () => {
    const h = harness();
    h.c.start();
    await h.answer(h.page([msg(1)]));
    const sent = h.c.send("typed");
    await h.settle();
    h.sends[0]!.resolve({ ok: false, reason: "terms_changed" });
    const out = await sent;
    assert.equal(out?.kind, "terms");
    assert.equal(h.c.getSnapshot().chat.pending.length, 0);
  });
});

describe("the blocked list", () => {
  it("reads the team name and, when there is one, the @username", () => {
    assert.deepEqual(blockedLine({ id: 1, name: "Copper Ridge Bison", username: "bisonbeth" }), { name: "Copper Ridge Bison", handle: "@bisonbeth" });
    assert.deepEqual(blockedLine({ id: 2, name: "Owls" }), { name: "Owls", handle: null });
  });
});

describe("league header from the chat read", () => {
  it("keeps the name, status and commissioner flag the first read carries, and null from an older server", () => {
    const res = { ok: true, messages: [], league: { name: "Sunday League", status: "playing", commissioner: true } };
    assert.deepEqual(chatReduce(initialChat(), { type: "first", res }).league, res.league);
    assert.equal(chatReduce(initialChat(), { type: "first", res: { ok: true, messages: [] } }).league, null);
    const kept = chatReduce(chatReduce(initialChat(), { type: "first", res }), { type: "poll", res: { ok: true, messages: [], unchanged: true } });
    assert.equal(kept.league?.name, "Sunday League");
  });
});
