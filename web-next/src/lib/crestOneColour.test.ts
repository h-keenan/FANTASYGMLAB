// @vitest-environment node
import assert from "node:assert/strict";
import { describe, it } from "vitest";

import { placeButton } from "./headerPlace.ts";
import { buildSwitcher, simLeagueInfo, type SwitcherSources } from "./placeSwitcher.ts";
import { crestArt, crestSeat, crestSlotLook, personCrestSeed } from "./simCrest.ts";
import type { SimGameLite } from "./simGame.ts";
import { homeRows, homeTurn, leagueCrest, lobbyCrest, type HomeSources } from "./simHomePage.ts";
import { inviteSeats } from "./simInvite.ts";
import type { LeagueSummary } from "./simLeagues.ts";
import type { SimLobby } from "./simLobby.ts";

/** What a team's shield is filled with, from the name and the seat a place was given. */
const fill = (name: string, seat: string | number | null | undefined) => crestArt("team", name, name, 32, seat).fill;

const league = (over: Partial<LeagueSummary> = {}): LeagueSummary => ({
  id: "L1", name: "Sunday Crew", ranked: false, status: "playing", teams: 12, season_days: 17, cadence_hours: 48, people: 6, ai_seats: 6, seats_open: 0,
  opens_at: null, starts_at: null, game_time_utc: "01:00", is_member: true, team_name: "Harbor Foxes", team_id: "5", name_hidden: false, day: 3, next_due_at: null,
  kind: "friends", ...over,
});

const lobby = (over: Partial<SimLobby> = {}): SimLobby =>
  ({
    code: "ABC234", name: "Sunday Crew", visibility: "invite", week_hours: 48, week_label: "Standard", season_days: 17, teams: 12, seats_filled: 3, seats_open: 9,
    is_host: false, is_member: true, started: false, ai_seats: 9, can_start: false, crest_slot: 3,
    members: [
      { team_name: "Host FC", is_host: true, is_you: false, crest_slot: 1 },
      { team_name: "Pine Wolves", is_host: false, is_you: false, crest_slot: 2 },
      { team_name: "Harbor Foxes", is_host: false, is_you: true, crest_slot: 3 },
    ],
    ...over,
  }) as SimLobby;

const game = (over: Partial<SimGameLite["settings"]> = {}): SimGameLite =>
  ({
    id: "G1", seed: 9, engine_version: "1", settings: { teams: 12, mode: "redraft", user_slot: 7, ...over }, status: "in_season", current_week: 2, difficulty: "normal",
    grade_letter: null, event_count: 3, created_at: "2027-01-01T00:00:00Z", updated_at: "2027-01-02T00:00:00Z",
  }) as SimGameLite;

const off: HomeSources = { daily: { status: "off" }, gauntlet: { status: "off" }, ranked: { status: "off" }, lobbies: { status: "off" }, leagues: { status: "off" }, myLobbies: { status: "off" }, offers: {}, gaps: {}, away: {} };

describe("one team, one colour on every screen", () => {
  it("a team keeps its colour from the lobby (slot) through the invite and into the season (team id)", () => {
    const inLobby = lobbyCrest(lobby());
    const onInvite = inviteSeats({ status: "open", teams: 12, seats: [{ team_name: "Harbor Foxes", crest_slot: 3 }] })[0];
    const inSeason = leagueCrest(league({ team_id: "3" }));
    assert.equal(fill(inLobby.name, inLobby.seat), fill("Harbor Foxes", onInvite.slot));
    assert.equal(fill(inLobby.name, inLobby.seat), fill(inSeason.name, inSeason.seat));
    assert.equal(crestSeat(inLobby.seat), crestSeat(inSeason.seat));
    // A league that was made but has not dealt its seats yet carries your slot, which is the id you are about to get.
    assert.equal(leagueCrest(league({ team_id: null, crest_slot: 3 })).seat, 3);
  });

  it("the hub row, the Your turn item, the place switcher and the header button draw the same team crest", () => {
    const l = league({ team_id: "5", team_name: "Harbor Foxes", status: "playing" });
    const sources: HomeSources = { ...off, leagues: { status: "on", data: [l] }, offers: { L1: 2 } };
    const row = homeRows([], sources).find((r) => r.key === "league:L1")!;
    const turn = homeTurn([], sources).find((t) => t.key === "trade:L1")!;
    const sw: SwitcherSources = { leagues: { status: "on", data: [l] }, games: { status: "on", data: [] }, leaguesFailed: false, offers: { L1: 2 } };
    const place = { kind: "simLeague" as const, id: "L1", section: "home" as const };
    const picked = buildSwitcher({ place, leagues: [], sources: sw, query: "", sport: null }).sim.find((r) => r.key === "league:L1")!;
    const button = placeButton(place, { simName: "Sunday Crew", simKind: "friends", simCrest: simLeagueInfo(sw, "L1")!.crest });
    const want = fill("Harbor Foxes", 5);
    assert.equal(fill(row.crest, row.crestSeat), want);
    assert.equal(fill(turn.crest.name, turn.crest.seat), want);
    assert.equal(fill(picked.crest.seed, picked.crest.seat), want);
    assert.equal(fill(button.crest.seed, button.crest.seat), want);
    assert.equal(want, crestSlotLook(5).fill);
  });

  it("a friend lobby row in the hub uses your own slot and team name, the same as the lobby page", () => {
    const sources: HomeSources = { ...off, myLobbies: { status: "on", data: [lobby()] } };
    const row = homeRows([], sources)[0];
    assert.equal(row.crest, "Harbor Foxes");
    assert.equal(fill(row.crest, row.crestSeat), crestSlotLook(3).fill);
  });

  it("a solo game's hub crest is the colour of its own team id in the game", () => {
    const g = game({ user_slot: 7 });
    const row = homeRows([g], off)[0];
    const inGame = crestSeat(String(g.settings.user_slot)); // the game answers your team id as the slot string
    assert.equal(crestSeat(row.crestSeat), inGame);
    assert.equal(fill(row.crest, row.crestSeat), crestSlotLook(7).fill);
    const drafting = homeTurn([{ ...g, status: "drafting" }], off)[0];
    assert.equal(crestSeat(drafting.crest.seat), inGame);
  });

  it("a name that is hidden falls back to the league's name, and the seat still holds", () => {
    const c = leagueCrest(league({ name_hidden: true, team_id: "9" }));
    assert.equal(c.name, "Sunday Crew");
    assert.equal(crestSeat(c.seat), 9);
  });

  it("twelve teams in a league are twelve colours from the lobby on", () => {
    const fills = Array.from({ length: 12 }, (_, i) => fill(`Team ${i}`, i + 1));
    assert.equal(new Set(fills).size, 12);
  });

  it("a person has one colour wherever they show, whatever case or spacing the page gives", () => {
    const seeds = ["HarborFan", " harborfan ", "harborfan"].map((u) => personCrestSeed(u, "Some Team"));
    assert.equal(new Set(seeds).size, 1);
    const colours = seeds.map((s) => crestArt("person", s, "H", 28).fill);
    assert.equal(new Set(colours).size, 1);
    assert.equal(personCrestSeed(null, " Team Name "), "team name"); // nobody with a username: the name shown
  });
});
