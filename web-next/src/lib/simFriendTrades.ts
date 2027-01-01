// Twin file: web-next/src/lib/simFriendTrades.ts and mobile/src/lib/simFriendTrades.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Fantasy Sim friend leagues, trades between two people: the response types, the words, the sections of the trade page, the offer maker's
// steps and the way every refusal lands the person on the step that fixes it. Pure, no React. Backend: modules/sim/friend_trades.py and
// friend_trades_view.py (docs/fantasy-sim-api.md, "Trades between two people"). The league home carries a `trades` block only when trades
// are on; with it missing nothing here draws anything. Times are always the reader's own time.
import { localDayTimeText, type LeaguePlayer } from "./simLeagues.ts";

// ----------------------------------------------------------------------------------------------------------- types

export interface TradePlayer {
  id: string;
  headshot_id?: string | null;
  name: string;
  pos: string;
  team: string;
  bye_week: number | null;
  status: string;
  out_weeks: number;
  projection: number;
  next_projection: number;
  grade?: string | null;
  grade_range?: [string, string] | null;
  grade_uncertain?: boolean;
  /** Only the players of a roster carry these two; the players inside an offer do not (the server sends them without). */
  squad?: string;
  starting?: boolean;
}

export interface TradeTeam {
  team_id: string;
  name: string;
  /** True for a seat nobody holds (an AI team). Absent in a league without AI trades. */
  is_ai?: boolean;
  persona_id?: string | null;
}

/** What an AI team said to an offer (the solo desk's answer). */
export interface TradeAiAnswer {
  decision: "accept" | "decline" | "counter" | string;
  code?: string;
  reason: string;
  chips?: string[];
  counter_note?: string | null;
}

/** Present on an offer that has an AI team on one side. `to`: a person offered to the AI team (it answers by `answer_by`); `from`: the AI team made the offer. */
export interface TradeAiSide {
  side: "to" | "from";
  team_id: string;
  answer_by?: string | null;
  waiting?: boolean;
  paused?: boolean;
  answer?: TradeAiAnswer | null;
  note?: string;
  via_block?: boolean | null;
}

export type TradeOfferStatus = "open" | "review" | "applying" | "accepted" | "declined" | "cancelled" | "expired" | "void" | "vetoed" | string;

export interface TradeCan {
  accept: boolean;
  decline: boolean;
  counter: boolean;
  cancel: boolean;
  approve: boolean;
  veto: boolean;
}

export interface TradeNeeds {
  drops_needed: number;
  over_by: number;
  must_drop_positions: string[];
  team_id: string;
  named_drops: number;
}

export interface TradeOffer {
  id: string;
  status: TradeOfferStatus;
  direction: "incoming" | "outgoing" | "league";
  week: number;
  from_team: TradeTeam;
  to_team: TradeTeam;
  /** What the team that made the offer sends. */
  give: TradePlayer[];
  /** What it asks for. */
  get: TradePlayer[];
  from_drops: TradePlayer[];
  to_drops: TradePlayer[];
  counter_of: string | null;
  countered_by: string | null;
  created_at: string;
  closed_at: string | null;
  fair: { read: "even" | "leans" | "lopsided" | string; favors_team_id: string | null; text: string };
  closed_reason: string | null;
  closed_text: string;
  expires_after_week?: number;
  games_left?: number;
  review?: { waiting: boolean; auto_at: string | null; paused: boolean; text: string };
  review_result?: string;
  ai?: TradeAiSide;
  can: TradeCan;
  needs?: TradeNeeds;
}

export interface TradeRoster {
  team_id: string;
  size: number;
  limit: number;
  players: TradePlayer[];
}

export interface TradePartner extends TradeTeam {
  is_commissioner: boolean;
  open_between: number;
}

export interface TradeLimits {
  open_per_person: number;
  open_per_pair: number;
  offers_per_week: number;
  assets_per_side: number;
  drops_max: number;
  expires_after_games: number;
}

/** The two small numbers on the league home and the deadline and review words. */
export interface TradeCounters {
  incoming: number;
  outgoing: number;
  waiting: number;
  deadline?: string;
  review?: string;
}

export interface TradeCentre {
  ok: boolean;
  reason: string;
  message?: string;
  week: number;
  open: boolean;
  closed: string | null;
  closed_text: string;
  rules: {
    deadline: { current: number | string; text: string; locked: boolean };
    review: { current: string; text: string; auto_hours: number | null; locked: boolean };
  };
  limits: TradeLimits;
  paused: boolean;
  next_due_at: string | null;
  is_commissioner: boolean;
  you: { team_id: string; team_name: string | null; roster: TradeRoster | null };
  partners: TradePartner[];
  partner: { team_id: string; name: string; roster: TradeRoster } | null;
  /** Trades with AI teams: on in a league on simulated players, off in a real NFL league. */
  ai_trades?: { enabled: boolean; answer_hours: { min: number; max: number }; season_cap: number; text: string };
  incoming: TradeOffer[];
  outgoing: TradeOffer[];
  waiting: TradeOffer[];
  recent: TradeOffer[];
  league: TradeOffer[];
  counters: TradeCounters;
}

