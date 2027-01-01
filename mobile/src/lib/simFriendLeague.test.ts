import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  FRIEND_CREATE_NOTE, FRIEND_HOST_YOU, FRIEND_PILL_MAX_EACH, FRIEND_PILL_MAX_TOTAL, friendChangesShown, friendChosenNote, friendMainAction, friendStatusNote, type FriendField, FRIEND_DRAFTING_BODY, FRIEND_DRAFT_LIST_NOTE, FRIEND_DRAFT_LIST_NOTE_LIVE, FRIEND_DRAFT_LIST_TITLE, FRIEND_DRAFT_LOCKED, FRIEND_DRAFT_RULE, FRIEND_LEAVE_PROMPT, FRIEND_LEFT_BODY, FRIEND_NOT_RANKED, FRIEND_UNAVAILABLE,
  friendChangeLines, friendChangedValues, friendChipLines, friendChoiceText, friendControl, friendEditBody, friendEditOutcome, friendFieldOptions, friendHostLine, friendInitialValues,
  friendIsStale, friendLastText, friendLeaguePath, friendLineupStatus, friendLineupTitle, friendListLine, friendListTag, friendLobbyWeekNote, friendOptionsOn, friendParseValue,
  friendPlayerLine, friendPoolScoring, friendReasonMessage, friendRefusal, friendStage, friendSummaryLine, friendThisWeekTitle, friendTonightText, friendWeekLine, isFriendLeague,
  lobbyCodeForLeague, lobbyIsFriend, lobbyOpenTarget, firstGameLine,
} from './simFriendLeague.ts';
import {
  FRIEND_CHANGES, FRIEND_LOBBY_OPTIONS, FRIEND_OPTIONS, FRIEND_SETTINGS_VIEW, LEAGUE_HOME_PLAYING, LOBBY_AS_HOST, LOBBY_AS_VISITOR, LOBBY_DRAFTING, LOBBY_OWN_COPY, LOBBY_PLAYING,
} from './simFriendFixtures.ts';
import { draftStartPrompt } from './simLeagueDraft.ts';
import { standingsNote } from './simLeagues.ts';
import { lobbyReasonMessage } from './simLobby.ts';

const T = test;
const EQ = (a: unknown, b: unknown) => assert.deepEqual(a, b);
const OK = (v: unknown, msg?: string) => {
  if (!v) assert.fail(msg ?? 'expected a true value');
};

const SERVER_OPTIONS = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'tests', 'fixtures', 'friend_settings_options.json'), 'utf8'));
const MEMBER_CODE = [{ code: "K7QX2M", league_id: "L1" }, { code: "ZZZZZZ", league_id: null }];

T("a lobby is a friend lobby only when the server sent settings", () => {
  EQ(lobbyIsFriend(LOBBY_AS_HOST), true);
  EQ(lobbyIsFriend({ started: false }), false);
  EQ(friendOptionsOn(FRIEND_LOBBY_OPTIONS), true);
  EQ(friendOptionsOn({ ...FRIEND_LOBBY_OPTIONS, friend_settings: undefined }), false);
});

T("the stage of a lobby", () => {
  EQ(friendStage({ started: false }), "own_copy"); // flag off: no settings, so today's pages
  EQ(friendStage(LOBBY_AS_HOST), "before");
  EQ(friendStage(LOBBY_AS_VISITOR), "before");
  EQ(friendStage(LOBBY_DRAFTING), "drafting");
  EQ(friendStage({ ...LOBBY_DRAFTING, league_status: undefined }), "drafting");
  EQ(friendStage(LOBBY_PLAYING), "open");
  EQ(friendStage({ ...LOBBY_PLAYING, league_id: null }), "drafting");
  EQ(friendStage({ ...LOBBY_PLAYING, league_status: "complete" }), "open");
  EQ(friendStage(LOBBY_OWN_COPY), "own_copy");
  EQ(friendStage({ ...LOBBY_DRAFTING, left: true }), "left");
});

T("a lobby row opens the league once a shared league plays, else the lobby", () => {
  EQ(lobbyOpenTarget(LOBBY_PLAYING), { kind: "league", id: LOBBY_PLAYING.league_id });
  EQ(lobbyOpenTarget(LOBBY_DRAFTING), { kind: "lobby", code: "K7QX2M" });
  EQ(lobbyOpenTarget(LOBBY_OWN_COPY), { kind: "lobby", code: "K7QX2M" });
  EQ(lobbyOpenTarget(LOBBY_AS_HOST), { kind: "lobby", code: "K7QX2M" });
  EQ(friendLeaguePath("a b"), "/sim-leagues/a%20b");
});

