// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  lobbySeatsLegend,
  lobbyActionAnswer,
  LOBBY_MEMBERS_SHOWN,
  LOBBY_TABS,
  lobbyCodeReady,
  lobbyCreateBlock,
  lobbyEmptyCopy,
  showLobbyTabs,
  lobbyCreateCard,
  lobbyFreeSeasonLine,
  lobbyGoneCopy,
  lobbyJoinLink,
  lobbyMembersShown,
  lobbyNormalizeCode,
  lobbyOpenSeatsLine,
  lobbyReasonMessage,
  lobbySeatsLine,
  lobbyShareMessage,
  lobbyStatusChip,
  lobbyStatusNote,
  lobbyTabHours,
  lobbyWeekNote,
  lobbyWeekOptions,
  lobbyWhoNote,
  type SimLobbyMember,
  type SimLobbyOptions,
} from "./simLobby";

const options = {
  ok: true, reason: "", is_premium: false, free_season_used: false, can_create: true, default_week_hours: 48, default_teams: 12,
  team_counts: [8, 10, 12, 14], name_max: 30, team_name_max: 40,
  week_hours: [{ hours: 24, label: "Fast", season_days: 17 }, { hours: 48, label: "Standard", season_days: 34 }, { hours: 72, label: "Slow", season_days: 51 }],
} as SimLobbyOptions;

const member = (i: number): SimLobbyMember => ({ team_name: `Team ${i}`, is_host: i === 0, is_you: i === 0 });