/** What a trade route answers (every answer is 200 with `ok` and a `reason`). */
export interface TradeResponse {
  ok: boolean;
  reason: string;
  message?: string;
  trade_id?: string;
  status?: string;
  duplicate?: boolean;
  week?: number;
  expires_after_week?: number;
  auto_at?: string | null;
  countered?: string;
  team_id?: string;
  need_drops?: number;
  over_by?: number;
  must_drop_positions?: string[];
  closed_reason?: string;
  /** An offer to an AI team: it answers later, by `answer_by` (null while the league is paused). */
  to_ai?: boolean;
  answer_by?: string | null;
  paused?: boolean;
  answer_text?: string;
}

export type TradeAction = "offer" | "accept" | "decline" | "cancel" | "counter" | "approve" | "veto";
export type TradeStep = "partner" | "players" | "review";

// ------------------------------------------------------------------------------------------------------------ words

export const TRADES_TITLE = "Trades";
export const TRADES_ENTRY_NOTE = "Offer players to another manager";
export const TRADES_ENTRY_OVER = "This season's trades";
export const TRADES_LOAD_ERROR = "Could not load trades. Try again.";
export const TRADES_TRY_AGAIN = "Could not send that. Try again.";
export const TRADES_NOT_AVAILABLE = { title: "Trades are not open yet", subtitle: "Trades between managers will show up here." };
export const TRADES_MAKE_LABEL = "Make an offer";
export const TRADES_PAUSED = "The league is paused. Offers stay open until games start again.";
export const TRADES_NONE = "No trades yet. Make an offer to another manager.";
export const TRADES_NONE_CLOSED = "No trades yet.";
export const TRADES_NONE_OVER = "No trades were made this season.";
export const TRADES_NO_PARTNERS = "There is nobody to trade with yet. Trades are between managers, not AI GMs.";
export const TRADES_NO_TEAM = "You need a team in this league to trade.";
export const TRADES_FOOT = "Trades are between two managers. Players only, up to 4 each way.";
export const TRADES_MAKER_TITLE = "Make an offer";
export const TRADES_COUNTER_TITLE = "Counter offer";
export const TRADES_PARTNER_TITLE = "Who do you want to trade with?";
export const TRADES_YOU_SEND = "You send";
export const TRADES_YOU_GET = "You get";
export const TRADES_NEXT = "Next";
export const TRADES_BACK = "Back";
export const TRADES_SEND_LABEL = "Send offer";
export const TRADES_COUNTER_SEND_LABEL = "Send counter offer";
export const TRADES_ACCEPT_LABEL = "Accept trade";
export const TRADES_DECLINE_LABEL = "Decline";
export const TRADES_COUNTER_LABEL = "Counter";
export const TRADES_CANCEL_LABEL = "Cancel offer";
export const TRADES_APPROVE_LABEL = "Approve trade";
export const TRADES_VETO_LABEL = "Veto trade";
export const TRADES_KEEP = "Keep it as it is";
export const TRADES_DONE = "Done";
export const TRADES_DROP_TITLE = "Who do you drop?";
export const TRADES_FAIR_TITLE = "How even is it";
export const TRADES_OWN_TRADE = "The commissioner is one of the two managers, so nobody reviews this trade.";
export const TRADES_REVIEW_FIRST = "The commissioner looks at this trade first. If nobody answers, it goes through by itself after 24 hours.";
export const TRADES_WAITING_FOR_COMMISSIONER = "Waiting for the commissioner";
export const TRADES_WAITING_FOR_YOU = "Waiting for you to review";
export const TRADES_NO_REVIEW_LINE = "Nobody reviews this trade.";
export const TRADES_TEAM_PICK_FIRST = "Pick a manager first.";
export const TRADES_PICK_PLAYERS = "Pick at least one player on each side.";
export const TRADES_DEADLINE_LABEL = "Trade deadline";
export const TRADES_REVIEW_LABEL = "Trade review";

export const TRADE_SECTION_TITLES: Record<TradeSectionKey, string> = {
  incoming: "Waiting for your answer",
  waiting: "Waiting for the commissioner",
  outgoing: "Your open offers",
  league: "League trades",
  recent: "Your past offers",
};