T("the lobby code of a league comes from your own lobby list", () => {
  EQ(lobbyCodeForLeague(MEMBER_CODE, "L1"), "K7QX2M");
  EQ(lobbyCodeForLeague(MEMBER_CODE, "nope"), null);
  EQ(lobbyCodeForLeague(undefined, "L1"), null);
});

T("every field has the control the solo setup uses", () => {
  const by = Object.fromEntries(FRIEND_OPTIONS.fields.map((f) => [f.key, f]));
  EQ(friendControl(by.superflex), "toggle");
  EQ(friendControl(by.include_k), "toggle");
  EQ(friendControl(by.scoring), "choices");
  EQ(friendControl(by.bench), "steps");
  EQ(friendFieldOptions(by.bench).map((o) => o.key), ["4", "5", "6", "7", "8", "9", "10"]);
  EQ(friendParseValue(by.te_premium, "0.5"), 0.5);
  EQ(friendParseValue(by.superflex, "true"), true);
  EQ(friendParseValue(by.scoring, "half"), "half");
  EQ(friendParseValue(by.bench, "8"), 8);
  EQ(friendChoiceText(by.superflex, true), "On: one starting spot can be a second quarterback");
});

T("a create form starts on the server defaults and sends only what was changed", () => {
  const values = friendInitialValues(FRIEND_OPTIONS);
  EQ(values, FRIEND_OPTIONS.defaults);
  EQ(friendChangedValues(FRIEND_OPTIONS, values), {});
  EQ(friendChangedValues(FRIEND_OPTIONS, { ...values, scoring: "half", bench: 8 }), { scoring: "half", bench: 8 });
});

T("the folded one line summary says what is not standard", () => {
  const values = friendInitialValues(FRIEND_OPTIONS);
  EQ(friendSummaryLine(FRIEND_OPTIONS, values, 12, 48), "12 teams, 48-hour weeks, standard settings");
  EQ(friendSummaryLine(FRIEND_OPTIONS, { ...values, scoring: "half", superflex: true, bench: 8 }, 10, 24), "10 teams, 24-hour weeks, Half PPR, superflex: on, bench: 8");
});

T("an edit sends only the changes, the lobby's own values being the base", () => {
  const values = friendInitialValues(FRIEND_OPTIONS, LOBBY_AS_HOST.settings?.current);
  EQ(friendEditBody(FRIEND_OPTIONS, LOBBY_AS_HOST, values, 12, 48), {});
  EQ(friendEditBody(FRIEND_OPTIONS, LOBBY_AS_HOST, { ...values, bench: 8 }, 10, 72), { settings: { bench: 8 }, teams: 10, week_hours: 72 });
});

T("a refused value shows the server's words at its own control", () => {
  const fields = FRIEND_OPTIONS.fields;
  const named = friendRefusal({ reason: "setting_not_available", message: "Custom scoring is not available.", fields: ["scoring"] }, null, fields);
  EQ(named, { byField: { scoring: "Custom scoring is not available." }, general: "" });
  const ours = friendRefusal(null, { status: 422, message: "bench must be between 4 and 10." }, fields);
  EQ(ours.byField.bench, "bench must be between 4 and 10.");
  const loose = friendRefusal(null, { status: 422, message: "That did not work out." }, fields);
  EQ(loose, { byField: {}, general: "That did not work out." });
  EQ(friendRefusal(null, new Error("offline"), fields), { byField: {}, general: "" });
});

