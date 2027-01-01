import { describe, expect, it } from "vitest";

import {
  COMMISSIONER_STALE, commissionerEntryShown, commissionerNotAvailableLine, commissionerOutcome, commissionerPage, commissionerPath, commissionerReasonMessage, commissionerRoute,
  commissionerRowLine, commissionerRows, extendBody, friendPauseBanner, gameHourOf, gameTimeBody, viewerTimeZone, gameTimeChoices, gameTimeLocalText, nextGameText, seatActions, seatBlockedText,
  localizeUtcTimes, seatConfirmText, seatLine, seatsSummary, weekLengthBody,
} from "./simFriendCommissioner";
import {
  COMMISSIONER_MEMBER_PAUSED, COMMISSIONER_NORMAL, COMMISSIONER_NEXT_DUE, COMMISSIONER_OPEN_SEAT, COMMISSIONER_PAUSE_SPENT, COMMISSIONER_PAUSED, COMMISSIONER_SEATS, HOME_NO_COMMISSIONER_BLOCK,
} from "./simFriendCommissionerFixtures";
import { friendChangeLines } from "./simFriendLeague";

const T = it;
const EQ = (a: unknown, b: unknown) => expect(a).toEqual(b);
const OK = (v: unknown, msg?: string) => expect(Boolean(v), msg).toBe(true);

