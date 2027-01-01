import { describe, expect, it } from "vitest";

import { simAccordionRowModel, simMoveNotes, simMoveSpecs } from "./simMove";
import { simAddLabel, simClaimsNote, simClaimsShort, SOLO_CAPS, simCapsFrom } from "./simSource";
import type { SimGamePlayer } from "./simGame";
import {
  isRealCode,
  realCreateBlock,
  realEnvelope,
  realLobby,
  realLockLine,
  realOptionsOn,
  realPointsLine,
  realStartLine,
  realClaimsText,
  realKickoffText,
  realRowLine,
  realWeekLines,
  realWeekShort,
  type RealBlock,
  type RealLobbyRaw,
  type RealPlayerWeek,
  type RealOptions,
} from "./simReal";

const NO_DASH = /[\u2014\u2013]/;
const block: RealBlock = { season: 2027, layout: { teams: 8, regular_weeks: 14, playoff_teams: 4, first_playoff_week: 15, last_week: 16, byes: 0, text: "8 teams.", rules: [{ key: "ties", text: "Ties stand." }] }, status: "filling", first_kickoff_at: "2027-09-10T00:20:00Z", can_start_until: "2027-09-10T00:20:00Z", min_age: 13 };
const raw = { code: "0K7QX2MPQRS", name: "Sunday", teams: 8, seats_filled: 1, seats_open: 7, real: block } as unknown as RealLobbyRaw;
const player = (over: Record<string, unknown> = {}) => ({ id: "00-1", name: "Pat Nacua", pos: "WR", team: "LAR", age: 26, bye_week: 11, status: "healthy", out_weeks: 0, squad: "roster", ...over }) as unknown as SimGamePlayer & RealPlayerWeek;

describe("real league lobby mapping", () => {
  it("reads a stranger's preview as not a member and nothing started, with the chip NFL weeks", () => {
    const lobby = realLobby(raw);
    expect(lobby).toMatchObject({ is_member: false, started: false, members: [], week_hours: 0, week_label: "NFL weeks", real_kind: true, ai_seats: 7 });
  });
  it("moves real_league into lobby", () => {
    expect(realEnvelope({ ok: true, reason: "", real_league: raw }).lobby?.code).toBe("0K7QX2MPQRS");
    expect(realEnvelope({ ok: false, reason: "age_needed", message: "x" }).lobby).toBeUndefined();
  });
  it("tells a real code from a sim code", () => {
    expect(isRealCode("0K7QX2MPQRS")).toBe(true);
    expect(isRealCode("K7QX2M")).toBe(false);
  });
  it("shows the choice only when the server answered the options", () => {
    expect(realOptionsOn(null)).toBe(false);
    expect(realOptionsOn({ ok: true, reason: "", fields: [], team_counts: [8] } as unknown as RealOptions)).toBe(true);
  });
  it("says why a league cannot be made", () => {
    expect(realCreateBlock({ open: false, message: "Not out yet." } as RealOptions)).toBe("Not out yet.");
    expect(realCreateBlock({ open: true, can_create: false } as RealOptions)).toContain("needs Pro");
    expect(realCreateBlock({ open: true, can_create: true } as RealOptions)).toBeNull();
    expect(realStartLine(block)).toContain("before the first kickoff");
  });
});

describe("a real player's week", () => {
  it("says locked, bye, points state in plain words", () => {
    expect(realLockLine(player())).toBeNull();
    expect(realLockLine(player({ locked: true, kickoff_at: "2027-09-12T17:00:00Z" }))).toMatch(/^Locked since kickoff/);
    expect(realLockLine(player({ locked: false, kickoff_at: "2027-09-12T17:00:00Z" }))).toMatch(/^Locks at kickoff/);
    expect(realLockLine(player({ locked: false, bye: true }))).toBe("Bye week");
    expect(realPointsLine(player({ points_state: "not_played" }))).toBe("Not played yet");
    expect(realPointsLine(player({ points_state: "provisional", points: 12.34 }))).toBe("12.3 points, provisional");
  });
  it("draws no projection or grade on a real player's row", () => {
    const model = simAccordionRowModel(player({ locked: true, kickoff_at: "2027-09-12T17:00:00Z", points_state: "not_played", nfl_status: "Out" }));
    expect(model.metaParts.some((m) => m.key === "proj" || m.text.startsWith("PROJ"))).toBe(false);
    expect(model.metaParts.map((m) => m.key)).toEqual(expect.arrayContaining(["lock", "nfl"]));
    expect(model.gradeTile).toBeNull();
    expect(simAccordionRowModel(player({ projection: 12 })).metaParts.some((m) => m.key === "proj")).toBe(true);
  });
  it("a locked player cannot be swapped or cut and says why", () => {
    const input = { player: player({ locked: true }), swapTargets: [{ index: 0, label: "WR1", current: null }], canCut: true } as unknown as Parameters<typeof simMoveSpecs>[0];
    expect(simMoveSpecs(input).map((s) => s.kind)).toEqual([]);
    expect(simMoveNotes(input)[0]).toContain("game has started");
    expect(simMoveSpecs({ ...input, player: player({ locked: false }) } as typeof input).map((s) => s.kind)).toEqual(["swap", "cut"]);
  });
});

