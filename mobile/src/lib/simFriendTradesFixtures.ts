// Twin file: web-next/src/lib/simFriendTradesFixtures.ts and mobile/src/lib/simFriendTradesFixtures.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Made-up server answers for the trade pages (the same shapes as docs/fantasy-sim-api.md, "Trades between two people"). The tests build every
// state from these, and a picture of each state can be taken by rendering a page with them: the trade page (normal, empty, closed, paused,
// waiting for the commissioner as a member and as the commissioner, a commissioner's own trade), the offer maker (the roster of a partner, a
// full roster that needs drops) and the refusals. No real people, teams or league ids.
import { LOBBY_RULES, LOBBY_RULES_AS_HOST, LOBBY_RULES_AS_MEMBER } from "./simFriendCommissionerFixtures.ts";
import { LEAGUE_HOME_PLAYING } from "./simFriendFixtures.ts";
import type { LeagueRules } from "./simFriendRules.ts";
import type { SimLobby } from "./simLobby.ts";
import type { TradeCentre, TradeCounters, TradeOffer, TradePlayer, TradeResponse, TradeRoster } from "./simFriendTrades.ts";

export const TRADE_NOW = Date.parse("2027-01-12T15:00:00Z");
export const TRADE_AUTO_AT = "2027-01-13T14:00:00Z";

const player = (id: string, name: string, pos: string, team: string, bye: number | null, projection: number, over: Partial<TradePlayer> = {}): TradePlayer => ({
  id, headshot_id: null, name, pos, team, bye_week: bye, status: "healthy", out_weeks: 0, projection, next_projection: projection, grade: "B", squad: "roster", starting: true, ...over,
});

export const MY_PLAYERS: TradePlayer[] = [
  player("p1", "Marcus Vale", "QB", "DAL", 7, 21.4, { grade: "A-" }),
  player("p2", "Dante Rook", "RB", "MIA", 10, 15.2),
  player("p3", "Eli Brandt", "WR", "SEA", 9, 13.8),
  player("p4", "Cole Hanley", "WR", "KC", 6, 11.1, { grade: "C+", starting: false }),
  player("p5", "Theo Marsh", "TE", "DEN", 11, 8.6, { grade: "C" }),
  player("p6", "Ivan Pruitt", "K", "BAL", 13, 7.9, { grade: "C", squad: "roster", starting: false }),
];

export const THEIR_PLAYERS: TradePlayer[] = [
  player("q1", "Jonah Reyes", "QB", "BUF", 12, 19.7),
  player("q2", "Silas Kane", "RB", "SF", 9, 16.9, { grade: "B+" }),
  player("q3", "Orrin Tate", "WR", "NYJ", 7, 14.4),
  player("q4", "Ramon Voss", "WR", "LAR", 6, 9.8, { status: "out", out_weeks: 2, grade: "C", projection: 0 }),
  player("q5", "Nate Quill", "TE", "CHI", 13, 7.2, { grade: "C-" }),
];

export const MY_ROSTER: TradeRoster = { team_id: "t1", size: 14, limit: 16, players: MY_PLAYERS };
export const MY_FULL_ROSTER: TradeRoster = { team_id: "t1", size: 16, limit: 16, players: MY_PLAYERS };
export const THEIR_ROSTER: TradeRoster = { team_id: "t2", size: 15, limit: 16, players: THEIR_PLAYERS };

const SUNDAY = { team_id: "t1", name: "Sunday Crew" };
const BLITZ = { team_id: "t2", name: "Blitz Bros" };
const HAIL = { team_id: "t3", name: "Hail Mary FC" };

const can = (over: Partial<TradeOffer["can"]> = {}): TradeOffer["can"] => ({ accept: false, decline: false, counter: false, cancel: false, approve: false, veto: false, ...over });
const fair = { read: "even", favors_team_id: null, text: "By the league's market values this trade looks about even." };

/** An offer that Blitz Bros made to you: they send Silas Kane, you send Dante Rook. */
export const OFFER_INCOMING: TradeOffer = {
  id: "o-in-1", status: "open", direction: "incoming", week: 3, from_team: BLITZ, to_team: SUNDAY, give: [THEIR_PLAYERS[1]], get: [MY_PLAYERS[1]], from_drops: [], to_drops: [],
  counter_of: null, countered_by: null, created_at: "2027-01-12T09:00:00Z", closed_at: null, fair, closed_reason: null, closed_text: "", expires_after_week: 4, games_left: 2,
  can: can({ accept: true, decline: true, counter: true }), needs: { drops_needed: 0, over_by: 0, must_drop_positions: [], team_id: "t1", named_drops: 0 },
};