describe("simFriendCommissioner", () => {
const NOW = Date.parse("2027-01-10T12:00:00Z");
const TZ = "America/New_York";
const L = "en-US";

T("the entry shows only for the commissioner, and nothing draws when the block is missing", () => {
  EQ(commissionerEntryShown({ commissioner: COMMISSIONER_NORMAL }), true);
  EQ(commissionerEntryShown({ commissioner: COMMISSIONER_MEMBER_PAUSED }), false);
  EQ(commissionerEntryShown(HOME_NO_COMMISSIONER_BLOCK.friend), false);
  EQ(commissionerEntryShown(null), false);
  EQ(commissionerPage(HOME_NO_COMMISSIONER_BLOCK.friend), "off");
  EQ(commissionerPage({ commissioner: COMMISSIONER_MEMBER_PAUSED }), "not_you");
  EQ(commissionerPage({ commissioner: { ...COMMISSIONER_NORMAL, available: false, tools: null } }), "off");
  EQ(commissionerPage({ commissioner: COMMISSIONER_NORMAL }), "ready");
  EQ(commissionerPath("a b"), "/sim-leagues/a%20b/commissioner");
});

T("game time also sends the person's IANA zone when the device knows it", () => {
  EQ(gameTimeBody("23:00", "America/New_York"), { game_hour: 23, time_zone: "America/New_York" });
  EQ(gameTimeBody("23:00", ""), { game_hour: 23 });
  EQ(viewerTimeZone(), Intl.DateTimeFormat().resolvedOptions().timeZone || undefined);
});

T("game time is shown in the person's own zone and sent as a UTC hour", () => {
  EQ(gameTimeLocalText("02:00", NOW, L, TZ), "9:00 PM EST");
  EQ(gameTimeLocalText("", NOW, L, TZ), "");
  EQ(gameHourOf("02:00"), 2);
  EQ(gameTimeBody("23:00"), { game_hour: 23 });
  const choices = gameTimeChoices(["02:00", "14:00", "05:00"], NOW, L, TZ);
  EQ(choices.map((c) => c.label), ["12:00 AM", "9:00 AM", "9:00 PM"]);
  EQ(choices.map((c) => c.key), ["05:00", "14:00", "02:00"]);
  OK(nextGameText(COMMISSIONER_NEXT_DUE, L, TZ).startsWith("Next game: "));
  EQ(nextGameText(null), "");
});

T("the five rows carry the current value, and an unavailable tool keeps the server's reason", () => {
  const rows = commissionerRows(COMMISSIONER_NORMAL, NOW, L, TZ);
  EQ(rows.map((r) => r.title), ["League name", "Week length", "Game time", "More time", "Pause"]);
  EQ(rows[0].value, "Sunday Scaries");
  EQ(rows[1].value, "48 hours (Standard)");
  EQ(rows[2].value, "9:00 PM EST");
  EQ(rows[4].value, "14 of 14 pause days left this season");
  OK(rows.every((r) => r.available));
  const paused = commissionerRows(COMMISSIONER_PAUSED, NOW, L, TZ);
  // Paused: the way out is the first row and says why once; the rows it locks stay closed and show only their value.
  EQ(paused.map((r) => r.key), ["pause", "rename", "week_length", "game_time", "extend"]);
  EQ(paused[0].title, "Resume the league");
  EQ(paused[0].mode, "resume");
  EQ(paused[0].available, true);
  OK(paused[0].value.startsWith("Paused. Starts again by "));
  OK(paused[0].value.endsWith("Resume to change the clock."));
  EQ(paused.slice(2).map((r) => r.available), [false, false, false]);
  EQ(commissionerRowLine(paused[2]), "48 hours (Standard)");
  EQ(paused[4].value, "No game time while paused");
  const spent = commissionerRows(COMMISSIONER_PAUSE_SPENT, NOW, L, TZ);
  EQ(spent[4].available, false);
  EQ(spent[4].message, "This league has used all of its pause time for the season.");
  EQ(commissionerRows({ ...COMMISSIONER_NORMAL, tools: null }, NOW), []);
});

T("one quiet line for what the engine cannot do", () => {
  EQ(commissionerNotAvailableLine(COMMISSIONER_NORMAL), "Not available yet: trade approval and waiver rules.");
  EQ(commissionerNotAvailableLine({ not_available: {} }), null);
});

T("requests: each action has its own route and extend sends the time as read", () => {
  EQ(commissionerRoute("extend"), "extend");
  EQ(commissionerRoute("pause"), "pause");
  EQ(commissionerRoute("remove", "t2"), "teams/t2/remove");
  EQ(commissionerRoute("make-commissioner", "t2"), "teams/t2/make-commissioner");
  EQ(extendBody(24, COMMISSIONER_NEXT_DUE), { hours: 24, expected_next_due_at: COMMISSIONER_NEXT_DUE });
  EQ(weekLengthBody(72), { week_hours: 72 });
});

T("answers: done lines, stale, every refusal in plain words, and try again", () => {
  const week = commissionerOutcome("week-length", { ok: true, reason: "", changed: true, week_hours: 72, next_due_at: COMMISSIONER_NEXT_DUE, note: "It starts with the game after the next one." }, null, NOW, { locale: L, timeZone: TZ });
  EQ(week.kind, "done");
  if (week.kind === "done") {
    EQ(week.lines[0], "Weeks now take 72 hours.");
    EQ(week.lines[1], "It starts with the game after the next one.");
    OK(week.lines[2].startsWith("Next game: "));
  }
  const time = commissionerOutcome("game-time", { ok: true, reason: "", changed: true, game_time_utc: "03:00", next_due_at: COMMISSIONER_NEXT_DUE }, null, NOW, { locale: L, timeZone: TZ });
  if (time.kind === "done") EQ(time.lines[0], "Games now run at 10:00 PM EST.");
  const more = commissionerOutcome("extend", { ok: true, reason: "", changed: true, next_due_at: COMMISSIONER_NEXT_DUE }, null, NOW, { hours: 24, locale: L, timeZone: TZ });
  if (more.kind === "done") EQ(more.lines[0], "Everyone has 24 more hours.");
  const same = commissionerOutcome("week-length", { ok: true, reason: "", changed: false }, null, NOW);
  if (same.kind === "done") { EQ(same.changed, false); EQ(same.lines[0], "Nothing changed."); }
  EQ(commissionerOutcome("extend", { ok: false, reason: "stale", message: "x" }, null, NOW), { kind: "stale", message: COMMISSIONER_STALE });
  const pause = commissionerOutcome("pause", { ok: true, reason: "", paused: true, resumes_by: "2027-01-19T02:00:00Z" }, null, NOW, { locale: L, timeZone: TZ });
  if (pause.kind === "done") OK(pause.lines[1].startsWith("It starts again by itself by "));
  const remove = commissionerOutcome("remove", { ok: true, reason: "", team_id: "t2", barred: true }, null, NOW, { teamName: "Blitz Bros" });
  if (remove.kind === "done") OK(remove.lines[0].includes("Blitz Bros"));
  const handoff = commissionerOutcome("make-commissioner", { ok: true, reason: "", is_host: false }, null, NOW, { teamName: "Blitz Bros" });
  if (handoff.kind === "done") OK(handoff.lines[0].includes("longest standing"));
  for (const reason of ["not_host", "not_started", "league_complete", "paused", "not_paused", "too_late", "busy", "limit_reached", "seat_not_found", "cannot_remove_self", "person_in_seat", "not_active_member", "cannot_transfer_self", "commissioner_unavailable", "friend_leagues_unavailable", "league_not_found"]) {
    const out = commissionerOutcome("pause", { ok: false, reason }, null, NOW);
    EQ(out.kind, "refused");
    OK(out.kind === "refused" && out.message.length > 10 && !/[—]/.test(out.message), reason);
  }
  EQ(commissionerReasonMessage("busy", "Own words."), "Own words.");
  EQ(commissionerReasonMessage("nope"), "Could not save. Try again.");
  EQ(commissionerOutcome("rename", null, { status: 422, message: "That name is not allowed." }, NOW), { kind: "refused", message: "That name is not allowed." });
  EQ(commissionerOutcome("rename", null, new Error("offline"), NOW), { kind: "retry", message: "Could not save. Try again." });
});

T("each team shows only the actions that fit its seat, and only Remove is red", () => {
  const t = COMMISSIONER_NORMAL.tools;
  const person = seatActions(COMMISSIONER_SEATS[1], t);
  EQ(person.map((a) => a.action), ["hand-to-ai", "make-commissioner", "remove"]);
  EQ(person.filter((a) => a.danger).map((a) => a.action), ["remove"]);
  EQ(person.filter((a) => a.confirm).map((a) => a.action), ["make-commissioner", "remove"]);
  EQ(seatActions(COMMISSIONER_SEATS[0], t), []);
  EQ(seatActions(COMMISSIONER_SEATS[3], t).map((a) => a.action), ["open"]);
  const o = COMMISSIONER_OPEN_SEAT;
  EQ(seatActions(o.seats[2], o.tools).map((a) => a.action), ["invite-back"]);
  EQ(seatActions(o.seats[3], o.tools).map((a) => a.action), ["close"]);
  EQ(seatActions(COMMISSIONER_SEATS[1], null), []);
  EQ(seatBlockedText(COMMISSIONER_SEATS[0], t).startsWith("This is your team"), true);
  EQ(seatBlockedText(o.seats[2], { ...o.tools!, open_seat: { available: false, reason: "paused", message: "Server says no." } }), "Server says no.");
  OK(seatConfirmText("remove", "Blitz Bros").includes("cannot come back unless you invite them back"));
  OK(seatConfirmText("make-commissioner", "Blitz Bros").includes("you lose them"));
  EQ(seatConfirmText("close", "x"), "");
});

T("seat words and the count line", () => {
  EQ(seatLine(COMMISSIONER_SEATS[0]), "You, commissioner");
  EQ(seatLine(COMMISSIONER_SEATS[1]), "A person");
  EQ(seatLine(COMMISSIONER_SEATS[3]), "AI GM");
  EQ(seatLine(COMMISSIONER_OPEN_SEAT.seats[3]), "Open for a new manager");
  EQ(seatsSummary(COMMISSIONER_SEATS), "3 people, 1 AI GM");
  EQ(seatsSummary(COMMISSIONER_OPEN_SEAT.seats), "2 people, 1 AI GM, 1 open seat");
});

T("a paused league says so to every member, with when it starts again", () => {
  const banner = friendPauseBanner({ paused: true }, { commissioner: COMMISSIONER_MEMBER_PAUSED }, L, TZ);
  OK(banner?.startsWith("The league is paused. Games start again by "));
  OK(banner?.includes("You can still set your lineup"));
  EQ(friendPauseBanner({ paused: true }, null), "The league is paused. Games start again when the commissioner resumes the league. You can still set your lineup and make claims.");
  EQ(friendPauseBanner({ paused: false }, { commissioner: COMMISSIONER_NORMAL }), null);
  EQ(friendPauseBanner(null, null), null);
});

T("a change line with a UTC time is written in the reader's own zone, never in UTC", () => {
  const text = "The commissioner moved game time from 02:00 to 03:00 UTC. The next game stays.";
  const out = localizeUtcTimes(text, "2027-01-04T15:00:00Z", L, TZ);
  EQ(out, "The commissioner moved game time from 9:00 PM EST to 10:00 PM EST. The next game stays.");
  OK(!/UTC/.test(out));
  EQ(localizeUtcTimes("Nothing to change here.", "2027-01-04T15:00:00Z", L, TZ), "Nothing to change here.");
  EQ(localizeUtcTimes("moved from 02:00 to 03:00 UTC", "2027-07-04T15:00:00Z", L, TZ), "moved from 10:00 PM EDT to 11:00 PM EDT");
  const lines = friendChangeLines([{ seq: 1, at: "2027-01-04T15:00:00Z", kind: "game_time_changed", by: "x", by_you: false, summary: text }], L, TZ);
  OK(!/UTC/.test(lines[0].text));
});

});