describe("real week words", () => {
  const caps = simCapsFrom({ kind: "league", real: true, waiver_mode: "worst", real_week: { week: 3, phase: "before_kickoff", text: "Week 3 starts.", points_note: "No live play-by-play.", attribution: "x", live_scores: false, claims_run_text: "Claims run on Wednesday, October 1 at 6:00 AM Eastern.", waiting: [] } });
  it("lists the banner lines and the claims text", () => {
    expect(realWeekLines(caps.real_week)).toEqual(["Week 3 starts.", "No live play-by-play.", "Claims run on Wednesday, October 1 at 6:00 AM Eastern."]);
    expect(realWeekLines(undefined)).toEqual([]);
    expect(simClaimsNote(caps)).toContain("Claims run on Wednesday");
    expect(simClaimsShort(caps)).toBe("Run Wednesday, after the week settles.");
    expect(simClaimsShort(SOLO_CAPS)).toBe("Resolve at Advance, worst record first.");
  });
  it("adds no dashes", () => {
    for (const t of [simClaimsNote(caps), realStartLine(block), realLockLine(player({ locked: true }))!]) expect(NO_DASH.test(t)).toBe(false);
  });
});

describe("the week in one line, in the viewer's own time", () => {
  const state = { week: 6, phase: "games", text: "Week 6 games are being played.", short: "Week 6 games are on. Points show after each game.", points_note: "No live play-by-play.", attribution: "", live_scores: false, waiting: [], claims_run_at: "2027-10-13T10:00:00Z", claims_run_text: "Claims run on Wednesday, October 13 at 6:00 AM Eastern." } as const;
  it("says one short line about right now", () => {
    expect(realWeekShort(state as never)).toBe("Week 6 games are on. Points show after each game.");
  });
  it("writes kickoff and claims times from the moment, not from the server's Eastern text", () => {
    expect(realClaimsText(state as never)).toContain(realKickoffText(state.claims_run_at));
    expect(realClaimsText(state as never)).not.toMatch(/Eastern/);
    expect(realWeekShort({ ...state, phase: "before_kickoff", first_kickoff_at: "2027-09-10T00:20:00Z" } as never)).toContain(realKickoffText("2027-09-10T00:20:00Z"));
    expect(realWeekLines(state as never).join(" ")).not.toMatch(/Eastern/);
  });
});

describe("the button on a free agent", () => {
  it("says Claim when his game has started or he was just released, Add otherwise, and always Add outside a real league", () => {
    const caps = { ...SOLO_CAPS, real: true, pickups: true };
    expect(simAddLabel(caps, {})).toBe("Add");
    expect(simAddLabel(caps, { locked: true })).toBe("Claim");
    expect(simAddLabel(caps, { on_waivers: true })).toBe("Claim");
    expect(simAddLabel({ ...caps, pickups: false }, {})).toBe("Claim");
    expect(simAddLabel(SOLO_CAPS, { locked: true })).toBe("Add");
  });
});

describe("one clear second line on a real row", () => {
  it("is short and says what matters", () => {
    expect(realRowLine({ bye: true })).toBe("Bye");
    expect(realRowLine({ locked: true, kickoff_at: "2027-09-12T17:00:00Z" })).toMatch(/ · Locked$/);
    expect(realRowLine({ locked: false, kickoff_at: "2027-09-12T17:00:00Z" })).toBe(realKickoffText("2027-09-12T17:00:00Z"));
    expect(realRowLine({ locked: true, points_state: "provisional", points: 4.3 })).toBe("4.3 pts, not final yet");
    expect(realRowLine({ locked: true, points_state: "final", points: 4.3 })).toBe("4.3 pts");
    expect(realRowLine({})).toBeNull();
  });
  it("shows Bye N only in the week of the bye or the week before", () => {
    const row = (week: number) => simAccordionRowModel({ id: "1", name: "A", pos: "WR", team: "LAR", age: 26, bye_week: 8, status: "healthy", out_weeks: 0, squad: "roster", locked: false, bye: false, kickoff_at: "2027-09-12T17:00:00Z" } as never, { week, real: true }).metaParts.map((m) => m.key);
    expect(row(3)).not.toContain("bye");
    expect(row(7)).toContain("bye");
    expect(row(8)).toContain("bye");
  });
});