/** Two for one: your roster is full, so accepting needs one drop. */
export const OFFER_INCOMING_NEEDS_DROP: TradeOffer = {
  ...OFFER_INCOMING, id: "o-in-2", give: [THEIR_PLAYERS[0], THEIR_PLAYERS[2]], get: [MY_PLAYERS[2]],
  fair: { read: "leans", favors_team_id: "t2", text: "By the league's market values this trade leans toward Blitz Bros." },
  needs: { drops_needed: 1, over_by: 1, must_drop_positions: [], team_id: "t1", named_drops: 0 },
};

/** An offer you made to Hail Mary FC. */
export const OFFER_OUTGOING: TradeOffer = {
  id: "o-out-1", status: "open", direction: "outgoing", week: 3, from_team: SUNDAY, to_team: HAIL, give: [MY_PLAYERS[3]], get: [THEIR_PLAYERS[4]], from_drops: [], to_drops: [],
  counter_of: null, countered_by: null, created_at: "2027-01-12T08:00:00Z", closed_at: null,
  fair: { read: "lopsided", favors_team_id: "t3", text: "By the league's market values this trade clearly favors Hail Mary FC." }, closed_reason: null, closed_text: "",
  expires_after_week: 4, games_left: 2, can: can({ cancel: true }), needs: { drops_needed: 0, over_by: 0, must_drop_positions: [], team_id: "t1", named_drops: 0 },
};

/** Agreed by two other managers and waiting for the commissioner. */
export const OFFER_WAITING: TradeOffer = {
  id: "o-wait-1", status: "review", direction: "league", week: 3, from_team: BLITZ, to_team: HAIL, give: [THEIR_PLAYERS[2]], get: [THEIR_PLAYERS[3]], from_drops: [], to_drops: [],
  counter_of: null, countered_by: null, created_at: "2027-01-12T07:00:00Z", closed_at: null, fair, closed_reason: null, closed_text: "",
  review: { waiting: true, auto_at: TRADE_AUTO_AT, paused: false, text: "Waiting for the commissioner. It goes through by itself if nobody answers in time." }, can: can(),
};

/** The same trade as the commissioner reads it, with the two decisions open. */
export const OFFER_WAITING_FOR_COMMISSIONER: TradeOffer = { ...OFFER_WAITING, can: can({ approve: true, veto: true }) };

/** Your own trade that is waiting for the commissioner. */
export const OFFER_WAITING_MINE: TradeOffer = { ...OFFER_WAITING, id: "o-wait-2", direction: "outgoing", from_team: SUNDAY, to_team: BLITZ, give: [MY_PLAYERS[4]], get: [THEIR_PLAYERS[4]] };

/** The commissioner was one of the two managers, so it went through at once. */
export const OFFER_OWN_TRADE: TradeOffer = {
  ...OFFER_WAITING, id: "o-own-1", status: "accepted", direction: "outgoing", from_team: SUNDAY, to_team: BLITZ, give: [MY_PLAYERS[4]], get: [THEIR_PLAYERS[4]], review: undefined, review_result: "commissioner_own",
};

export const OFFER_DONE: TradeOffer = {
  ...OFFER_WAITING, id: "o-done-1", status: "accepted", direction: "league", from_team: HAIL, to_team: BLITZ, give: [THEIR_PLAYERS[3]], get: [THEIR_PLAYERS[4]], review: undefined, review_result: "none",
};

export const OFFER_DECLINED: TradeOffer = {
  ...OFFER_OUTGOING, id: "o-dec-1", status: "declined", can: can(), closed_reason: "declined", closed_text: "Declined.", closed_at: "2027-01-11T10:00:00Z", needs: undefined, expires_after_week: undefined, games_left: undefined,
};

export const OFFER_EXPIRED: TradeOffer = { ...OFFER_DECLINED, id: "o-exp-1", status: "expired", closed_reason: "expired", closed_text: "The offer ran out." };

export const COUNTERS_NORMAL: TradeCounters = { incoming: 2, outgoing: 1, waiting: 0, deadline: "After week 10", review: "none" };
export const COUNTERS_QUIET: TradeCounters = { incoming: 0, outgoing: 0, waiting: 0, deadline: "After week 10", review: "none" };
export const COUNTERS_REVIEW_COMMISSIONER: TradeCounters = { incoming: 0, outgoing: 0, waiting: 1, deadline: "After week 10", review: "commissioner" };

const RULES_OPEN = {
  deadline: { current: 10, text: "After week 10", locked: true },
  review: { current: "none", text: "Trades go through when both managers agree", auto_hours: null, locked: true },
};
const RULES_REVIEW = {
  deadline: RULES_OPEN.deadline,
  review: { current: "commissioner", text: "The commissioner can approve or veto every trade", auto_hours: 24, locked: true },
};