const LOBBY_OFF = { available: false, reason: "not_started", message: "" };
const LOBBY_BLOCK = {
  ...COMMISSIONER_NORMAL, stage: "lobby" as const,
  seats: [
    { team_id: "r1", team_name: "Host FC", state: "person" as const, is_you: true, is_host: true, ai_running: false },
    { team_id: "r2", team_name: "Ann FC", state: "person" as const, is_you: false, is_host: false, ai_running: false },
    { team_id: "r3", team_name: "Bob FC", state: "removed" as const, is_you: false, is_host: false, ai_running: false },
  ],
  tools: {
    ...COMMISSIONER_NORMAL.tools!, week_length: { ...COMMISSIONER_NORMAL.tools!.week_length, ...LOBBY_OFF }, game_time: { ...COMMISSIONER_NORMAL.tools!.game_time, ...LOBBY_OFF },
    remove_member: { available: true, reason: "", message: "", teams: ["r2"] }, invite_back: { available: true, reason: "", message: "", teams: ["r3"] },
    visibility: { available: true, reason: "", message: "", current: "invite" as const }, new_code: { available: true, reason: "", message: "", code: "K7QX2M" },
  },
};

describe("the tools before the start", () => {
  it("has the league name, who can join and the code, and no clock or pause rows", () => {
    const rows = commissionerRows(LOBBY_BLOCK, Date.parse("2027-01-10T12:00:00Z"));
    expect(rows.map((r) => r.key)).toEqual(["rename", "visibility", "new_code"]);
    expect(rows[1].value).toBe("Invite only");
    expect(rows[2].value).toBe("K7QX2M");
  });

  it("lets a removed person be invited back, and removing in a lobby never talks about an AI GM", () => {
    const [, ann, bob] = LOBBY_BLOCK.seats;
    expect(seatActions(bob, LOBBY_BLOCK.tools).map((a) => a.action)).toEqual(["invite-back"]);
    const remove = seatActions(ann, LOBBY_BLOCK.tools, true).find((a) => a.action === "remove");
    expect(remove?.note).toMatch(/leave the lobby/);
    expect(seatConfirmText("remove", "Ann FC", true)).not.toMatch(/AI GM/);
    expect(commissionerRoute("new-code")).toBe("new-code");
    expect(commissionerRoute("visibility")).toBe("visibility");
  });
});