const REASON_TEXT: Record<string, string> = {
  league_not_found: "We could not find that league.",
  removed_from_league: "You were removed from this league. The commissioner can invite you back.",
  left_league: "You are not in this league now. An AI GM runs your old team.",
  friend_leagues_unavailable: "Friends leagues are not available right now. Try again later.",
  not_available: "Trades between people are not open yet.",
  people_trades_not_available: "Trades between people are only in friend leagues.",
  league_not_playing: "Trades open once the season has started.",
  league_complete: "The season is over.",
  week_mismatch: "The week changed since you looked. Check the new week and try again.",
  week_locked: "The next game is about to run. Trades are closed until it has been played.",
  wrong_phase: "Finish the draft first.",
  trades_closed: "Trading is closed.",
  trade_deadline_passed: "The trade deadline has passed.",
  same_team: "Pick another team to trade with.",
  partner_not_found: "That team is not in this league.",
  partner_not_a_person: "That team is run by an AI GM. Pick a manager.",
  players_moved: "Those players have moved, so the offer is off.",
  already_in_trade: "One of those players is already in a trade that is waiting for the commissioner.",
  singleton_limit: "A team keeps one kicker and one defense. This trade would leave a team with two.",
  roster_full: "That trade would put a roster over the limit. Name who is dropped.",
  too_many_drops: "That names more drops than the trade needs.",
  drops_invalid: "Pick players to drop from that roster, each one once.",
  too_many_assets: "A trade can have at most 4 players on a side.",
  offer_cap_person: "You can have at most 6 open offers at once. Cancel one first.",
  offer_cap_pair: "You and that team can have at most 2 open offers between you.",
  offers_per_week: "You can make at most 10 offers in one game week.",
  offer_not_found: "That offer was not found.",
  offer_closed: "That offer is no longer open.",
  not_recipient: "Only the team the offer was made to can answer it.",
  not_offerer: "Only the team that made the offer can cancel it.",
  not_host: "Only the commissioner can do that.",
  own_trade: "A commissioner's own trade is not reviewed, so there is nothing to approve or veto.",
  busy: "A game is being played right now. Try again in a minute.",
  ai_trades_not_available: "Trades with AI teams are not open in real NFL leagues yet.",
  partner_trade_limit: "That team has made all the trades it will this season.",
  duplicate_offer: "You already made that offer this week.",
};

/** The server's own sentence wins when it sent one; else ours. */
export function tradeReasonMessage(reason: string, message?: string): string {
  if (message && !/^Request failed/.test(message)) return message;
  return REASON_TEXT[reason] ?? TRADES_TRY_AGAIN;
}

// -------------------------------------------------------------------------------------------------- names and sums

export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function playerNames(players: TradePlayer[]): string {
  return joinNames(players.map((p) => p.name));
}

/** "2 players, 24.3 points a week" for one side of a trade. */
export function sideTotalText(players: TradePlayer[]): string {
  if (players.length === 0) return "Nobody yet";
  const points = players.reduce((n, p) => n + (Number.isFinite(p.projection) ? p.projection : 0), 0);
  return `${players.length} ${players.length === 1 ? "player" : "players"}, ${points.toFixed(1)} projected points`;
}

export function playerLine(p: TradePlayer): string {
  const bits = [p.team];
  if (p.bye_week) bits.push(`Bye ${p.bye_week}`);
  bits.push(`${p.projection.toFixed(1)} proj`);
  return bits.join(" · ");
}

/** Maps a trade player to the shape the shared league player row draws. */
export function leaguePlayerOf(p: TradePlayer): LeaguePlayer {
  const status = p.status === "out" || p.status === "bye" ? p.status : "healthy";
  return {
    id: p.id,
    headshot_id: p.headshot_id,
    name: p.name,
    pos: p.pos as LeaguePlayer["pos"],
    team: p.team,
    status,
    weeks_out: p.out_weeks || undefined,
    grade: p.grade as LeaguePlayer["grade"],
    grade_range: p.grade_range as LeaguePlayer["grade_range"],
    grade_uncertain: p.grade_uncertain,
  };
}

// ----------------------------------------------------------------------------------------------- the league home row

export function tradesEntryShown(trades: TradeCounters | null | undefined): boolean {
  return Boolean(trades) && typeof trades === "object";
}

export function tradesPath(leagueId: string): string {
  return `/sim-leagues/${encodeURIComponent(leagueId)}/trades`;
}

/** What a link into trading can preselect: the partner, a player to get, a player of yours to give. Nothing here is a team or player name. */
export interface TradeLink {
  partner?: string;
  get?: string;
  give?: string;
}

/** The trades page of a league, with a partner and players preselected (a friend card, the player page, the Players list, another team's page). */
export function tradesPathWith(leagueId: string, link?: TradeLink | null): string {
  const q = new URLSearchParams();
  if (link?.partner) q.set("partner", link.partner);
  if (link?.get) q.set("get", link.get);
  if (link?.give) q.set("give", link.give);
  const text = q.toString();
  return text ? `${tradesPath(leagueId)}?${text}` : tradesPath(leagueId);
}