T("each answer to a settings save has a plain meaning", () => {
  const f = FRIEND_OPTIONS.fields;
  EQ(friendEditOutcome({ ok: true, reason: "", changed: [{ field: "bench", label: "Bench", from_text: "a", to_text: "b" }] }, null, f), { kind: "saved", changed: 1 });
  for (const reason of ["busy", "lobby_started", "not_host"]) EQ(friendEditOutcome({ ok: false, reason }, null, f).kind, "stale");
  const below = friendEditOutcome({ ok: false, reason: "teams_below_members", message: "5 people are already in, so the league needs at least 5 teams." }, null, f);
  EQ(below, { kind: "refused", message: "5 people are already in, so the league needs at least 5 teams.", refusal: { byField: {}, general: "" } });
  EQ(friendEditOutcome({ ok: false, reason: "teams_below_members" }, null, f).kind, "refused");
  EQ(friendEditOutcome(null, new Error("offline"), f), { kind: "retry", message: "Could not save. Try again." });
  EQ(friendEditOutcome({ ok: false, reason: "setting_not_available", message: "Dynasty is a solo mode.", fields: ["mode"] }, null, f).kind, "refused");
});

T("every reason has a plain sentence and the server's own words win", () => {
  for (const r of ["premium_required", "friend_leagues_unavailable", "sim_storage_unavailable", "lobby_full", "lobby_started", "not_enough_members", "league_not_found", "busy", "teams_below_members", "not_host"]) {
    OK(friendReasonMessage(r).length > 10, r);
    OK(!/[—–]/.test(friendReasonMessage(r)), r);
    OK(lobbyReasonMessage(r) !== "Something went wrong. Try again." || r === "premium_required" || r === "lobby_full", r);
  }
  EQ(friendReasonMessage("nope"), "Something went wrong. Try again.");
  EQ(friendReasonMessage("busy", "Custom words."), "Custom words.");
  EQ(friendReasonMessage("busy", "Request failed with status 500"), friendReasonMessage("busy"));
  EQ(friendIsStale("busy"), true);
  EQ(friendIsStale("teams_below_members"), false);
});

T("the change list is newest first with the time in the person's own zone", () => {
  const lines = friendChangeLines(FRIEND_CHANGES, "en-US", "America/New_York");
  EQ(lines.map((l) => l.key), ["2", "1"]);
  EQ(lines[0].text, FRIEND_CHANGES[1].summary);
  EQ(lines[0].when, "Mon, Jan 4 at 8:30 PM EST");
  EQ(friendChangeLines(undefined), []);
});

T("the lobby's season length is the lobby's own, not a fixed 17", () => {
  EQ(friendLobbyWeekNote({ week_hours: 48, season_weeks: 14, season_days: 28 }), "48-hour weeks: a 14 week season runs about 28 days.");
  EQ(friendLobbyWeekNote({ week_hours: 24, season_days: 17 }), "Each week takes 24 hours.");
});

T("the draft pool reads the lobby's scoring", () => {
  EQ(friendPoolScoring(LOBBY_AS_HOST), "ppr");
  EQ(friendPoolScoring({ settings: { ...FRIEND_SETTINGS_VIEW, current: { scoring: "half" } } }), "half");
  EQ(friendPoolScoring({}), "ppr");
  EQ(friendPlayerLine({ pos: "WR", team: "SEA", bye_week: 9 }), "WR, SEA, Bye 9");
});

T("a friend league reads weeks from the response, never nights", () => {
  const day = LEAGUE_HOME_PLAYING;
  EQ(friendWeekLine(day.league), "Week 3 of 17");
  EQ(friendChipLines(day), ["Week 3 of 17", "Regular season", "48-hour weeks, standard", "2nd, 2-0"]);
  EQ(friendChipLines({ ...day, league: { ...day.league, day: 5, season_days: 14, cadence_hours: 72, week_label: "Slow" } })[0], "Week 5 of 14");
  EQ(friendThisWeekTitle(day.league), "Week 3");
  EQ(friendTonightText(day.tonight), { title: "vs Blitz Bros", note: "" });
  EQ(friendTonightText({ kind: "bye", opponent: null }).title, "Bye week");
  EQ(friendTonightText(null).title, "No game this week");
  EQ(friendLastText(day.last_result), { title: "Last week: won 118.6 to 101.2", note: "vs Hail Mary FC" });
  EQ(friendLineupTitle(day), "Lineup, week 3");
  const words = [friendLineupStatus(false, false), friendLineupStatus(false, true), friendLineupStatus(true, false), ...friendChipLines(day), friendTonightText(day.tonight).title, friendLastText(day.last_result)?.title ?? ""].join(" ");
  OK(!/night|tonight|\bday\b|ranked|rank points|grade|leaderboard|sign-up/i.test(words), words);
});

