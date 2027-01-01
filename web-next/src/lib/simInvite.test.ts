import { describe, expect, it } from "vitest";

import {
  INVITE_FEATURES,
  inviteCanJoin,
  inviteCanRetry,
  inviteFacts,
  inviteHostLine,
  inviteLeagueName,
  inviteSeats,
  inviteStateCopy,
  invitePreviewAnswer,
  inviteTeamName,
  inviteView,
  type SimInvite,
} from "./simInvite";

const invite = (over: Partial<SimInvite> = {}): SimInvite => ({
  status: "open", league_name: "Sunday Crew", host_team: "Harbor Foxes", teams: 10, seats_filled: 4,
  seats: [{ team_name: "Harbor Foxes" }, { team_name: "A" }, { team_name: null }, { team_name: "B" }],
  starts_text: "Starts when the commissioner starts it", week_hours: 48, week_text: "A new week every 2 days", season_text: "Full season with playoffs", ...over,
});

describe("invitePreviewAnswer", () => {
  it("reads the status codes the page has to tell apart", () => {
    expect(invitePreviewAnswer(429, {})).toEqual({ ok: false, reason: "busy" });
    expect(invitePreviewAnswer(404, null)).toEqual({ ok: false, reason: "unavailable" });
    expect(invitePreviewAnswer(503, null)).toEqual({ ok: false, reason: "network" });
    expect(invitePreviewAnswer(200, null).reason).toBe("network");
    expect(invitePreviewAnswer(200, { ok: true, reason: "", invite: invite() }).ok).toBe(true);
  });
});

describe("inviteView", () => {
  it("maps every answer to one page", () => {
    expect(inviteView({ ok: true, reason: "", invite: invite() })).toBe("open");
    expect(inviteView({ ok: true, reason: "", invite: invite({ status: "full" }) })).toBe("full");
    expect(inviteView({ ok: true, reason: "", invite: invite({ status: "started" }) })).toBe("started");
    expect(inviteView({ ok: true, reason: "", invite: invite({ status: "closed" }) })).toBe("gone");
    expect(inviteView({ ok: false, reason: "lobby_not_found", invite: { status: "not_found" } })).toBe("gone");
    expect(inviteView({ ok: false, reason: "network" })).toBe("offline");
    expect(inviteView({ ok: false, reason: "sim_storage_unavailable" })).toBe("offline");
    expect(inviteView({ ok: false, reason: "busy" })).toBe("busy");
    expect(inviteView({ ok: false, reason: "unavailable" })).toBe("unavailable");
  });
  it("only an open league offers a join, and only a lost connection or a busy server offers Try again", () => {
    expect(inviteCanJoin("open")).toBe(true);
    expect(["full", "started", "gone", "offline"].some((v) => inviteCanJoin(v as never))).toBe(false);
    expect(inviteCanRetry("offline") && inviteCanRetry("busy")).toBe(true);
    expect(inviteCanRetry("gone") || inviteCanRetry("full")).toBe(false);
  });
});

describe("what the card says", () => {
  it("names the host, or says a friend when the name is hidden", () => {
    expect(inviteHostLine(invite())).toBe("Harbor Foxes saved you a seat in their league.");
    expect(inviteHostLine(invite({ host_team: null }))).toBe("A friend saved you a seat in their league.");
    expect(inviteLeagueName(invite({ league_name: null }))).toBe("A Fantasy Sim league");
  });
  it("draws every seat for 8 to 14 teams: taken ones first, then open", () => {
    for (const teams of [8, 10, 12, 14]) {
      const seats = inviteSeats(invite({ teams }));
      expect(seats).toHaveLength(teams);
      expect(seats.filter((s) => s.open)).toHaveLength(teams - 4);
    }
    expect(inviteSeats(invite())[2].label).toBe("Hidden name");
  });
  it("gives three fact lines in plain words", () => {
    expect(inviteFacts(invite()).map((f) => `${f.strong ?? ""} ${f.text}`.trim())).toEqual([
      "4 of 10 seats taken", "Starts when the commissioner starts it", "Full season with playoffs, a new week every 2 days",
    ]);
  });
  it("every state has its own words, and no em-dash or emoji", () => {
    const texts: string[] = [];
    for (const v of ["full", "started", "gone", "busy", "unavailable", "offline"] as const) {
      const c = inviteStateCopy(v, invite());
      texts.push(c.title, c.body);
    }
    texts.push(...INVITE_FEATURES.flatMap((f) => [f.title, f.body]));
    for (const t of texts) {
      expect(t).not.toMatch(/—|\p{Extended_Pictographic}/u);
      expect(t).not.toMatch(/Retry/);
    }
    expect(inviteStateCopy("full", invite()).title).toBe("Sunday Crew is full");
  });
  it("a new person's team is named after their username, else the server picks", () => {
    expect(inviteTeamName("@maple")).toBe("maple's Team");
    expect(inviteTeamName(null)).toBe("");
  });
  it("has the four cards and no real player or team names", () => {
    expect(INVITE_FEATURES.map((f) => f.key)).toEqual(["start", "trade", "season", "live"]);
  });
  it("never says the draft is under way, and points at the only way in: a team the commissioner opens", () => {
    const c = inviteStateCopy("started", invite());
    expect(c.body).not.toMatch(/under way|draft/i);
    expect(c.body).toMatch(/commissioner opens/);
  });
  it("a started league with a team the commissioner opened offers the join, and the rules show as lines", () => {
    const started = invite({ status: "started", seats_open: 1, rules: ["Scoring: PPR", "Automatic, the computer drafts"] });
    expect(inviteView({ ok: true, reason: "", invite: started })).toBe("open");
    expect(inviteView({ ok: true, reason: "", invite: invite({ status: "started", seats_open: 0 }) })).toBe("started");
    expect(inviteFacts(started).slice(3).map((f) => f.text)).toEqual(["Scoring: PPR", "Automatic, the computer drafts"]);
  });
});
