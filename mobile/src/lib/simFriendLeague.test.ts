import assert from 'node:assert/strict';
import test from 'node:test';

import {
  FRIEND_CREATE_NOTE, FRIEND_DRAFTING_BODY, FRIEND_DRAFT_LIST_NOTE, FRIEND_DRAFT_LOCKED, FRIEND_DRAFT_RULE, FRIEND_LEAVE_PROMPT, FRIEND_LEFT_BODY, FRIEND_NOT_RANKED, FRIEND_UNAVAILABLE,
  friendChangeLines, friendChangedValues, friendChipLines, friendChoiceText, friendControl, friendEditBody, friendEditOutcome, friendFieldOptions, friendHostLine, friendInitialValues,
  friendIsStale, friendLastText, friendLeaguePath, friendLineupStatus, friendLineupTitle, friendListLine, friendListTag, friendLobbyWeekNote, friendOptionsOn, friendParseValue,
  friendPlayerLine, friendPoolScoring, friendReasonMessage, friendRefusal, friendStage, friendSummaryLine, friendThisWeekTitle, friendTonightText, friendWeekLine, isFriendLeague,
  lobbyCodeForLeague, lobbyIsFriend, lobbyOpenTarget,
} from './simFriendLeague.ts';
import {
  FRIEND_CHANGES, FRIEND_LOBBY_OPTIONS, FRIEND_OPTIONS, FRIEND_SETTINGS_VIEW, LEAGUE_HOME_PLAYING, LOBBY_AS_HOST, LOBBY_AS_VISITOR, LOBBY_DRAFTING, LOBBY_OWN_COPY, LOBBY_PLAYING,
} from './simFriendFixtures.ts';
import { lobbyReasonMessage } from './simLobby.ts';

const T = test;
const EQ = (a: unknown, b: unknown) => assert.deepEqual(a, b);
const OK = (v: unknown, msg?: string) => {
  if (!v) assert.fail(msg ?? 'expected a true value');
};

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
  EQ(friendThisWeekTitle(day.league), "This week, week 3");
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
  EQ(friendHostLine({ is_host: true, host_team: "X" }), "You are the host");
  EQ(friendHostLine({ is_host: false, host_team: "Sunday Crew" }), "Host: Sunday Crew");
  EQ(friendHostLine({ is_host: false, host_team: null }), "");
  EQ(isFriendLeague({ kind: "friends" }), true);
  EQ(isFriendLeague({}), false);
});

T("the leave confirmation says an AI GM takes over and it cannot be undone", () => {
  OK(/AI GM takes over/.test(FRIEND_LEAVE_PROMPT) && /cannot take it back/.test(FRIEND_LEAVE_PROMPT));
});

T("the draft rule says it runs by itself from everyone's list and the order is random", () => {
  OK(/by itself/.test(FRIEND_DRAFT_RULE) && /everyone's draft list/.test(FRIEND_DRAFT_RULE) && /random/.test(FRIEND_DRAFT_RULE));
});

T("no added line has a dash or an emoji", () => {
  const all = [FRIEND_DRAFT_RULE, FRIEND_DRAFT_LIST_NOTE, FRIEND_DRAFTING_BODY, FRIEND_LEAVE_PROMPT, FRIEND_CREATE_NOTE, FRIEND_NOT_RANKED, FRIEND_UNAVAILABLE, FRIEND_DRAFT_LOCKED, FRIEND_LEFT_BODY].join("\n");
  OK(!/[–—]/.test(all));
  OK(!/\p{Extended_Pictographic}/u.test(all));
});