const LIMITS = { open_per_person: 6, open_per_pair: 2, offers_per_week: 10, assets_per_side: 4, drops_max: 4, expires_after_games: 2 };
const PARTNERS = [
  { ...BLITZ, is_commissioner: false, open_between: 1 },
  { ...HAIL, is_commissioner: false, open_between: 1 },
];

function centre(over: Partial<TradeCentre> = {}): TradeCentre {
  return {
    ok: true, reason: "", week: 3, open: true, closed: null, closed_text: "", rules: RULES_OPEN, limits: LIMITS, paused: false, next_due_at: "2027-01-14T02:00:00Z", is_commissioner: false,
    you: { team_id: "t1", team_name: "Sunday Crew", roster: MY_ROSTER }, partners: PARTNERS, partner: null, incoming: [], outgoing: [], waiting: [], recent: [], league: [],
    counters: { incoming: 0, outgoing: 0, waiting: 0 }, ...over,
  };
}

/** Normal: two offers for you, one of yours, one league trade and past offers. */
export const CENTRE_NORMAL: TradeCentre = centre({
  incoming: [OFFER_INCOMING, OFFER_INCOMING_NEEDS_DROP], outgoing: [OFFER_OUTGOING], league: [OFFER_DONE], recent: [OFFER_DECLINED, OFFER_EXPIRED],
  counters: { incoming: 2, outgoing: 1, waiting: 0 },
});
export const CENTRE_EMPTY: TradeCentre = centre();
export const CENTRE_CLOSED: TradeCentre = centre({ open: false, closed: "trade_deadline_passed", closed_text: "The trade deadline has passed.", league: [OFFER_DONE], recent: [OFFER_DECLINED] });
export const CENTRE_PAUSED: TradeCentre = centre({ paused: true, next_due_at: null, incoming: [OFFER_INCOMING], counters: { incoming: 1, outgoing: 0, waiting: 0 } });
export const CENTRE_NO_PARTNERS: TradeCentre = centre({ partners: [] });
/** A member whose own trade waits for the commissioner. */
export const CENTRE_REVIEW_MEMBER: TradeCentre = centre({ rules: RULES_REVIEW, waiting: [OFFER_WAITING_MINE], counters: { incoming: 0, outgoing: 0, waiting: 1 } });
/** The commissioner, with a trade of two other managers to decide. */
export const CENTRE_REVIEW_COMMISSIONER: TradeCentre = centre({
  rules: RULES_REVIEW, is_commissioner: true, waiting: [OFFER_WAITING_FOR_COMMISSIONER], counters: { incoming: 0, outgoing: 0, waiting: 1 },
  partners: [{ ...BLITZ, is_commissioner: false, open_between: 0 }, { ...HAIL, is_commissioner: false, open_between: 0 }],
});
/** The commissioner's own trade went through at once. */
export const CENTRE_OWN_TRADE: TradeCentre = centre({ rules: RULES_REVIEW, is_commissioner: true, recent: [OFFER_OWN_TRADE], league: [OFFER_OWN_TRADE] });
/** The maker, with a partner's roster. */
export const CENTRE_WITH_PARTNER: TradeCentre = { ...CENTRE_NORMAL, partner: { ...BLITZ, roster: THEIR_ROSTER } };
/** The maker with a full roster: a two for one needs a drop. */
export const CENTRE_FULL_ROSTER: TradeCentre = { ...CENTRE_WITH_PARTNER, you: { team_id: "t1", team_name: "Sunday Crew", roster: MY_FULL_ROSTER } };

/** Where the partner is the commissioner and the league reviews trades: nobody reviews. */
export const CENTRE_PARTNER_IS_COMMISSIONER: TradeCentre = {
  ...CENTRE_WITH_PARTNER, rules: RULES_REVIEW, partners: [{ ...BLITZ, is_commissioner: true, open_between: 1 }, { ...HAIL, is_commissioner: false, open_between: 1 }],
};

const reply = (over: Partial<TradeResponse>): TradeResponse => ({ ok: true, reason: "", ...over });
export const RES_OFFER_SENT = reply({ trade_id: "o-new-1", status: "open", duplicate: false, week: 3, expires_after_week: 4 });
export const RES_ACCEPTED = reply({ trade_id: "o-in-1", status: "accepted", duplicate: false, week: 3 });
export const RES_ACCEPTED_REVIEW = reply({ trade_id: "o-in-1", status: "review", duplicate: false, week: 3, auto_at: TRADE_AUTO_AT });
export const RES_DECLINED = reply({ trade_id: "o-in-1", status: "declined" });
export const RES_CANCELLED = reply({ trade_id: "o-out-1", status: "cancelled" });
export const RES_APPROVED = reply({ trade_id: "o-wait-1", status: "accepted" });
export const RES_VETOED = reply({ trade_id: "o-wait-1", status: "vetoed" });

