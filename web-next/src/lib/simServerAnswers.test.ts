import { describe, expect, it } from "vitest";

import { commissionerRows } from "./simFriendCommissioner";
import { friendReasonMessage, friendStage } from "./simFriendLeague";
import { visitorSeatStage } from "./simFriendRules";
import { offerLine, tradeSections, tradesClosedLine } from "./simFriendTrades";
import { asDaily, dailyCardKind, dailyReasonMessage } from "./simDaily";
import { asDay, asLobby, leagueGoneTitle, leagueReasonMessage, leagueScreen } from "./simLeagues";
import { lobbyReasonMessage } from "./simLobby";
import { SERVER_ANSWERS as A } from "./simServerAnswers";

// The answers in simServerAnswers.ts come from the real routes (scripts/sim_page_fixtures.py); these tests read them with the pages' own helpers.
// Mobile twin of this file: mobile/src/lib/simServerAnswers.test.ts (node:test).

const ANSWERS = A as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const GENERIC = "Something went wrong. Try again.";

function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => strings(v, out));
  return out;
}

describe("real answers, read the way the pages read them", () => {
  it("never carry a dash or the old word for the commissioner in any sentence", () => {
    for (const [name, answer] of Object.entries(ANSWERS)) {
      for (const text of strings(answer)) {
        expect(text, name).not.toMatch(/—|–/);
        expect(text, name).not.toMatch(/\bhost\b/i);
      }
    }
  });

  it("send a league page its screen: lobby before the start, day while playing, final at the end, gone for a stranger", () => {
    expect(leagueScreen(ANSWERS.ranked_home_visitor)).toBe("lobby");
    expect(leagueScreen(ANSWERS.ranked_home_lobby_member)).toBe("lobby");
    expect(leagueScreen(ANSWERS.league_home_starting)).toBe("lobby");
    for (const name of ["ranked_home_day1", "ranked_home_versus_person", "league_home_week1_host", "league_home_paused_host", "league_home_playoffs"]) {
      expect(leagueScreen(ANSWERS[name]), name).toBe("day");
      expect(asDay(ANSWERS[name]), name).not.toBeNull();
    }
    for (const name of ["ranked_home_complete", "league_home_complete"]) expect(leagueScreen(ANSWERS[name]), name).toBe("final");
    for (const name of ["league_home_not_member", "ranked_home_not_member"]) expect(leagueScreen(ANSWERS[name]), name).toBe("gone");
    expect(asLobby(ANSWERS.league_home_starting)?.lobby.seats.length).toBeGreaterThan(0);
  });

  it("tell somebody the commissioner removed, or an AI GM took the seat of, so on the league page, not 'not found'", () => {
    for (const name of ["league_home_removed", "league_home_handed_to_ai"]) {
      const res = ANSWERS[name];
      expect(leagueScreen(res), name).toBe("gone");
      expect(leagueGoneTitle(res.reason), name).toBe("You are not in this league");
      expect(leagueReasonMessage(res.reason, res.message), name).toBe(res.message);
    }
    expect(leagueGoneTitle(ANSWERS.league_home_not_member.reason)).toBe("League not found");
  });

  it("tell somebody the commissioner removed so on the lobby page, and keep 'you left' for a seat handed to an AI GM", () => {
    const removed = ANSWERS.lobby_removed.lobby;
    const handed = ANSWERS.lobby_handed_to_ai.lobby;
    expect(removed.removed).toBe(true);
    expect(friendStage(removed)).not.toBe("left");
    expect(visitorSeatStage(removed)).toBe("removed");
    expect(friendStage(handed)).toBe("left");
    expect(visitorSeatStage(handed)).not.toBe("removed");
  });

  it("give every refusal words a person can read", () => {
    for (const [name, res] of Object.entries(ANSWERS)) {
      if (res.ok !== false || !res.reason) continue;
      const text = name.startsWith("lobby_") ? friendReasonMessage(res.reason, res.message) : leagueReasonMessage(res.reason, res.message);
      if (name.startsWith("lobby_")) expect(lobbyReasonMessage(res.reason) + text, name).not.toBe("");
      if (name === "ranked_profile_unknown") continue; // the profile page has its own "gone" screen
      expect(text, name).not.toBe("");
      expect(text, name).not.toMatch(/[a-z]+_[a-z]+/);
      if (name.startsWith("league_") || name.startsWith("ranked_")) expect(text, name).not.toBe(GENERIC);
    }
  });

  it("fill the commissioner rows and the trade lists without a gap", () => {
    for (const name of ["league_home_week1_host", "league_home_paused_host", "league_home_host_tools", "league_home_new_commissioner"]) {
      const rows = commissionerRows(ANSWERS[name].friend.commissioner, Date.parse("2027-01-04T12:00:00Z"), "en-US", "UTC");
      expect(rows.length, name).toBe(5);
      for (const row of rows) expect(row.value, `${name} ${row.key}`).not.toBe("");
    }
    for (const [name, centre] of Object.entries(ANSWERS)) {
      if (!name.startsWith("trades_") || centre.ok === false) continue;
      for (const section of tradeSections(centre)) for (const offer of section.offers) expect(offerLine(offer), `${name} ${offer.id}`).not.toBe("");
      if (!centre.open) expect(tradesClosedLine(centre), name).not.toBe("");
    }
  });

  it("read every Daily Season answer, in all three modes", () => {
    for (const [name, res] of Object.entries(ANSWERS)) {
      if (!/^daily_(takeover|rescue|draft|signed|next)/.test(name) || /board|pick_screen/.test(name)) continue;
      const today = asDaily(res);
      expect(today, name).not.toBeNull();
      expect(dailyCardKind(today!.you), name).toMatch(/^(start|continue|result|abandoned|starting|playing|finished|[a-z_]+)$/);
      expect(dailyReasonMessage(res.reason, res.message), name).not.toBe("");
    }
    expect(asDaily(ANSWERS.daily_draft_before)?.theme.seat).toEqual({ pick: expect.any(Number), teams: 12, rounds: 14 });
    expect(asDaily(ANSWERS.daily_draft_finished)?.you.result).not.toBeNull();
  });
});
