// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  LOBBY_MEMBERS_SHOWN,
  LOBBY_TABS,
  lobbyCodeReady,
  lobbyCreateBlock,
  lobbyEmptyCopy,
  lobbyFreeSeasonLine,
  lobbyJoinLink,
  lobbyMembersShown,
  lobbyNormalizeCode,
  lobbyOpenSeatsLine,
  lobbyReasonMessage,
  lobbySeatsLine,
  lobbyShareMessage,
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
    expect(lobbyWeekOptions(options).map((o) => o.label)).toEqual(["24h Fast", "48h Standard", "72h Slow"]);
    expect(lobbyWeekNote(48, 34)).toBe("48h: a 17 week season runs about 34 days.");
    expect(lobbyWeekOptions(null)).toEqual([]);
  });

  it("filters the public list by week length", () => {
    expect(LOBBY_TABS.map((t) => lobbyTabHours(t.key))).toEqual([0, 24, 48, 72]);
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
    expect(lobbyCreateBlock("  ")).not.toBeNull();
    expect(lobbyCreateBlock("Sunday Scaries")).toBeNull();
  });

  it("has a message for every reason the backend sends", () => {
    for (const r of ["lobby_not_found", "lobby_full", "already_joined", "host_cannot_leave", "not_host", "lobby_limit_reached", "premium_required", "sim_storage_unavailable"]) {
      expect(lobbyReasonMessage(r)).not.toBe(lobbyReasonMessage("nope"));
    }
  });

  it("uses no em-dash, emoji or ellipsis in any copy", () => {
    const text = [
      lobbyWhoNote("invite"), lobbyWhoNote("public"), lobbyWeekNote(24, 17), lobbySeatsLine({ seats_open: 0, teams: 8 }),
      lobbyShareMessage({ name: "A", code: "K7QX2M" }), lobbyEmptyCopy("all").title, lobbyEmptyCopy("all").subtitle,
      lobbyEmptyCopy("48").title, lobbyEmptyCopy("48").subtitle, lobbyFreeSeasonLine(options), lobbyCreateBlock(""),
      ...["lobby_not_found", "lobby_full", "already_joined", "host_cannot_leave", "not_host", "lobby_limit_reached", "premium_required", "sim_storage_unavailable", "x"].map(lobbyReasonMessage),
      readFileSync(join(process.cwd(), "src", "lib", "simLobby.ts"), "utf8").split("\n").filter((l) => !l.trim().startsWith("//") && !l.trim().startsWith("*") && !l.trim().startsWith("/*")).join("\n"),
    ].join("\n");
    expect(text).not.toMatch(/—|…|\p{Extended_Pictographic}/u);
  });
});