describe("simLobby copy", () => {
  it("builds the week options and note from the server's numbers", () => {
    expect(lobbyWeekOptions(options).map((o) => o.label)).toEqual(["24 hours", "48 hours", "72 hours"]);
    expect(lobbyWeekNote(48, 34)).toBe("48h: a 17 week season runs about 34 days.");
    expect(lobbyWeekOptions(null)).toEqual([]);
  });

  it("filters the public list by week length", () => {
    expect(LOBBY_TABS.map((t) => lobbyTabHours(t.key))).toEqual([0, 24, 48, 72]);
  });

  it("hides the week-length row only when the whole public list is empty", () => {
    expect(showLobbyTabs("all", [])).toBe(false);
    expect(showLobbyTabs("all", null)).toBe(false);
    expect(showLobbyTabs("all", [{}])).toBe(true);
    expect(showLobbyTabs("48", [])).toBe(true);
    expect(showLobbyTabs("48", null)).toBe(true);
  });

  it("reads seats, codes and links", () => {
    expect(lobbySeatsLine({ seats_open: 9, teams: 12 })).toBe("9 spots left of 12");
    expect(lobbySeatsLine({ seats_open: 1, teams: 12 })).toBe("1 spot left of 12");
    expect(lobbySeatsLine({ seats_open: 0, teams: 8 })).toBe("Full, 8 of 8 seats taken");
    expect(lobbyOpenSeatsLine(11)).toBe("11 open seats");
    expect(lobbyNormalizeCode(" k7q-x2m9 ")).toBe("K7QX2M");
    expect(lobbyCodeReady("k7qx2")).toBe(false);
    expect(lobbyCodeReady("k7qx2m")).toBe(true);
    expect(lobbyJoinLink("K7QX2M")).toBe("https://fantasydesk.app/join/K7QX2M");
    expect(lobbyShareMessage({ name: "Sunday Scaries", code: "K7QX2M" })).toContain("Code K7QX2M: https://fantasydesk.app/join/K7QX2M");
  });

  it("folds a long member list and keeps a short one whole", () => {
    const many = Array.from({ length: 12 }, (_, i) => member(i));
    expect(lobbyMembersShown(many, false)).toEqual({ shown: many.slice(0, LOBBY_MEMBERS_SHOWN), hidden: 6 });
    expect(lobbyMembersShown(many, true).hidden).toBe(0);
    expect(lobbyMembersShown(many.slice(0, 4), false).hidden).toBe(0);
  });

  it("states the free season and blocks an unnamed league", () => {
    expect(lobbyFreeSeasonLine(options)).toBe("Free season: unused");
    expect(lobbyFreeSeasonLine({ ...options, free_season_used: true })).toBe("Free season: used");
    expect(lobbyFreeSeasonLine({ ...options, is_premium: true })).toBe("Pro");
    // "Needs Pro" is only said to an account that cannot create.
    expect(lobbyCreateCard({ ...options, is_premium: true, can_create: true })).toMatchObject({ title: "Create a league", needsPro: false });
    expect(lobbyCreateCard({ ...options, is_premium: false, can_create: true })).toMatchObject({ title: "Create a league", needsPro: false });
    expect(lobbyCreateCard({ ...options, is_premium: false, free_season_used: true, can_create: false })).toMatchObject({ title: "Creating a league needs Pro", needsPro: true });
    expect(lobbyCreateBlock("  ")).not.toBeNull();
    expect(lobbyCreateBlock("Sunday Scaries")).toBeNull();
  });

  it("says waiting or started, and what AI GMs do", () => {
    const base = { started: false, ai_seats: 10, is_host: true, can_start: true };
    expect(lobbyStatusChip({ started: false })).toBe("Waiting");
    expect(lobbyStatusChip({ started: true })).toBe("Started");
    expect(lobbyStatusNote(base)).toBe("Starting locks the lobby. 10 AI GMs fill the empty seats.");
    expect(lobbyStatusNote({ ...base, can_start: false })).toMatch(/needs 2 teams/);
    expect(lobbyStatusNote({ ...base, is_host: false })).toMatch(/Waiting for the commissioner/);
    expect(lobbyStatusNote({ ...base, started: true, ai_seats: 1 })).toBe("League started. 1 AI GM holds the empty seat.");
    expect(lobbyStatusNote({ ...base, started: true, ai_seats: 0 })).toBe("League started. Every seat has a manager.");
    expect(lobbySeatsLine({ seats_open: 4, teams: 8, started: true })).toBe("Started, 8 teams");
  });

  it("has a message for every reason the backend sends", () => {
    for (const r of ["lobby_not_found", "lobby_full", "already_joined", "host_cannot_leave", "not_host", "lobby_limit_reached", "premium_required", "sim_storage_unavailable", "not_enough_members", "lobby_started", "lobby_not_started", "not_member", "game_limit_reached", "sim_busy"]) {
      expect(lobbyReasonMessage(r)).not.toBe(lobbyReasonMessage("nope"));
    }
  });

  it("says a deleted league was deleted, and a bad code does not match", () => {
    expect(lobbyGoneCopy("deleted").title).toBe("This league was deleted");
    expect(lobbyGoneCopy("deleted").subtitle).toMatch(/commissioner deleted/);
    expect(lobbyGoneCopy("never_found").title).toBe("League not found");
    expect(lobbyGoneCopy("never_found").subtitle).toBe(lobbyReasonMessage("lobby_not_found"));
  });

  it("uses no em-dash, emoji or ellipsis in any copy", () => {
    const text = [
      lobbyWhoNote("invite"), lobbyWhoNote("public"), lobbyWeekNote(24, 17), lobbySeatsLine({ seats_open: 0, teams: 8 }),
      lobbyShareMessage({ name: "A", code: "K7QX2M" }), lobbyStatusNote({ started: false, ai_seats: 4, is_host: true, can_start: true }), lobbyStatusNote({ started: false, ai_seats: 4, is_host: true, can_start: false }), lobbyStatusNote({ started: true, ai_seats: 4, is_host: true, can_start: false }), lobbyEmptyCopy("all").title, lobbyEmptyCopy("all").subtitle,
      lobbyEmptyCopy("48").title, lobbyEmptyCopy("48").subtitle, lobbyFreeSeasonLine(options), lobbyCreateBlock(""),
      ...["lobby_not_found", "lobby_full", "already_joined", "host_cannot_leave", "not_host", "lobby_limit_reached", "premium_required", "sim_storage_unavailable", "not_enough_members", "lobby_started", "lobby_not_started", "not_member", "game_limit_reached", "sim_busy", "x"].map(lobbyReasonMessage),
      readFileSync(join(process.cwd(), "src", "lib", "simLobby.ts"), "utf8").split("\n").filter((l) => !l.trim().startsWith("//") && !l.trim().startsWith("*") && !l.trim().startsWith("/*")).join("\n"),
    ].join("\n");
    expect(text).not.toMatch(/—|…|\p{Extended_Pictographic}/u);
  });

  it("already joined with no lobby reads the lobby once; any other answer is left alone", async () => {
    const lobby = { code: "K7QX2M" } as never;
    const read = async () => ({ ok: true, reason: "", lobby });
    expect((await lobbyActionAnswer({ ok: false, reason: "already_joined" }, read)).lobby).toBe(lobby);
    const joined = { ok: true, reason: "", lobby: { code: "OTHER1" } as never };
    expect(await lobbyActionAnswer(joined, read)).toBe(joined);
    const full = { ok: false, reason: "lobby_full" };
    expect(await lobbyActionAnswer(full, read)).toBe(full);
  });
});

describe("the seat legend", () => {
  it("says how many people and how many AI hold the seats", () => {
    expect(lobbySeatsLegend({ seats_filled: 3, ai_seats: 9 })).toBe("3 people, 9 AI");
    expect(lobbySeatsLegend({ seats_filled: 1, ai_seats: 11 })).toBe("1 person, 11 AI");
    expect(lobbySeatsLegend({ seats_filled: 12, ai_seats: 0 })).toBe("12 people, 0 AI");
  });
});
