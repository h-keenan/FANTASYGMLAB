/**
 * Today's "This week" team overview: ALWAYS the same six rows, in this order (Lineup, Waiver adds, Trades, News, Next week,
 * Playoffs), directly under the matchup card. Pure and import-light; byte-identical twin of mobile/src/lib/todayOverview.ts.
 *
 * Rules the model enforces (and lib tests pin):
 *   - six rows, always, in a fixed order; a row never disappears. When its data is unavailable the row is `muted` with a
 *     one-line reason; nothing is estimated or invented.
 *   - state is `ok` (handled, green), `act` (something to do, amber) or `muted` (unavailable / neutral). There is no red.
 *   - at most ONE action per row; the rest of a row's detail sits behind its tap (`details`).
 *   - every fact comes from a response Today already loads (matchup, dashboard items, waivers, alerts, standing, odds).
 */
import { formatMoneyRange } from "./money.ts";
import { isActionableLineupIssue, type LockAwareStarter } from "./lineupLock.ts";
import { newsEventLabel } from "./newsFeedView.ts";
import { playerSurname } from "./playerNameDisplay.ts";
import { todayAlertRows, tradeGainLabel, type TodayAlertInput, type TodayTradeIdea } from "./todayView.ts";
import type { Decision, DecisionItem, DecisionSwap, DecisionTradeWindow } from "./decisionQueue";
import type { TeamStatusStanding } from "./teamStatus";
import type { BoardTile } from "./waiverBoard.ts";

export type OverviewKey = "lineup" | "waivers" | "trades" | "news" | "nextWeek" | "playoffs";
/** ok = handled (green), act = something to do (amber), muted = unavailable or neutral. Never red. */
export type OverviewState = "ok" | "act" | "muted";

export const OVERVIEW_KEYS: ReadonlyArray<OverviewKey> = ["lineup", "waivers", "trades", "news", "nextWeek", "playoffs"];

export interface OverviewPlayer {
  id: string | null;
  name: string;
  position: string | null;
  team: string | null;
  tier: string | null;
}

export type OverviewTarget = "matchup" | "waivers" | "trade_hub" | "link" | "gm_plan" | "my_team";

/** The row's one button. `swap` (lineup) and `playerId` (waivers / trades) say what to open; `link` + `alertKey` is a news story. */
export interface OverviewAction {
  label: string;
  target: OverviewTarget;
  playerId: string | null;
  swap: DecisionSwap | null;
  link: string | null;
  alertKey: string | null;
}

/** One line behind a row's tap, with the avatar of the player it is about and (lineup) the swap it opens. */
export interface OverviewDetail {
  text: string;
  player: OverviewPlayer | null;
  swap: DecisionSwap | null;
}

export interface OverviewRow {
  key: OverviewKey;
  label: string;
  state: OverviewState;
  /** The one-line status ("All starters active", "2 lineup issues"). */
  status: string;
  /** A short second part after the label ("+450 value · Deadline Wk 12", "2h ago"); null when there is none. */
  note: string | null;
  /** Avatars on the row (at most two). */
  players: OverviewPlayer[];
  /**
   * Tile presentation (the bento layout draws these; nothing here is estimated, `null` / empty means "no data, draw nothing"):
   * `big` is the tile's headline figure ("9/9", "8th", "2"), `caption` the line under it ("starters active", "of 12 · 4-7"),
   * `ring` the playoff-odds ring (0-100), `chip` a small pill ("Bid $4-$7", "+450 value"), `reason` a one-line why,
   * `faces` / `facesMore` an overlapped avatar stack (the starters, or the players in trouble) and "+N",
   * `give` / `get` / `partner` the trade's two sides and who it is with.
   */
  big: string | null;
  caption: string | null;
  ring: number | null;
  chip: string | null;
  reason: string | null;
  faces: OverviewPlayer[];
  facesMore: number;
  give: OverviewPlayer[];
  get: OverviewPlayer[];
  partner: string | null;
  /** Waiver row only: the cut for the add, drawn as add -> drop. */
  drop: OverviewPlayer | null;
  /** Lineup row only: the first swap with a bench replacement (OUT face -> IN face, "+1.5 pts"); null when there is none. */
  swap: DecisionSwap | null;
  action: OverviewAction | null;
  details: OverviewDetail[];
}