/** The preselection a link carries, or null when it carries none. */
export function tradeLinkFrom(read: (key: string) => string | null | undefined): TradeLink | null {
  const pick = (key: string) => (read(key) ?? "").trim() || undefined;
  const link: TradeLink = { partner: pick("partner"), get: pick("get"), give: pick("give") };
  return link.partner || link.get || link.give ? link : null;
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Offers for you first, then what waits for the commissioner, then your own open offers. */
export function tradesEntryLine(trades: TradeCounters, isCommissioner: boolean, complete = false): string {
  const bits: string[] = [];
  if (trades.incoming > 0) bits.push(count(trades.incoming, "offer for you", "offers for you"));
  if (trades.waiting > 0) bits.push(isCommissioner ? `${trades.waiting} to review` : `${trades.waiting} waiting for the commissioner`);
  if (trades.outgoing > 0) bits.push(count(trades.outgoing, "offer out", "offers out"));
  if (bits.length) return bits.join(", ");
  if (complete) return TRADES_ENTRY_OVER;
  return trades.deadline ? `${TRADES_ENTRY_NOTE}. Deadline: ${trades.deadline.charAt(0).toLowerCase()}${trades.deadline.slice(1)}` : TRADES_ENTRY_NOTE;
}

/** The number on the row: offers waiting for the viewer's answer. */
export function tradesEntryBadge(trades: TradeCounters): string {
  return trades.incoming > 0 ? String(trades.incoming) : "";
}

// ----------------------------------------------------------------------------------------------------- the trade page

export type TradeSectionKey = "incoming" | "waiting" | "outgoing" | "league" | "recent";

export interface TradeSection {
  key: TradeSectionKey;
  title: string;
  offers: TradeOffer[];
  /** Folded away until opened. */
  collapsed: boolean;
}

/** Waiting for your answer, waiting for the commissioner, your open offers; then league trades and your past offers, folded. Empty ones are left out. */
export function tradeSections(centre: TradeCentre): TradeSection[] {
  const mk = (key: TradeSectionKey, offers: TradeOffer[], collapsed: boolean): TradeSection => ({
    key,
    title: key === "waiting" && centre.is_commissioner ? TRADES_WAITING_FOR_YOU : TRADE_SECTION_TITLES[key],
    offers,
    collapsed,
  });
  return [
    mk("incoming", centre.incoming, false),
    mk("waiting", centre.waiting, false),
    mk("outgoing", centre.outgoing, false),
    mk("league", centre.league, true),
    mk("recent", centre.recent, true),
  ].filter((s) => s.offers.length > 0);
}

export function tradesEmpty(centre: TradeCentre): boolean {
  return tradeSections(centre).length === 0;
}

/** One plain line when trading is closed or the league is paused; empty otherwise. */
export function tradesClosedLine(centre: TradeCentre): string {
  if (!centre.open) return centre.closed_text || tradeReasonMessage(centre.closed ?? "trades_closed");
  return "";
}

export function tradesPausedLine(centre: TradeCentre): string {
  return centre.paused ? TRADES_PAUSED : "";
}

export function canMakeOffer(centre: TradeCentre): boolean {
  return centre.open && Boolean(centre.you.team_id) && centre.partners.length > 0;
}

/** Why there is no "Make an offer" button, in words, when there is none and trading is open. */
export function noOfferLine(centre: TradeCentre): string {
  if (!centre.open) return "";
  if (!centre.you.team_id) return TRADES_NO_TEAM;
  if (centre.partners.length === 0) return TRADES_NO_PARTNERS;
  return "";
}

export interface OfferSides {
  /** The other team, from the viewer's side. */
  other: TradeTeam;
  send: TradePlayer[];
  get: TradePlayer[];
  /** Who the viewer drops, and who the other team drops. */
  youDrop: TradePlayer[];
  theyDrop: TradePlayer[];
}

/** An offer from the viewer's side. `give` is what the team that made it sends; the viewer is the maker when the offer is outgoing. */
export function offerSides(offer: TradeOffer): OfferSides {
  const mine = offer.direction !== "incoming";
  return {
    other: mine ? offer.to_team : offer.from_team,
    send: mine ? offer.give : offer.get,
    get: mine ? offer.get : offer.give,
    youDrop: mine ? offer.from_drops : offer.to_drops,
    theyDrop: mine ? offer.to_drops : offer.from_drops,
  };
}

/** The line under a team on the trade page. */
export function offerLine(offer: TradeOffer): string {
  if (offer.direction === "league") {
    return `${offer.from_team.name} sent ${playerNames(offer.give)}. ${offer.to_team.name} sent ${playerNames(offer.get)}.`;
  }
  const s = offerSides(offer);
  return `You send ${playerNames(s.send)}. You get ${playerNames(s.get)}.`;
}

export function offerTitle(offer: TradeOffer): string {
  if (offer.direction === "league") return `${offer.from_team.name} and ${offer.to_team.name}`;
  return offerSides(offer).other.name;
}

/** The row's text on the trade page: who sends whom, and for a trade that waits, when it goes through by itself (your own time). */
export function offerRowLine(offer: TradeOffer, locale?: string, timeZone?: string): string {
  const base = offerLine(offer);
  if (offer.review?.waiting) {
    const at = localDayTimeText(offer.review.auto_at, locale, timeZone);
    return at ? `${base} Goes through by itself ${at}.` : base;
  }
  if (offer.status === "accepted" && offer.review_result === "commissioner_own") return `${base} ${TRADES_NO_REVIEW_LINE}`;
  return base;
}

export function offerSheetTitle(offer: TradeOffer): string {
  if (offer.direction === "incoming") return `Offer from ${offer.from_team.name}`;
  if (offer.direction === "outgoing") return `Your offer to ${offer.to_team.name}`;
  return `${offer.from_team.name} and ${offer.to_team.name}`;
}

/** The two lists of players on an offer, titled from the reader's side (or by team name for a trade the reader is not in). */
export function offerSideLists(offer: TradeOffer): { title: string; players: TradePlayer[] }[] {
  if (offer.direction === "league") {
    return [{ title: `${offer.from_team.name} sends`, players: offer.give }, { title: `${offer.to_team.name} sends`, players: offer.get }];
  }
  const s = offerSides(offer);
  return [{ title: TRADES_YOU_SEND, players: s.send }, { title: TRADES_YOU_GET, players: s.get }];
}

/** The rules in two short sentences: until when, and who reviews. */
/** The empty-list line: it never invites an offer when trading is closed, and after the season it says so plainly. */
export function tradesNoneLine(centre: Pick<TradeCentre, "open" | "closed">): string {
  if (centre.closed === "league_complete") return TRADES_NONE_OVER;
  return centre.open ? TRADES_NONE : TRADES_NONE_CLOSED;
}

/** The deadline and review rules say nothing once the season is over (they only repeat a deadline that no longer matters). */
export function tradeRulesShown(centre: Pick<TradeCentre, "closed">): boolean {
  return centre.closed !== "league_complete";
}

export function tradeRulesLine(centre: Pick<TradeCentre, "rules">): string {
  const until = centre.rules.deadline.text;
  const first = /^After /.test(until) ? `The trade deadline is after ${until.slice(6)}` : until;
  return `${first}. ${centre.rules.review.text}.`;
}

/** The short tag on a row: what state the offer is in. */
export function offerTag(offer: TradeOffer): string {
  if (offer.status === "review" || offer.status === "applying") return "Waiting";
  if (offer.status === "accepted") return "Done";
  if (offer.status === "open") return offer.direction === "incoming" ? "Your answer" : offer.direction === "outgoing" ? "Sent" : "";
  if (offer.status === "vetoed") return "Vetoed";
  if (offer.status === "cancelled") return "Cancelled";
  if (offer.status === "declined") return "Declined";
  if (offer.status === "expired") return "Ran out";
  return "Off";
}

/** When a waiting trade goes through by itself, in the reader's time, or who reviews it. */
export function reviewLine(offer: TradeOffer, viewerIsCommissioner: boolean, locale?: string, timeZone?: string): string {
  if (offer.status === "accepted" && offer.review_result === "commissioner_own") return TRADES_OWN_TRADE;
  if (!offer.review?.waiting) return "";
  const at = localDayTimeText(offer.review.auto_at, locale, timeZone);
  const head = viewerIsCommissioner && offer.can.approve ? TRADES_WAITING_FOR_YOU : TRADES_WAITING_FOR_COMMISSIONER;
  if (!at) return head;
  return offer.review.paused
    ? `${head}. If nobody answers it goes through by itself about ${at}. The clock stops while the league is paused.`
    : `${head}. If nobody answers it goes through by itself at ${at}.`;
}

/** What the person is told about review before they send or accept. Empty when the league has no review. */
export function reviewNote(centre: Pick<TradeCentre, "rules" | "is_commissioner" | "partners">, otherTeamId: string): string {
  if (centre.rules.review.current !== "commissioner") return "";
  const other = centre.partners.find((p) => p.team_id === otherTeamId);
  if (centre.is_commissioner || other?.is_commissioner) return TRADES_OWN_TRADE;
  return TRADES_REVIEW_FIRST;
}

export function expiresLine(offer: Pick<TradeOffer, "expires_after_week" | "games_left">): string {
  if (offer.expires_after_week === undefined) return "";
  return `It runs out after week ${offer.expires_after_week}.`;
}

export function expiresLineFor(centre: Pick<TradeCentre, "week" | "limits">): string {
  return `It runs out after week ${centre.week + centre.limits.expires_after_games - 1}.`;
}

/** What the trade does, in plain words, for a confirm step: who sends whom, and who is dropped. Seen by a manager in it or by the commissioner reviewing it. */
export function summaryLines(offer: TradeOffer): string[] {
  if (offer.direction === "league") {
    const lines = [`${offer.from_team.name} sends ${playerNames(offer.give)}.`, `${offer.to_team.name} sends ${playerNames(offer.get)}.`];
    if (offer.from_drops.length) lines.push(`${offer.from_team.name} drops ${playerNames(offer.from_drops)}.`);
    if (offer.to_drops.length) lines.push(`${offer.to_team.name} drops ${playerNames(offer.to_drops)}.`);
    return lines;
  }
  const s = offerSides(offer);
  const lines = [`You send ${playerNames(s.send)}.`, `${s.other.name} sends ${playerNames(s.get)}.`];
  if (s.youDrop.length) lines.push(`You drop ${playerNames(s.youDrop)}.`);
  if (s.theyDrop.length) lines.push(`${s.other.name} drops ${playerNames(s.theyDrop)}.`);
  return lines;
}

/** The accept confirm: the same lines plus the drops the person just picked. */
export function acceptLines(offer: TradeOffer, dropped: TradePlayer[]): string[] {
  const s = offerSides(offer);
  const lines = [`You send ${playerNames(s.send)}.`, `${s.other.name} sends ${playerNames(s.get)}.`];
  const mine = [...s.youDrop, ...dropped];
  if (mine.length) lines.push(`You drop ${playerNames(mine)}.`);
  if (s.theyDrop.length) lines.push(`${s.other.name} drops ${playerNames(s.theyDrop)}.`);
  return lines;
}

/** What the page says when the centre cannot be shown at all, or null when it can. */
export function tradesBlocked(res: { ok?: boolean; reason?: string; message?: string }): { title: string; subtitle: string; gone: boolean } | null {
  if (res.ok) return null;
  if (res.reason === "league_not_found") return { title: "League not found", subtitle: tradeReasonMessage("league_not_found"), gone: true };
  if (res.reason === "removed_from_league" || res.reason === "left_league") return { title: "You are not in this league", subtitle: tradeReasonMessage(res.reason, res.message), gone: true };
  if (res.reason === "not_available" || res.reason === "friend_leagues_unavailable" || res.reason === "people_trades_not_available") {
    return { ...TRADES_NOT_AVAILABLE, gone: false };
  }
  return { title: "Trades are closed", subtitle: tradeReasonMessage(res.reason ?? "", res.message), gone: false };
}

// ----------------------------------------------------------------------------------------------------------- the maker

export interface TradeDraft {
  partner: string | null;
  give: string[];
  get: string[];
  drops: string[];
  /** Set when this is an answer to someone's offer. */
  counterOf: string | null;
}

export const EMPTY_DRAFT: TradeDraft = { partner: null, give: [], get: [], drops: [], counterOf: null };

/** A counter offer starts as the mirror of the one you were sent. */
export function counterDraft(offer: TradeOffer): TradeDraft {
  return { partner: offer.from_team.team_id, give: offer.get.map((p) => p.id), get: offer.give.map((p) => p.id), drops: [], counterOf: offer.id };
}

export type Side = "give" | "get";

/** Picks or unpicks one player. Over the limit changes nothing. */
export function togglePlayer(draft: TradeDraft, side: Side, id: string, max: number): TradeDraft {
  const cur = draft[side];
  if (cur.includes(id)) return { ...draft, [side]: cur.filter((x) => x !== id), drops: [] };
  if (cur.length >= max) return draft;
  return { ...draft, [side]: [...cur, id], drops: [] };
}

export function atLimit(draft: TradeDraft, side: Side, max: number): boolean {
  return draft[side].length >= max;
}

export function limitLine(max: number): string {
  return `A trade can have at most ${max} players on a side.`;
}

/** The first step when the maker opens. */
export function startStep(draft: TradeDraft): TradeStep {
  if (!draft.partner) return "partner";
  return draft.give.length > 0 && draft.get.length > 0 ? "review" : "players";
}

export function canReview(draft: TradeDraft): boolean {
  return draft.give.length > 0 && draft.get.length > 0;
}

/** Players the draft names that are no longer on the rosters read last (they moved). */
export function pruneDraft(draft: TradeDraft, mine: TradePlayer[], theirs: TradePlayer[]): TradeDraft {
  const m = new Set(mine.map((p) => p.id));
  const t = new Set(theirs.map((p) => p.id));
  const give = draft.give.filter((id) => m.has(id));
  const get = draft.get.filter((id) => t.has(id));
  return { ...draft, give, get, drops: give.length === draft.give.length && get.length === draft.get.length ? draft.drops : [] };
}

/** How many players the person must drop to stay under the roster limit. The server checks again and its answer wins. */
export function dropsNeeded(roster: TradeRoster | null | undefined, giveCount: number, getCount: number): number {
  if (!roster) return 0;
  return Math.max(0, roster.size - giveCount + getCount - roster.limit);
}

/** Who can be dropped: your roster after the trade (what you keep, plus what arrives). */
export function dropPool(mine: TradePlayer[], theirs: TradePlayer[], give: string[], get: string[]): TradePlayer[] {
  const keep = mine.filter((p) => !give.includes(p.id));
  const arriving = theirs.filter((p) => get.includes(p.id));
  return [...keep, ...arriving];
}

export function toggleDrop(drops: string[], id: string, need: number): string[] {
  if (drops.includes(id)) return drops.filter((x) => x !== id);
  if (need <= 0) return drops;
  return drops.length >= need ? [...drops.slice(1), id] : [...drops, id];
}

export function dropsLine(need: number, positions: string[] = []): string {
  if (need <= 0) return "";
  const base = `Pick ${need} ${need === 1 ? "player" : "players"} to drop. Your roster would be over the limit.`;
  return positions.length ? `${base} It must include a ${positions.join(" and a ")}.` : base;
}

export function dropsReady(drops: string[], need: number): boolean {
  return drops.length === need;
}

export function dropsDisabledReason(drops: string[], need: number): string | undefined {
  if (drops.length === need) return undefined;
  return `Pick ${need} ${need === 1 ? "player" : "players"} to drop.`;
}

/** One sentence for the fairness read: the server's words. */
export function fairText(offer: Pick<TradeOffer, "fair">): string {
  return offer.fair?.text ?? "";
}

// --------------------------------------------------------------------------------------------------- requests and bodies

/** The route under /leagues/{id}/trades for a change. */
export function tradeRoute(action: TradeAction, offerId?: string): string {
  return action === "offer" ? "offer" : `${encodeURIComponent(offerId ?? "")}/${action}`;
}

export function offerBody(commandId: string, week: number, draft: TradeDraft): object {
  const body: Record<string, unknown> = { command_id: commandId, expected_week: week, partner: draft.partner, give: draft.give, get: draft.get };
  if (draft.drops.length) body.drops = draft.drops;
  return body;
}

export function counterBody(commandId: string, week: number, draft: TradeDraft): object {
  const body: Record<string, unknown> = { command_id: commandId, expected_week: week, give: draft.give, get: draft.get };
  if (draft.drops.length) body.drops = draft.drops;
  return body;
}

export function acceptBody(commandId: string, week: number, drops: string[]): object {
  return drops.length ? { command_id: commandId, expected_week: week, drops } : { command_id: commandId, expected_week: week };
}

export function approveBody(commandId: string, week: number): object {
  return { command_id: commandId, expected_week: week };
}

export function simpleBody(commandId: string): object {
  return { command_id: commandId };
}

/** One intent per thing a person can do, so a retry after a lost connection reuses its command id and a new choice gets a new one. */
export function tradeIntent(action: TradeAction, offerId: string | null, draft?: TradeDraft): string {
  if (action === "offer" || action === "counter") {
    return `${action}:${offerId ?? ""}:${draft?.partner ?? ""}:${[...(draft?.give ?? [])].sort().join(",")}:${[...(draft?.get ?? [])].sort().join(",")}:${[...(draft?.drops ?? [])].sort().join(",")}`;
  }
  return `${action}:${offerId ?? ""}`;
}

// -------------------------------------------------------------------------------------------------------- what came back

export type TradeOutcome =
  | { kind: "done"; lines: string[]; tradeId?: string }
  /** Said why, and where to go. `step` is the maker step that fixes it (null: nothing to fix here), `reload` reads the centre again, `end` closes the maker or sheet. */
  | { kind: "refused"; message: string; step: TradeStep | null; reload: boolean; end: boolean; needDrops?: number; positions?: string[] }
  | { kind: "retry"; message: string };

export interface OutcomeContext {
  locale?: string;
  timeZone?: string;
  /** The other team's name, for the lines. */
  team?: string;
  /** What the person receives, for the accept line. */
  receives?: string;
}

const FIX_STEP: Record<string, TradeStep> = {
  partner_not_found: "partner",
  same_team: "partner",
  partner_not_a_person: "partner",
  players_moved: "players",
  already_in_trade: "players",
  too_many_assets: "players",
  singleton_limit: "players",
  roster_full: "review",
  too_many_drops: "review",
  drops_invalid: "review",
  week_mismatch: "review",
  week_locked: "review",
};

/** Closed for good: nothing on the maker can fix it. */
const ENDS = new Set([
  "league_not_found",
  "removed_from_league",
  "left_league",
  "friend_leagues_unavailable",
  "not_available",
  "people_trades_not_available",
  "league_not_playing",
  "league_complete",
  "wrong_phase",
  "trades_closed",
  "trade_deadline_passed",
  "offer_cap_person",
  "offer_cap_pair",
  "offers_per_week",
  "offer_not_found",
  "offer_closed",
  "not_recipient",
  "not_offerer",
  "not_host",
  "own_trade",
]);

// ------------------------------------------------------------------------------------- AI teams answer later

export const TRADES_AI_TAG = "AI";
export const TRADES_PERSON_READ = "This is only how even the offer looks. Only they can say yes or no, and they answer when they open the league.";
export const TRADES_AI_PREVIEW_NOTE = "This is what they would say now. The real answer comes later and is judged then.";
export const TRADES_WAITING_TITLE = "Waiting for an answer";
export const TRADES_WITHDRAW_LABEL = "Withdraw";
export const TRADES_LEDGER_TITLE = "Trade activity";

/** When an AI team answers, in the reader's own time, or that the league is paused (the answer comes after it starts again). Empty when unknown. */
export function aiAnswerLine(when: { answer_by?: string | null; paused?: boolean }, locale?: string, timeZone?: string): string {
  if (when.paused) return "The league is paused, so the answer comes after games start again.";
  const at = localDayTimeText(when.answer_by, locale, timeZone);
  return at ? `They answer by ${at}.` : "";
}

/** The line under one of your open offers: who has it and when the answer comes. A person answers when they open the league. */
export function outgoingLine(offer: { to: { name: string }; to_ai: boolean; answer_by: string | null; paused: boolean }, locale?: string, timeZone?: string): string {
  if (!offer.to_ai) return `Waiting for ${offer.to.name} to answer.`;
  if (offer.paused) return `${offer.to.name} answers after the league starts again.`;
  const at = localDayTimeText(offer.answer_by, locale, timeZone);
  return at ? `${offer.to.name} answers by ${at}.` : `Waiting for ${offer.to.name} to answer.`;
}

/** After an offer is sent: who has it, when the answer comes (an AI team's time in the reader's own time, or that the league is paused), and when it runs out. */
export function queuedLines(
  sent: { to_ai?: boolean; answer_by?: string | null; paused?: boolean; answer_text?: string; expires_after_week?: number; duplicate?: boolean },
  team: string,
  locale?: string,
  timeZone?: string,
): string[] {
  return [
    sent.duplicate ? `You already sent this offer to ${team}.` : `Offer sent to ${team}.`,
    sent.to_ai ? aiAnswerLine({ answer_by: sent.answer_by, paused: sent.paused }, locale, timeZone) : "",
    sent.to_ai ? sent.answer_text ?? "" : "",
    sent.expires_after_week !== undefined ? `It runs out after week ${sent.expires_after_week}.` : "",
  ].filter(Boolean);
}

/** The sections of the page that sit under the solo inbox: what waits for the commissioner, the league's trades, your past offers. Open offers to you and from you are the inbox's. */
export function tradeLedger(centre: TradeCentre): TradeSection[] {
  return tradeSections(centre).filter((s) => s.key === "waiting" || s.key === "league" || s.key === "recent");
}

function doneLines(action: TradeAction, res: TradeResponse, ctx: OutcomeContext): string[] {
  const team = ctx.team ?? "that manager";
  switch (action) {
    case "offer":
      return queuedLines(res, team, ctx.locale, ctx.timeZone);
    case "counter":
      return [`Counter offer sent to ${team}.`, ...queuedLines(res, team, ctx.locale, ctx.timeZone).slice(1)];
    case "accept": {
      if (res.status === "review") {
        const at = localDayTimeText(res.auto_at, ctx.locale, ctx.timeZone);
        return ["You both agreed. The trade now waits for the commissioner.", at ? `If nobody answers it goes through by itself at ${at}.` : ""].filter(Boolean);
      }
      return ["The trade is done.", ctx.receives ? `${ctx.receives} joined your team.` : ""].filter(Boolean);
    }
    case "decline":
      return ["Offer declined."];
    case "cancel":
      return ["Offer cancelled."];
    case "approve":
      return ["Trade approved. It is done."];
    case "veto":
      return ["Trade vetoed. Nothing changed on either team."];
  }
}

/** What an answer means: done (with the lines to say), refused (say why and where to go) or try again (keep everything). */
export function tradeOutcome(action: TradeAction, res: TradeResponse | null, error: unknown, ctx: OutcomeContext = {}): TradeOutcome {
  if (res?.ok) return { kind: "done", lines: doneLines(action, res, ctx), tradeId: res.trade_id };
  if (res) {
    const reason = res.reason;
    const step = FIX_STEP[reason] ?? null;
    return {
      kind: "refused",
      message: tradeReasonMessage(reason, res.message),
      step,
      reload: reason === "week_mismatch" || reason === "players_moved" || reason === "offer_closed" || reason === "offer_not_found" || reason === "already_in_trade",
      end: ENDS.has(reason),
      needDrops: typeof res.need_drops === "number" ? res.need_drops : undefined,
      positions: res.must_drop_positions?.length ? res.must_drop_positions : undefined,
    };
  }
  const status = typeof error === "object" && error !== null ? (error as { status?: number }).status : undefined;
  const text = (typeof error === "object" && error !== null ? (error as { message?: string }).message : "") || "";
  if (status === 422 && text && !/^Request failed/.test(text)) return { kind: "refused", message: text, step: null, reload: false, end: false };
  return { kind: "retry", message: TRADES_TRY_AGAIN };
}

/** Where a refused offer sends the maker: the fixing step, or the step it is on. */
export function stepAfter(out: TradeOutcome, current: TradeStep): TradeStep {
  return out.kind === "refused" && out.step ? out.step : current;
}

// ------------------------------------------------------------------------------------------------------ lobby settings

export const TRADE_DEADLINE_NOTE = "Trades stop after this week.";

/** The deadline pill label: "6", "8" ... or "None". */
export function deadlinePillLabel(choice: number | string): string {
  return choice === "none" ? "None" : String(choice);
}

export function reviewPillLabel(id: string): string {
  return id === "commissioner" ? "Commissioner" : "None";
}
