import { describe, expect, it } from "vitest";

import { commissionerRows } from "./simFriendCommissioner";
import { friendReasonMessage, friendStage } from "./simFriendLeague";
import { visitorSeatStage } from "./simFriendRules";
import { offerLine, tradeSections, tradesBlocked, tradesClosedLine } from "./simFriendTrades";
import { asDaily, canReportDailyRow, dailyCardKind, dailyReasonMessage } from "./simDaily";
import { asDay, asLobby, leagueGoneTitle, leagueReasonMessage, leagueScreen } from "./simLeagues";
import { lobbyReasonMessage } from "./simLobby";
import { asGauntlet, asNightBoard, asPast, canLeave, gauntletCardView, gauntletHeadline, gauntletMain, gauntletReasonMessage, gauntletUnavailable, nightStatusLine, youLine } from "./simGauntlet";
import { bidFrom, bidMax, claimSubtitle, logBid, nightDetail, nightTag, overCommitted, waiverStart, wireLine } from "./simFriendWaivers";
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
    for (const name of ["ranked_home_versus_person", "league_home_paused_host"]) {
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
    for (const name of ["league_home_paused_host"]) {
      const rows = commissionerRows(ANSWERS[name].friend.commissioner, Date.parse("2027-01-04T12:00:00Z"), "en-US", "UTC");
      expect(rows.length, name).toBe(6);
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

describe("the Gauntlet, read from its real answers", () => {
  const STAGES: Record<string, string> = {
    gauntlet_none: "none", gauntlet_signup_not_in: "signup", gauntlet_signup_in: "signup", gauntlet_waiting_for_draw: "waiting", gauntlet_drawn: "waiting",
    gauntlet_pool_stage: "pool_stage", gauntlet_knockout: "knockout", gauntlet_finished: "finished", gauntlet_finished_stranger: "finished", gauntlet_put_off: "put_off",
  };

  it("has every stage, with a headline and a card in plain words", () => {
    for (const [name, stage] of Object.entries(STAGES)) {
      const g = asGauntlet(ANSWERS[name]);
      expect(g, name).not.toBeNull();
      expect(g!.stage, name).toBe(stage);
      expect(gauntletHeadline(g!), name).not.toBe("");
      const card = gauntletCardView(g!, Date.parse("2027-01-10T12:00:00Z"), "en-US", "UTC");
      for (const text of strings(card)) expect(text, name).not.toMatch(/undefined|null|NaN|\[object|_/);
      expect(["enter", "lineup", "pool", "none"], name).toContain(gauntletMain(g!));
    }
  });

  it("counts the people who entered on every read, before the draw too", () => {
    expect(asGauntlet(ANSWERS.gauntlet_signup_in)!.field!.people).toBeGreaterThanOrEqual(20);
    expect(asGauntlet(ANSWERS.gauntlet_waiting_for_draw)!.field!.people).toBeGreaterThanOrEqual(20);
    expect(ANSWERS.gauntlet_waiting_for_draw.message).not.toMatch(/Pools are set/);
    expect(ANSWERS.gauntlet_drawn.message).toMatch(/^Pools are set/);
  });

  it("lets somebody who is in leave, and nobody else", () => {
    expect(canLeave(asGauntlet(ANSWERS.gauntlet_signup_in)!)).toBe(true);
    expect(canLeave(asGauntlet(ANSWERS.gauntlet_signup_not_in)!)).toBe(false);
    expect(youLine(asGauntlet(ANSWERS.gauntlet_finished_stranger)!)).not.toMatch(/undefined|null/);
  });

  it("reads the night boards, the past list and every refusal", () => {
    expect(asNightBoard(ANSWERS.gauntlet_night_board)!.items.length).toBeGreaterThan(0);
    expect(nightStatusLine(asNightBoard(ANSWERS.gauntlet_night_board)!)).not.toBe("");
    expect(asPast(ANSWERS.gauntlet_results)).not.toBeNull();
    for (const name of ["gauntlet_enter_closed", "gauntlet_night_not_ready", "gauntlet_night_unknown", "gauntlet_put_off_enter"]) {
      const res = ANSWERS[name];
      expect(res.ok, name).toBe(false);
      expect(gauntletReasonMessage(res.reason, res.message), name).not.toBe("Something went wrong. Try again.");
      expect(gauntletUnavailable(res), name).toBe(false);
    }
    expect(ANSWERS.gauntlet_leave_again.changed).toBe(false);
  });
});

describe("the waiver rules, read from their real answers", () => {
  it("says the rule chosen in the lobby", () => {
    const w = ANSWERS.waiver_lobby_bidding.lobby.rules.waiver;
    expect(w.current).toBe("bidding");
    expect(waiverStart(ANSWERS.waiver_lobby_bidding.lobby.rules)).toEqual({ mode: "bidding", budget: w.budget });
  });

  it("shows your own place or money, never anybody else's", () => {
    expect(wireLine(ANSWERS.waiver_rolling_free_agents.wire)).toBe(ANSWERS.waiver_rolling_free_agents.wire.text);
    expect(wireLine(ANSWERS.waiver_bid_free_agents.wire)).toBe("Budget: 100 of 100 left");
    expect(bidMax(ANSWERS.waiver_bid_free_agents.wire)).toBe(100);
    expect(bidMax(ANSWERS.waiver_rolling_free_agents.wire)).toBeNull();
  });

  it("answers a claim and a bid in plain words", () => {
    expect(ANSWERS.waiver_rolling_claim_ok.ok).toBe(true);
    for (const name of ["waiver_bid_missing", "waiver_bid_too_high"]) {
      expect(ANSWERS[name].ok, name).toBe(false);
      expect(leagueReasonMessage(ANSWERS[name].reason, ANSWERS[name].message), name).not.toBe(GENERIC);
    }
    expect(ANSWERS.waiver_bid_ann_ok.ok && ANSWERS.waiver_bid_ben_ok.ok).toBe(true);
    expect(bidFrom("30", 100).value).toBe(30);
    expect(bidFrom("101", 100).message).toBe(ANSWERS.waiver_bid_too_high.message); // the page says what the server says
    const pending = ANSWERS.waiver_bid_lineup_pending;
    expect(pending.claims.map((c: { bid?: number }) => c.bid)).toEqual([30]);
    expect(overCommitted(pending.claims, pending.wire)).toBe(false);
    expect(claimSubtitle(pending.claims[0], 0, 1, pending.wire)).not.toMatch(/undefined|null/);
  });

  it("shows the night to its own team and never somebody else's losing bid", () => {
    const loser = ANSWERS.waiver_log_loser;
    expect(loser.last_night.claims.map((c: { ok: boolean; bid?: number }) => [c.ok, c.bid])).toEqual([[false, 30]]);
    expect(nightTag(loser.last_night.claims[0])).not.toBe("");
    expect(nightDetail(loser.last_night.claims[0])).not.toMatch(/undefined|null/);
    const winner = ANSWERS.waiver_log_winner;
    expect(winner.last_night.claims.map((c: { ok: boolean; bid?: number }) => [c.ok, c.bid])).toEqual([[true, 31]]);
    for (const name of ["waiver_log_winner", "waiver_log_host"]) {
      const bids = ANSWERS[name].items.map((i: { bid?: number }) => i.bid);
      expect(bids, name).toContain(31);
      expect(bids, name).not.toContain(30);
      expect(JSON.stringify(ANSWERS[name]).includes('"bid":30') && name === "waiver_log_host", name).toBe(false);
    }
    expect(ANSWERS.waiver_log_host.last_night.claims).toEqual([]);
    expect(ANSWERS.waiver_log_stranger.reason).toBe("league_not_found");
    expect(logBid(ANSWERS.waiver_log_host.items.find((i: { bid?: number }) => i.bid === 31))).not.toBe("");
  });
});

describe("reporting a name on the Daily board, from its real answers", () => {
  it("offers only another person, and the server takes that report", () => {
    const rows = ANSWERS.daily_takeover_board.rows as { is_you: boolean; public_id: string | null; name_hidden: boolean }[];
    expect(rows.map((r) => ({ ...r, username: "somebody" })).filter(canReportDailyRow).length).toBe(rows.filter((r) => !r.is_you).length);
    expect(rows.some((r) => r.is_you && canReportDailyRow(r))).toBe(false);
    expect(ANSWERS.daily_takeover_board.report_reasons).toContain("spam");
    expect(ANSWERS.daily_report_ok.ok).toBe(true);
    expect(ANSWERS.daily_report_own_name.reason).toBe("not_reportable");
    expect(dailyReasonMessage(ANSWERS.daily_report_own_name.reason, ANSWERS.daily_report_own_name.message)).toBe("That username can not be reported.");
  });
});

describe("the trades page for somebody who is out of the league", () => {
  it("says so in plain words, and a stranger still gets the one answer for a league that is not there", () => {
    for (const name of ["league_home_removed", "league_home_handed_to_ai"]) {
      const blocked = tradesBlocked(ANSWERS[name]);
      expect(blocked?.title, name).toBe("You are not in this league");
      expect(blocked?.subtitle, name).toBe(ANSWERS[name].message);
      expect(blocked?.gone, name).toBe(true);
    }
    expect(tradesBlocked(ANSWERS.league_home_not_member)?.title).toBe("League not found");
  });
});