const refuse = (reason: string, message: string, extra: Partial<TradeResponse> = {}): TradeResponse => ({ ok: false, reason, message, ...extra });
export const RES_ROSTER_FULL = refuse("roster_full", "Sunday Crew would be over the roster limit by 1. Name 1 player to drop.", { team_id: "t1", need_drops: 1, over_by: 1, must_drop_positions: [] });
export const RES_ROSTER_FULL_KICKER = refuse("roster_full", "Sunday Crew would have two Ks, and a team keeps one. Name 1 player to drop.", { team_id: "t1", need_drops: 1, over_by: 0, must_drop_positions: ["K"] });
export const RES_WEEK_MISMATCH = refuse("week_mismatch", "The week changed since you looked. Check the new week and try again.", { week: 4 });
export const RES_PLAYERS_MOVED = refuse("players_moved", "Those players have moved, so the offer is off.");
export const RES_CLOSED = refuse("trade_deadline_passed", "The trade deadline has passed.");
export const RES_OFFER_CLOSED = refuse("offer_closed", "That offer is no longer open.", { status: "cancelled", closed_reason: "cancelled" });
export const RES_CAP = refuse("offer_cap_pair", "You and that team can have at most 2 open offers between you.");
export const RES_SINGLETON = refuse("singleton_limit", "A team keeps one kicker and one defense. This trade would leave a team with two.");
export const RES_WEEK_LOCKED = refuse("week_locked", "The next game is about to run. Trades are closed until it has been played.");
export const RES_NOT_AVAILABLE = refuse("not_available", "Trades between people are not open yet.");

// ------------------------------------------------------------------------------------------------- the lobby's two trade rules

const DEADLINE_CHOICES = [
  { id: 6, text: "After week 6" },
  { id: 8, text: "After week 8" },
  { id: 10, text: "After week 10" },
  { id: 12, text: "After week 12" },
  { id: "none", text: "No deadline until the playoffs" },
];
const REVIEW_CHOICES = [
  { id: "none", text: "Trades go through when both managers agree" },
  { id: "commissioner", text: "The commissioner can approve or veto every trade" },
];

/** Before the start, as the commissioner: the trade deadline and trade review ride on `rules` with their choices. */
export const LOBBY_TRADES_AS_HOST: SimLobby = {
  ...LOBBY_RULES_AS_HOST,
  rules: {
    ...LOBBY_RULES,
    trade_deadline: { current: 10, text: "After week 10", editable: true, choices: DEADLINE_CHOICES },
    trade_review: { current: "none", text: REVIEW_CHOICES[0].text, editable: true, choices: REVIEW_CHOICES },
  },
};

/** The same lobby as a member: both are read-only and sit in the settings summary. */
export const LOBBY_TRADES_AS_MEMBER: SimLobby = {
  ...LOBBY_RULES_AS_MEMBER,
  rules: {
    ...LOBBY_RULES_AS_MEMBER.rules!,
    trade_deadline: { current: 8, text: "After week 8", editable: false, choices: DEADLINE_CHOICES },
    trade_review: { current: "commissioner", text: REVIEW_CHOICES[1].text, editable: false, choices: REVIEW_CHOICES },
  },
};

/** After the start the rules are fixed and listed on the league home. */
export const LEAGUE_RULES_WITH_TRADES: LeagueRules = {
  playoff_teams: { current: 6, text: "6 teams", locked: true },
  draft_order: { current: "lot", text: "Drawn by lot when the league starts", locked: true },
  trade_deadline: { current: 10, text: "After week 10", locked: true },
  trade_review: { current: "commissioner", text: REVIEW_CHOICES[1].text, locked: true },
};

/** The league home of a friend league with trades on, and with the flag off (no `trades` block at all). */
export const HOME_WITH_TRADES: typeof LEAGUE_HOME_PLAYING & { trades: TradeCounters } = { ...LEAGUE_HOME_PLAYING, friend: { ...LEAGUE_HOME_PLAYING.friend, rules: LEAGUE_RULES_WITH_TRADES }, trades: COUNTERS_NORMAL };
export const HOME_WITH_TRADES_QUIET: typeof LEAGUE_HOME_PLAYING & { trades: TradeCounters } = { ...LEAGUE_HOME_PLAYING, trades: COUNTERS_QUIET };
export const HOME_WITHOUT_TRADES: typeof LEAGUE_HOME_PLAYING = { ...LEAGUE_HOME_PLAYING };