T("league lists say friends and weeks, not ranked", () => {
  EQ(friendListLine({ status: "playing", day: 2, season_days: 17 }), "Week 3 of 17");
  EQ(friendListLine({ status: "open", day: 0, season_days: 17 }), "Drafting");
  EQ(friendListTag({ status: "open" }), "Drafting");
  EQ(friendHostLine({ is_host: true, host_team: "X" }), "You are the commissioner");
  EQ(friendHostLine({ is_host: false, host_team: "Sunday Crew" }), "Commissioner: Sunday Crew");
  EQ(friendHostLine({ is_host: false, host_team: null }), "");
  EQ(isFriendLeague({ kind: "friends" }), true);
  EQ(isFriendLeague({}), false);
});

T("the leave confirmation says an AI GM takes over and it cannot be undone", () => {
  OK(/AI GM takes over/.test(FRIEND_LEAVE_PROMPT) && /cannot take it back/.test(FRIEND_LEAVE_PROMPT));
});

T("the draft words never claim the draft always runs by itself, and the list is explained where it lives", () => {
  OK(!/by itself|random|runs/.test(FRIEND_DRAFT_RULE) && /computer/.test(FRIEND_DRAFT_RULE));  // it is only shown while the computer drafts
  OK(FRIEND_DRAFT_LIST_TITLE === "Players you want");
  OK(/^The computer goes for these first/.test(FRIEND_DRAFT_LIST_NOTE) && !/by itself/.test(FRIEND_DRAFT_LIST_NOTE));
  OK(/miss a pick/.test(FRIEND_DRAFT_LIST_NOTE_LIVE) && /computer/.test(FRIEND_DRAFT_LIST_NOTE_LIVE));
});

T("no added line has a dash or an emoji", () => {
  const all = [FRIEND_DRAFT_RULE, FRIEND_DRAFT_LIST_TITLE, FRIEND_DRAFT_LIST_NOTE, FRIEND_DRAFT_LIST_NOTE_LIVE, FRIEND_DRAFTING_BODY, FRIEND_LEAVE_PROMPT, FRIEND_CREATE_NOTE, FRIEND_NOT_RANKED, FRIEND_UNAVAILABLE, FRIEND_DRAFT_LOCKED, FRIEND_LEFT_BODY].join("\n");
  OK(!/[–—]/.test(all));
  OK(!/\p{Extended_Pictographic}/u.test(all));
});

T("every choice of every friend setting has a short pill word that fits a 360 point phone, or the field is drawn as a picker", () => {
  const fields = (SERVER_OPTIONS.fields as unknown) as FriendField[];
  OK(fields.length >= 10);
  for (const f of fields) {
    for (const o of friendFieldOptions(f)) {
      OK(o.label.length > 0);
      if (f.choices && typeof f.choices[0].id !== "boolean") OK(o.label !== f.choices.find((c) => String(c.id) === o.key)?.text || o.label.length <= 14, `${f.key} ${o.key} has no short word`);
    }
    const kind = friendControl(f);
    if (kind === "choices") {
      const words = friendFieldOptions(f).map((o) => o.label);
      OK(words.every((w) => w.length <= FRIEND_PILL_MAX_EACH) && words.join("").length <= FRIEND_PILL_MAX_TOTAL, `${f.key} would clip`);
    }
    if (f.choices && typeof f.choices[0].id !== "boolean") EQ(kind, "choices"); // today every word choice has short words, so none falls to the picker
  }
});

T("a new choice with no short word falls back to the server text and moves the row to the picker", () => {
  const f: FriendField = { key: "brand_new", label: "New", choices: [{ id: "a", text: "A long sentence about the first way" }, { id: "b", text: "Another long sentence" }] } as FriendField;
  EQ(friendFieldOptions(f)[0].label, "A long sentence about the first way");
  EQ(friendControl(f), "picker");
});

T("the line under the pills is the chosen choice in the server's words", () => {
  const f = (SERVER_OPTIONS.fields as unknown as FriendField[]).find((x) => x.key === "scoring") as FriendField;
  EQ(friendChosenNote(f, "half"), "Half PPR (half a point per catch)");
  EQ(friendChosenNote({ key: "difficulty", label: "AI managers", default: "normal", choices: [{ id: "normal", text: "Normal" }] } as FriendField, "normal"), "");
  EQ(friendChosenNote({ key: "bench", label: "Bench", min: 4, max: 10 } as FriendField, 6), "");
});