export interface TodayOverview {
  rows: OverviewRow[];
  /** Everything the six rows do not cover (injury / draft / other briefing decisions): behind "See all" -> GM Plan. */
  overflow: { count: number; lead: string | null; leadKind: Decision["kind"] | null };
}

// ---------------------------------------------------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------------------------------------------------

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;
const NO_ACTION = (label: string, target: OverviewTarget, extra: Partial<OverviewAction> = {}): OverviewAction => ({ label, target, playerId: null, swap: null, link: null, alertKey: null, ...extra });

function row(key: OverviewKey, label: string, state: OverviewState, status: string, rest: Partial<OverviewRow> = {}): OverviewRow {
  return { key, label, state, status, note: null, players: [], big: null, caption: null, ring: null, chip: null, reason: null, faces: [], facesMore: 0, give: [], get: [], partner: null, drop: null, swap: null, action: null, details: [], ...rest };
}

function toPlayer(p: { id?: string | null; name: string; position?: string | null; team?: string | null; tier?: string | null }): OverviewPlayer {
  return { id: p.id ?? null, name: p.name, position: p.position ?? null, team: p.team ?? null, tier: p.tier ?? null };
}

/** "just now", "5m ago", "3h ago", "2d ago" for a unix-seconds timestamp; null when unknown. */
export function overviewAge(publishedTs: number | null | undefined, nowMs: number): string | null {
  if (publishedTs == null || !Number.isFinite(publishedTs) || publishedTs <= 0) return null;
  const seconds = Math.max(0, nowMs / 1000 - publishedTs);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Row 1: Lineup
// ---------------------------------------------------------------------------------------------------------------------

/** A starter from the actual lineup: the shared lock-aware fields (lib/lineupLock.ts) plus who he is. */
export interface OverviewStarter extends LockAwareStarter {
  player_id?: string | null;
  name?: string | null;
  position?: string | null;
  team?: string | null;
  tier?: string | null;
}

export interface OverviewLineupInput {
  /** The matchup read has landed and carries a lineup for this week. False: the row says why it cannot tell. */
  known: boolean;
  /** Muted reason shown when `known` is false. */
  unavailableReason?: string | null;
  /** The actual lineup's starters, when the provider has locked one in; null otherwise (the swaps still count). */
  starters?: ReadonlyArray<OverviewStarter> | null;
  /** The lineup decision's fixable swaps (locked moves are already excluded by decisionQueue.lineupSwaps). */
  swaps: ReadonlyArray<DecisionSwap>;
  /** Starting slots with nobody eligible. */
  openSlots: number;
  /** The lineup's starters (suggested or actual), drawn as the face stack and counted for "9/9"; null / empty when unknown. */
  roster?: ReadonlyArray<{ player_id?: string | null; name?: string | null; position?: string | null; team?: string | null; tier?: string | null }> | null;
}

/** Overlapped face stack size on a tile: this many faces, then "+N". */
export const TILE_FACE_LIMIT = 4;

function lineupRow(input: OverviewLineupInput): OverviewRow {
  if (!input.known) return row("lineup", "Lineup", "muted", input.unavailableReason || "Lineup unavailable right now");
  const issues: { player: OverviewPlayer; status: string }[] = [];
  const seen = new Set<string>();
  // The shared lock rule: a starter counts only when he is out / on bye / IR AND his own game has not kicked off.
  for (const s of input.starters ?? []) {
    if (!s.name || !isActionableLineupIssue(s)) continue;
    const id = s.player_id ?? null;
    if (id) seen.add(id);
    issues.push({ player: toPlayer({ id, name: s.name, position: s.position, team: s.team, tier: s.tier }), status: s.on_bye || s.start_ineligible_reason === "Bye" ? "BYE" : "OUT" });
  }
  for (const swap of input.swaps) {
    if (!swap.out || (swap.out.id && seen.has(swap.out.id))) continue;
    if (swap.out.id) seen.add(swap.out.id);
    issues.push({ player: toPlayer(swap.out), status: swap.status });
  }
  const open = Math.max(input.openSlots, input.swaps.filter((s) => !s.out).length);
  const count = issues.length + open;
  if (count === 0) {
    const starters = (input.roster ?? []).filter((p) => p.name).map((p) => toPlayer({ id: p.player_id, name: p.name as string, position: p.position, team: p.team, tier: p.tier }));
    return row("lineup", "Lineup", "ok", "All starters active", {
      big: starters.length > 0 ? `${starters.length}/${starters.length}` : "All",
      caption: "starters active",
      faces: starters.slice(0, TILE_FACE_LIMIT),
      facesMore: Math.max(0, starters.length - TILE_FACE_LIMIT),
    });
  }
  const details: OverviewDetail[] = input.swaps.map((swap) => ({
    text: `${swap.out ? `${playerSurname(swap.out.name)} ${swap.status.toLowerCase()}` : "Open slot"}${swap.replacement?.name ? `, start ${playerSurname(swap.replacement.name)}` : ""}${swap.gain != null && swap.gain > 0 ? ` (+${swap.gain.toFixed(1)})` : ""}`,
    player: swap.out ? toPlayer(swap.out) : null,
    swap,
  }));
  for (const issue of issues) {
    if (!input.swaps.some((s) => s.out?.id && s.out.id === issue.player.id)) details.push({ text: `${playerSurname(issue.player.name)} ${issue.status.toLowerCase()}`, player: issue.player, swap: null });
  }
  if (open > 0 && !input.swaps.some((s) => !s.out)) details.push({ text: plural(open, "open slot"), player: null, swap: null });
  const best = input.swaps.find((s) => s.replacement?.name) ?? null;
  // The ONE line the tile says about the problem: the specific swap ("Start Vele over Williams \u00B7 +1.5"), else the first issue.
  const gainText = best?.gain != null && best.gain > 0 ? ` \u00B7 +${best.gain.toFixed(1)}` : "";
  const swapLine = best?.replacement?.name ? `Start ${playerSurname(best.replacement.name)}${best.out?.name ? ` over ${playerSurname(best.out.name)}` : ""}${gainText}` : (details[0]?.text ?? null);
  return row("lineup", "Lineup", "act", plural(count, "lineup issue"), {
    // A single issue is told by `reason` alone (no "1 / lineup issue" figure that repeats it); several lead with "2 to fix".
    big: count > 1 ? `${count} to fix` : null,
    reason: swapLine,
    swap: best,
    faces: issues.slice(0, TILE_FACE_LIMIT).map((i) => i.player),
    facesMore: Math.max(0, issues.length - TILE_FACE_LIMIT),
    note: best?.replacement?.name ? `Start ${playerSurname(best.replacement.name)}${best.gain != null && best.gain > 0 ? ` (+${best.gain.toFixed(1)})` : ""}` : null,
    players: issues.slice(0, 2).map((i) => i.player),
    action: NO_ACTION("Fix", "matchup"),
    details,
  });
}

/** A headline cut at a word boundary ("Seahawks To Sign RB Joe\u2026"), never mid-word; whole when it fits `max` characters. */
export function wordClamp(text: string, max = 64): string {
  const t = text.trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.5 ? cut.slice(0, at) : t.slice(0, max)).replace(/[\s,;:.\u2013-]+$/, "")}\u2026`;
}

// ---------------------------------------------------------------------------------------------------------------------
// ---------------------------------------------------------------------------------------------------------------------
// Row 2: Waiver adds
// ---------------------------------------------------------------------------------------------------------------------

/** The slice of a waivers response the bid line reads (web WaiversResponse and mobile WaiversResponse both satisfy it). */
export interface WaiverBidSource {
  priority_adds: ReadonlyArray<{
    player_id: string;
    faab?: { low_bid: number; high_bid: number; dollars_known: boolean; applicable?: boolean; waiver_mode?: string } | null;
  }>;
  faab_enabled?: boolean;
}

/** "Bid $4–$7" for a FAAB league, "Claim by waiver priority" otherwise; null when the add has no guidance. */
export function waiverBidLine(waivers: WaiverBidSource | null | undefined, addId: string | null | undefined): string | null {
  if (!waivers || !addId) return null;
  const add = (waivers.priority_adds ?? []).find((p) => p.player_id === addId); // a partial or empty answer reads as no adds, never a crash
  if (!add) return null;
  const f = add.faab;
  if (f && f.applicable !== false && waivers.faab_enabled !== false && f.dollars_known && f.high_bid > 0) {
    return `Bid ${formatMoneyRange(f.low_bid, f.high_bid)}`;
  }
  if (f?.waiver_mode === "reverse_standings" || f?.waiver_mode === "rolling") return "Claim by waiver priority";
  if (waivers.faab_enabled === false) return "Claim by waiver priority";
  return null;
}

/** The slice of a waivers response the steal read needs (web WaiversResponse and mobile WaiversResponse both satisfy it). */
export interface WaiverStealSource {
  priority_adds: ReadonlyArray<{
    player_id: string;
    name?: string | null;
    position?: string | null;
    team?: string | null;
    tier?: string | null;
    acquisition?: string | null;
    steal_available?: boolean;
  }>;
}

/** A starter-level free agent that can be added right now (instant add, game still ahead this week), else null.
 * The server decides (`steal_available`, modules/waivers_logic.free_agent_urgency); this only picks the first one, and
 * never one that is not actually a free agent. */
/** The server's verdict on one priority add (`recommendation_label`: Add / Stash / Watch), null when unknown. The tile's label and button follow it. */
export type WaiverVerdict = "Add" | "Stash" | "Watch";
export function waiverVerdictFor(
  waivers: { priority_adds?: ReadonlyArray<{ player_id: string; recommendation_label?: string | null }> } | null | undefined,
  addId: string | null | undefined,
): WaiverVerdict | null {
  if (!waivers || !addId) return null;
  const label = (waivers.priority_adds ?? []).find((p) => p.player_id === addId)?.recommendation_label?.trim().toLowerCase();
  return label === "add" ? "Add" : label === "stash" ? "Stash" : label === "watch" ? "Watch" : null;
}

export function waiverStealFor(waivers: WaiverStealSource | null | undefined): OverviewPlayer | null {
  const hit = (waivers?.priority_adds ?? []).find((p) => p.steal_available === true && p.acquisition === "free_agent_now" && p.name);
  return hit ? { id: hit.player_id, name: hit.name as string, position: hit.position ?? null, team: hit.team ?? null, tier: hit.tier ?? null } : null;
}

export const STEAL_STATUS = "Steal available now";
export const FREE_AGENT_ADD_CHIP = "Free agent · add now";

export interface OverviewWaiverInput {
  /** The queue's single waiver decision (lead add, other adds, cut); null when the dashboard names no add. */
  decision: Pick<Decision, "players" | "drop" | "title"> & Partial<Pick<Decision, "summary">> | null;
  /** waiverBidLine for the lead add; null when unknown. */
  bid: string | null;
  /** waiverVerdictFor the lead add: Add -> "Claim", Stash -> "Stash", Watch -> "View". Null / absent = unknown: the queue's own add ("Claim"). */
  verdict?: WaiverVerdict | null;
  /** waiverStealFor: a starter-level free agent who can be added now (no bid); null / absent when there is none. */
  steal?: OverviewPlayer | null;
  /** lib/waiverBoard.ts boardTile: the Waiver Board's best item (any category); null / absent when the board is empty. */
  board?: BoardTile | null;
  /** The waivers read behind the row: "pending" while it loads, "unavailable" when it failed; absent / "ready" once answered. */
  readState?: "pending" | "ready" | "unavailable";
  /** Set when the league's platform has no waiver board at all (an imported league): said as is, never as an outage and never asked for. */
  unavailableReason?: string | null;
}

function waiverRow(input: OverviewWaiverInput): OverviewRow {
  if (input.unavailableReason) return row("waivers", "Waiver adds", "muted", input.unavailableReason);
  const adds = (input.decision?.players ?? []).filter((p) => p.name);
  const lead = adds[0] ?? null;
  const steal = input.steal ?? null;
  if (steal) {
    // "Steal available now": an instant add (no bid, no waiting). When it is the lead add the cut still applies.
    const isLead = lead?.id != null && lead.id === steal.id;
    const drop = isLead ? input.decision?.drop ?? null : null;
    return row("waivers", "Waiver adds", "act", `${STEAL_STATUS}: add ${steal.name}${drop ? `, drop ${drop.name}` : ""}`, {
      note: FREE_AGENT_ADD_CHIP,
      chip: FREE_AGENT_ADD_CHIP,
      caption: [steal.position, steal.team].filter(Boolean).join(" · ") || null,
      reason: "A starter-level free agent. Add him now, no bid and no waiting.",
      players: [steal],
      drop: drop ? toPlayer(drop) : null,
      action: NO_ACTION("Add now", "waivers", { playerId: steal.id }),
      details: isLead || !lead ? adds.slice(1).map((p) => ({ text: `Also: add ${p.name}`, player: toPlayer(p), swap: null })) : [{ text: `Also: add ${lead.name}`, player: toPlayer(lead), swap: null }],
    });
  }
  if (!input.decision || !lead) {
    // Priority Adds only answers "what do you need". The board also finds stashes, blocks, streamers and the future, so
    // "no adds" is said only when every one of those is empty too.
    const board = input.board ?? null;
    if (board) {
      return row("waivers", "Waiver adds", "act", board.text, {
        note: board.summary,
        chip: board.summary,
        reason: board.summary,
        players: [{ id: board.playerId, name: board.name, position: null, team: null, tier: null }],
        action: NO_ACTION("Review", "waivers", { playerId: board.playerId }),
      });
    }
    // Never say "no adds" before the board has answered, or when it could not be read: that is not the same fact.
    if (input.readState === "pending") return row("waivers", "Waiver adds", "muted", "Checking the waiver board");
    if (input.readState === "unavailable") return row("waivers", "Waiver adds", "muted", "Waiver board unavailable right now");
    return row("waivers", "Waiver adds", "ok", "No adds worth it");
  }
  const drop = input.decision.drop ?? null;
  // The label and the button say what the verdict says: a Stash is not an "Add ... Claim" (Herbert, "elite value, no roster need").
  const verdict = input.verdict ?? null;
  const verb = verdict === "Stash" ? "Stash" : verdict === "Watch" ? "Watch" : "Add";
  const cta = verdict === "Stash" ? "Stash" : verdict === "Watch" ? "View" : "Claim";
  return row("waivers", verdict === "Stash" ? "Waiver stash" : verdict === "Watch" ? "Waiver watch" : "Waiver adds", verdict === "Watch" ? "muted" : "act", `${verb} ${lead.name}${verb === "Add" && drop ? `, drop ${drop.name}` : ""}`, {
    note: input.bid,
    chip: input.bid,
    caption: [lead.position, lead.team].filter(Boolean).join(" · ") || null,
    reason: input.decision.summary?.trim() || null,
    players: [toPlayer(lead)],
    drop: verb === "Add" && drop ? toPlayer(drop) : null,
    action: NO_ACTION(cta, "waivers", { playerId: lead.id }),
    details: adds.slice(1).map((p) => ({ text: `Also: add ${p.name}`, player: toPlayer(p), swap: null })),
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Row 3: Trades
// ---------------------------------------------------------------------------------------------------------------------

export interface OverviewTradeInput {
  /** The best idea (lib/todayView.ts bestTradeIdea); null when none. */
  idea: TodayTradeIdea | null;
  /** The first Dashboard pass left the trade search out; the ideas are still loading. */
  ideasLoading: boolean;
  /** The full pass that finds trade ideas failed: say so rather than "Looking" forever or a false "Nothing worth sending". */
  ideasFailed?: boolean;
  tradeWindow: DecisionTradeWindow | null | undefined;
}

/** "Deadline Wk 12" / "Deadline this week" / "Deadline passed"; null when the league has no deadline. */
export function tradeDeadlineNote(w: DecisionTradeWindow | null | undefined): string | null {
  if (!w) return null;
  if (w.trade_deadline_passed) return "Deadline passed";
  if (w.trade_deadline_week == null) return null;
  if (w.current_week != null && w.current_week === w.trade_deadline_week) return `Deadline this week (Wk ${w.trade_deadline_week})`;
  return `Deadline Wk ${w.trade_deadline_week}`;
}

function tradeRow(input: OverviewTradeInput): OverviewRow {
  const deadline = tradeDeadlineNote(input.tradeWindow);
  if (input.tradeWindow?.trade_deadline_passed) return row("trades", "Trades", "muted", "Trade deadline passed");
  const idea = input.idea;
  if (!idea) {
    if (input.ideasFailed) return row("trades", "Trades", "muted", "Couldn't check trade ideas", { note: deadline });
    if (input.ideasLoading) return row("trades", "Trades", "muted", "Looking for trade ideas", { note: deadline });
    return row("trades", "Trades", "ok", "Nothing worth sending", { note: deadline, caption: deadline });
  }
  const gain = tradeGainLabel(idea);
  const face = idea.receive.find((a) => !a.isPick) ?? idea.send.find((a) => !a.isPick) ?? null;
  const details: OverviewDetail[] = [
    ...idea.send.map((a) => ({ text: `Send ${a.name}`, player: a.isPick ? null : toPlayer({ id: a.id, name: a.name, position: a.position, team: a.team, tier: a.tier }), swap: null })),
    ...idea.receive.map((a) => ({ text: `Get ${a.name}`, player: a.isPick ? null : toPlayer({ id: a.id, name: a.name, position: a.position, team: a.team, tier: a.tier }), swap: null })),
  ];
  return row("trades", "Trades", "act", idea.title, {
    note: [gain ? `${gain} value` : null, deadline].filter(Boolean).join(" · ") || null,
    players: face ? [toPlayer({ id: face.id, name: face.name, position: face.position, team: face.team, tier: face.tier })] : [],
    chip: gain ? `${gain} value` : null,
    caption: deadline,
    partner: idea.partner,
    give: idea.send.filter((a) => !a.isPick).slice(0, 3).map((a) => toPlayer({ id: a.id, name: a.name, position: a.position, team: a.team, tier: a.tier })),
    get: idea.receive.filter((a) => !a.isPick).slice(0, 3).map((a) => toPlayer({ id: a.id, name: a.name, position: a.position, team: a.team, tier: a.tier })),
    action: NO_ACTION("View", "trade_hub", { playerId: face?.id ?? null }),
    details,
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Row 4: News
// ---------------------------------------------------------------------------------------------------------------------

/** One roster-news item as the row reads it (web / mobile AlertItem satisfy it). */
export interface OverviewNewsItem extends TodayAlertInput {
  published_ts: number | null;
}

export interface OverviewNewsInput {
  /** The alerts feed; null when it has not loaded or failed. */
  items: ReadonlyArray<OverviewNewsItem> | null;
  /** Muted reason when the feed cannot say (not linked, empty roster, failed). */
  unavailableReason?: string | null;
  nowMs: number;
}

/** Why this story is on Today: the player's place on the roster, in plain words ("Your starting QB"); null when unknown. */
export function newsRelevance(relationship: string | null | undefined, position: string | null | undefined): string | null {
  const pos = (position ?? "").trim().toUpperCase();
  switch (relationship) {
    case "starter":
      return pos ? `Your starting ${pos}` : "Your starter";
    case "bench":
      return pos ? `Your bench ${pos}` : "On your bench";
    case "taxi":
      return pos ? `Your taxi squad ${pos}` : "On your taxi squad";
    case "ir":
      return pos ? `Your ${pos} on injured reserve` : "On your injured reserve";
    default:
      return null;
  }
}

function newsRow(input: OverviewNewsInput): OverviewRow {
  if (!input.items) return row("news", "News", "muted", input.unavailableReason || "News unavailable right now");
  // Only news tied to a player on this roster.
  const mine = input.items.filter((i) => i.matched_player_id && i.roster_relationship && i.title);
  if (mine.length === 0) return row("news", "News", "ok", "No news on your players");
  const newest = [...mine].sort((a, b) => (b.published_ts ?? 0) - (a.published_ts ?? 0))[0];
  const unread = mine.filter((i) => !i.read).length;
  const player = toPlayer({ id: newest.matched_player_id, name: newest.matched_player ?? "Player", position: newest.matched_player_position, team: newest.matched_player_team, tier: newest.matched_player_tier });
  // The same button rules as the alert rows: a starter in trouble reads Swap, a role change Lineup, a bench story Read.
  const verdict = todayAlertRows([newest], 1).rows[0] ?? null;
  const action: OverviewAction | null = verdict
    ? verdict.target === "matchup"
      ? NO_ACTION(verdict.button, "matchup", { alertKey: verdict.alertKey })
      : NO_ACTION(verdict.button, "link", { link: verdict.link, alertKey: verdict.alertKey })
    : null;
  const age = overviewAge(newest.published_ts, input.nowMs);
  return row("news", "News", "act", newest.title as string, {
    note: [age, unread > 0 ? `${unread} new` : null].filter(Boolean).join(" · ") || null,
    // The story's kind as a plain label first ("Injury · 2h ago"); no label when the feed gave no event type.
    caption: [newest.event_type ? newsEventLabel(newest.event_type) : null, age, unread > 0 ? `${unread} new` : null].filter(Boolean).join(" · ") || null,
    players: [player],
    reason: newsRelevance(newest.roster_relationship, newest.matched_player_position),
    action,
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Row 5: Next week
// ---------------------------------------------------------------------------------------------------------------------

/** The slice of a briefing item the bye read needs (web BriefingItem and mobile DashboardItem satisfy it). */
export interface ByeSourceItem {
  supporting_context?: string | null;
  presentation?: unknown;
  route_player_id?: string;
  route_player_name?: string;
  route_player_position?: string;
  route_player_team?: string;
  route_player_tier?: string;
}

export interface ByeEntry {
  week: number;
  slot: string;
  player: OverviewPlayer | null;
}

/** Starters with a bye coming that the bench does not cover: the server's "Bye Week Cover" items (modules/bye_cover.py). */
export function byeEntries(items: ReadonlyArray<ByeSourceItem>): ByeEntry[] {
  const out: ByeEntry[] = [];
  for (const item of items) {
    if ((item.supporting_context ?? "").trim().toLowerCase() !== "bye week cover") continue;
    const info = (item.presentation as { bye_cover?: { week?: unknown; slot_label?: unknown } } | null | undefined)?.bye_cover;
    const week = Number(info?.week);
    if (!Number.isFinite(week) || week <= 0) continue;
    const name = item.route_player_name;
    out.push({
      week,
      slot: typeof info?.slot_label === "string" ? info.slot_label : "",
      player: name ? toPlayer({ id: item.route_player_id || null, name, position: item.route_player_position || null, team: item.route_player_team || null, tier: item.route_player_tier || null }) : null,
    });
  }
  return out;
}

export interface OverviewNextWeekInput {
  /** The NFL week in progress; null in the offseason (no schedule to read). */
  currentWeek: number | null;
  byes: ReadonlyArray<ByeEntry>;
  /** The dashboard could not say (not connected, empty roster): a muted reason. */
  unavailableReason?: string | null;
}

function nextWeekRow(input: OverviewNextWeekInput): OverviewRow {
  if (input.unavailableReason) return row("nextWeek", "Next week", "muted", input.unavailableReason);
  if (input.currentWeek == null) return row("nextWeek", "Next week", "muted", "No NFL week in progress");
  const next = input.currentWeek + 1;
  const hits = input.byes.filter((b) => b.week === next);
  if (hits.length === 0) return row("nextWeek", "Next week", "ok", "No byes to cover", { note: `Wk ${next}`, big: "0", caption: `byes in Wk ${next}` });
  const named = hits.filter((b) => b.player);
  return row("nextWeek", "Next week", "act", hits.length === 1 && named[0]?.player ? `${playerSurname(named[0].player.name)} on bye` : plural(hits.length, "starter") + " on bye", {
    note: `Wk ${next}`,
    big: String(hits.length),
    caption: `${hits.length === 1 ? "bye" : "byes"} in Wk ${next}`,
    faces: named.slice(0, TILE_FACE_LIMIT).map((b) => b.player as OverviewPlayer),
    players: named.slice(0, 2).map((b) => b.player as OverviewPlayer),
    action: NO_ACTION("Plan", "gm_plan"),
    details: hits.map((b) => ({ text: `${b.player ? playerSurname(b.player.name) : "A starter"} on bye in Wk ${b.week}${b.slot ? ` (${b.slot})` : ""}`, player: b.player, swap: null })),
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Row 6: Playoffs
// ---------------------------------------------------------------------------------------------------------------------

export interface OverviewPlayoffInput {
  standing: TeamStatusStanding | null;
  /** "#3" and the league size, when known. */
  teamRank?: { value: string; of: number | null } | null;
}

function playoffRow(input: OverviewPlayoffInput): OverviewRow {
  const s = input.standing;
  if (!s) return row("playoffs", "Playoffs", "muted", "Standings not available yet");
  const odds = s.playoffOdds;
  const pct = odds != null ? Number.parseFloat(odds) : Number.NaN;
  const clinched = s.tone === "positive";
  const out = s.tone === "risk";
  const oddsText = odds == null ? null : clinched ? "Clinched a playoff spot" : out ? "Out of the playoff race" : /%$/.test(odds) ? `${odds} playoff odds` : `Playoffs: ${odds}`;
  const lead = [s.place, s.record].filter(Boolean).join(" · ");
  const status = [lead, oddsText].filter(Boolean).join(" · ") || "Standings not available yet";
  // Clinched or a good chance is handled; the bubble (under half) is amber; out or no figure is neutral (never red).
  const state: OverviewState = clinched ? "ok" : out ? "muted" : Number.isFinite(pct) ? (pct >= 50 ? "ok" : "act") : "muted";
  const details: OverviewDetail[] = [];
  if (s.playoffStatus) details.push({ text: s.playoffStatus, player: null, swap: null });
  if (s.projectedRecord) details.push({ text: `Projected record ${s.projectedRecord}`, player: null, swap: null });
  const rank = input.teamRank;
  if (rank && rank.value && rank.value !== "—") details.push({ text: `Power rank ${rank.value}${rank.of ? ` of ${rank.of}` : ""}`, player: null, swap: null });
  // The tile: the odds ring, the standing as the big figure ("8th" of "8th of 12"), then league size + record.
  const placeMatch = s.place ? /^(\S+)\s+of\s+(\d+)$/.exec(s.place.trim()) : null;
  const big = placeMatch ? placeMatch[1] : s.place ? s.place.trim() : null;
  const caption = [placeMatch ? `of ${placeMatch[2]}` : null, s.record].filter(Boolean).join(" · ") || null;
  const ring = clinched ? 100 : out ? null : Number.isFinite(pct) ? Math.max(0, Math.min(100, Math.round(pct))) : null;
  return row("playoffs", "Playoffs", state, status, { big, caption, ring, reason: s.playoffStatus ?? null, action: NO_ACTION("My Team", "my_team"), details });
}

// ---------------------------------------------------------------------------------------------------------------------
// Quiet tiles
// ---------------------------------------------------------------------------------------------------------------------

/**
 * A tile with nothing to draw (no figure, face or player: empty, unavailable, or "all handled" with no figure). It renders
 * compact and centred (lib/todayBento.ts) instead of as a tall tile with text stuck top-left. Mirrors exactly what the tile
 * bodies draw: a body that would fall back to its one status line is quiet.
 */
export function isQuietRow(r: OverviewRow): boolean {
  switch (r.key) {
    case "waivers":
    case "news":
      return r.players.length === 0;
    case "trades":
      return r.state !== "act";
    case "lineup":
      return !r.big && !r.reason;
    default:
      return !r.big;
  }
}

/** The one line a quiet tile shows (status, plus the trade deadline when the tile is wide). */
export function quietLine(r: OverviewRow): string {
  return r.key === "trades" && r.caption && r.caption !== r.status ? `${r.status} · ${r.caption}` : r.status;
}

// ---------------------------------------------------------------------------------------------------------------------
// The overview
// ---------------------------------------------------------------------------------------------------------------------

export interface TodayOverviewInput {
  /** Dashboard-level reason Today has nothing (not connected, empty roster); muted on the rows that read the Dashboard. */
  unavailable?: string | null;
  lineup: OverviewLineupInput;
  waiver: OverviewWaiverInput;
  trade: OverviewTradeInput;
  news: OverviewNewsInput;
  nextWeek: OverviewNextWeekInput;
  playoffs: OverviewPlayoffInput;
  /** The queue's decisions (lib/decisionQueue.ts); those the rows do not cover are counted as overflow. */
  decisions: ReadonlyArray<Pick<Decision<DecisionItem>, "kind" | "title">>;
}

/** Kinds the six rows already cover: lineup (row 1), waiver (row 2), deadline (row 3). */
const COVERED_KINDS: ReadonlyArray<Decision["kind"]> = ["lineup", "waiver", "deadline"];

export function buildTodayOverview(input: TodayOverviewInput): TodayOverview {
  const why = input.unavailable ?? null;
  const rows: OverviewRow[] = [
    why && !input.lineup.known ? lineupRow({ ...input.lineup, unavailableReason: why }) : lineupRow(input.lineup),
    why ? row("waivers", "Waiver adds", "muted", why) : waiverRow(input.waiver),
    why ? row("trades", "Trades", "muted", why) : tradeRow(input.trade),
    newsRow(input.news),
    nextWeekRow(why ? { ...input.nextWeek, unavailableReason: why } : input.nextWeek),
    playoffRow(input.playoffs),
  ];
  const rest = input.decisions.filter((d) => !COVERED_KINDS.includes(d.kind));
  return { rows, overflow: { count: rest.length, lead: rest[0]?.title ?? null, leadKind: rest[0]?.kind ?? null } };
}