T("the commissioner is named as the commissioner in every line a person reads", () => {
  const all = [FRIEND_DRAFT_RULE, FRIEND_DRAFT_LIST_TITLE, FRIEND_DRAFT_LIST_NOTE, FRIEND_DRAFT_LIST_NOTE_LIVE, FRIEND_CREATE_NOTE, FRIEND_HOST_YOU, friendHostLine({ is_host: false, host_team: "X" }), friendStatusNote({ is_host: false, can_start: false, ai_seats: 3 }), friendReasonMessage("not_host") ?? "", ...FRIEND_CHANGES.map((c) => c.summary)].join("\n");
  OK(!/\bhost\b/i.test(all), all);
  OK(/commissioner/i.test(all));
});

T("Share link is the main button until a second person is in, then Start", () => {
  EQ(friendMainAction({ can_start: false }), "share");
  EQ(friendMainAction({ can_start: true }), "start");
});

T("the changes show the newest three and the rest behind Show all", () => {
  const five = [1, 2, 3, 4, 5];
  EQ(friendChangesShown(five, false), { shown: [1, 2, 3], hidden: 2 });
  EQ(friendChangesShown(five, true), { shown: five, hidden: 0 });
  EQ(friendChangesShown([1, 2, 3], false), { shown: [1, 2, 3], hidden: 0 });
});

T("the one status line of a friend lobby is short", () => {
  EQ(friendStatusNote({ is_host: true, can_start: false, ai_seats: 11 }), "Starting needs 2 teams. Share the link.");
  EQ(friendStatusNote({ is_host: true, can_start: true, ai_seats: 9 }), "AI GMs hold the 9 empty seats.");
  EQ(friendStatusNote({ is_host: true, can_start: true, ai_seats: 0 }), "Every seat has a manager.");
});

T("the playoff count comes from the server's number, never from counting seeds in the table", () => {
  const rows = [{ playoff_seed: 1 }, { playoff_seed: 2 }, { playoff_seed: 3 }, { playoff_seed: null }];
  const mk = (league: Record<string, unknown>) => ({ league: { phase: "regular", ...league }, standings: rows }) as unknown as Parameters<typeof standingsNote>[0];
  EQ(standingsNote(mk({ kind: "friends", playoff_teams: 6 })), "Top 6 make the playoffs");
  EQ(standingsNote(mk({ kind: "friends" })), "Regular season"); // no number: say nothing about it
  EQ(standingsNote(mk({ playoff_teams: 4 })), "Top 4 make the playoffs");
});

const FIRST_NOW = Date.parse("2027-01-04T12:00:00Z");
const ZONE = "America/New_York";

T("the first game is named in the reader's own zone: a week length after the start, or at the game time the commissioner picked", () => {
  EQ(firstGameLine({ week_hours: 48 }, FIRST_NOW, "en-US", ZONE), "The first game is Wed, Jan 6 at 7:00 AM EST.");
  EQ(firstGameLine({ week_hours: 48, game_time_utc: "20:00", first_game_at: "2027-01-06T20:00:00Z" }, FIRST_NOW, "en-US", ZONE), "The first game is Wed, Jan 6 at 3:00 PM EST.");
  EQ(firstGameLine({ week_hours: 48 }, FIRST_NOW, "en-US", "Europe/London"), "The first game is Wed, Jan 6 at 12:00 PM GMT.");
});

T("a live draft has its first game after the draft ends, at the picked time when there is one", () => {
  const live = { draft: { type: "live" } };
  EQ(firstGameLine({ week_hours: 48, rules: live }, FIRST_NOW, "en-US", ZONE), "The first game is 48 hours after the draft ends.");
  EQ(firstGameLine({ week_hours: 24, rules: live, game_time_utc: "20:00" }, FIRST_NOW, "en-US", ZONE), "The first game is 24 hours after the draft ends, at 3:00 PM EST.");
});

T("the start prompt carries the first game line", () => {
  OK(/The computer drafts every team right away\..*The first game is Wed/.test(draftStartPrompt(null, firstGameLine({ week_hours: 48 }, FIRST_NOW, "en-US", ZONE))));
  EQ(draftStartPrompt(null), draftStartPrompt(null, ""));
});
