/**
 * The Today "Decision Queue" (docs/ui-patterns.md, "Decision Queue"; UI pass 3 sheet 1, topic 1 V1): ONE next action and
 * at most three prioritised decisions, with the rest behind "See all (N)". Pure and import-free; byte-identical twin of
 * mobile/src/lib/decisionQueue.ts. Web and the app feed it the same real Dashboard + Matchup data and render the result
 * with the same shared templates.
 *
 * Nothing is invented: every decision is read from a field the Dashboard already has (matchup suggested moves, the
 * "This week" rows, the briefing items, the trade window). The queue only DEDUPES and ORDERS:
 *   - the lineup issue is one decision no matter how many sources mention it (moves, the lineup row, a needs-attention
 *     entry, an injury alert about the same player);
 *   - all waiver sources (the waiver row and waiver briefing items) are one decision;
 *   - the same alert title never appears twice;
 *   - plain trade ideas stay in the Trade ideas module below; a trade idea only enters the queue as part of the
 *     "Trade deadline" decision (the expiry is what makes it urgent).
 *
 * Order: score desc (see DECISION_WEIGHTS), then impact desc, then a fixed kind order, then key, so the same input always gives the
 * same queue. Free vs Pro is unchanged: the server already caps the items a Free account sees, and the queue only surfaces
 * the "N more on Pro" line when `hiddenCount` says there are some.
 */

// SHARED BEGIN
export const DECISION_VISIBLE_LIMIT = 3;

export type DecisionKind = "live_draft" | "lineup" | "deadline" | "injury" | "waiver" | "draft" | "item";
export type DecisionTone = "danger" | "warning" | "accent" | "success";
export type DecisionTarget = "matchup" | "waivers" | "trade_hub" | "gm_plan" | "draft_center" | "live_draft" | "item";

/**
 * Ranking (why it is a score and not one constant per kind). A fixed number per kind meant a one-point lineup nudge
 * always beat a high-value waiver claim, and a lineup row could never lose to anything. A good first action is the one
 * that is lost soonest AND is worth the most AND cannot be undone later AND can actually be done now, so the score
 * weighs those four real factors (each 0-100):
 *   clock       35%  time left before it is gone (hours to the first kickoff that locks a starter, deadline weeks left,
 *                    waiver day, a live pick). A strong move that can wait should not outrank a weaker one that cannot.
 *   size        30%  points or value moved (swap gain in points, waiver score, trade ideas, injury/news score).
 *   permanence  20%  how hard it is to take back: a lineup lock, a trade deadline or a waiver run cannot be redone;
 *                    reading a news item can wait.
 *   doable      15%  whether a concrete one-tap fix exists. A decision with nothing to do yet (a hole with no bench
 *                    replacement, a deadline with no idea ready) is "already handled as far as we can tell" and drops.
 * A decision the user already handled never enters the queue at all (no hole, no waiver add, no deadline in range), so it
 * shows under "All clear". Waiver day is a fixed Tue/Wed rule (isWaiverDay), not each league's own setting. Ties go to
 * the larger size, then the fixed kind order, then the key, so the same input always gives the same order.
 * `urgency` on a Decision is this score (0-100, one decimal).
 */
export const DECISION_WEIGHTS = { clock: 0.35, size: 0.3, permanence: 0.2, doable: 0.15 } as const;

export interface DecisionFactors {
  clock: number;
  size: number;
  permanence: number;
  doable: number;
}

const clamp100 = (n: number): number => Math.max(0, Math.min(100, n));

/** The weighted 0-100 score of the four factors. */
export function decisionScore(f: DecisionFactors): number {
  const w = DECISION_WEIGHTS;
  return Math.round(clamp100(f.clock * w.clock + f.size * w.size + f.permanence * w.permanence + f.doable * w.doable) * 10) / 10;
}

/** Clock factor from hours left: under 3h is almost gone, a day is still urgent, past a few days it can wait. */
export function clockFromHours(hours: number | null | undefined, fallback: number): number {
  if (hours == null || !Number.isFinite(hours)) return fallback;
  if (hours <= 3) return 100;
  if (hours <= 24) return 85;
  if (hours <= 72) return 60;
  return 40;
}

const KIND_ORDER: Record<DecisionKind, number> = { live_draft: 0, lineup: 1, deadline: 2, injury: 3, waiver: 4, draft: 5, item: 6 };

const KIND_LABEL: Record<DecisionKind, string> = {
  live_draft: "DRAFT",
  lineup: "LINEUP",
  deadline: "DEADLINE",
  injury: "INJURY",
  waiver: "WAIVERS",
  draft: "DRAFT",
  item: "TOP PRIORITY",
};

export interface DecisionMovePlayer {
  player_id: string | null;
  name: string | null;
  position: string | null;
  team: string | null;
  tier: string | null;
  injury_label: string;
}

export interface DecisionMove {
  start: DecisionMovePlayer;
  over: DecisionMovePlayer | null;
  over_reason: "bye_week" | "ruled_out" | "empty_slot" | null;
  gain: number | null;
  locked: boolean;
}

export interface DecisionWeekRow {
  key: string;
  status: string;
  tone: string;
  headline: string;
  why: string;
  cta_label: string | null;
  route: string | null;
  player_id: string;
}

export interface DecisionItem {
  category: string;
  headline: string;
  reason: string;
  destination: string;
  route_player_id: string;
  route_player_name: string;
  route_player_position: string;
  route_player_team: string;
  route_player_tier: string;
  route_player_score: number | null;
  route_player_injury_status?: string;
  mentioned_players?: ReadonlyArray<{ player_id: string }> | null;
  presentation?: { trade_package?: unknown } | null;
}

export interface DecisionTradeWindow {
  trade_deadline_week: number | null;
  current_week: number | null;
  trade_deadline_passed: boolean;
}

export interface DecisionInput<T extends DecisionItem = DecisionItem> {
  /** Injected so tests (and the weekday rule) are deterministic. */
  now: Date;
  /** Matchup suggested moves, once the matchup read has settled (null while unknown). */
  moves: ReadonlyArray<DecisionMove> | null | undefined;
  /** Matchup open slots (count). */
  openSlots?: number;
  thisWeek: {
    week: number | null;
    rows: ReadonlyArray<DecisionWeekRow>;
    next_action: { headline: string; why: string; cta_label: string; route: string } | null;
    waiver_day_of_week?: number | null;
  } | null | undefined;
  items: ReadonlyArray<T>;
  tradeWindow: DecisionTradeWindow | null | undefined;
  /** Trade ideas the Dashboard found (a real give/get package each). */
  tradeIdeaCount?: number;
  entitlement?: { isPremium: boolean; hiddenCount: number } | null;
  /** This week's opponent, for the empty state's "next game" line. */
  nextGame?: { week: number | null; opponentName: string } | null;
  /** The snapshot's injured-starter count: an empty queue never claims "nothing needs you" over injured starters. */
  injuredStarters?: number | null;
  /** Earliest kickoff (epoch ms) among starters whose game has not started: when the lineup locks. Null/absent when unknown. */
  lockAtMs?: number | null;
  /** The cut the waivers read suggests for `addId` (waiverCutFor); the waiver decision carries it when `addId` is its lead add. */
  waiverCut?: { addId: string; drop: DecisionPlayer } | null;
}

/** The slice of a waivers response the cut lookup reads (web WaiversResponse and mobile WaiversResponse both satisfy it). */
export interface WaiverCutSource {
  priority_adds: ReadonlyArray<{
    player_id: string;
    drop_suggestion?: { drop: { player_id: string; name: string; position: string; team?: string | null; tier?: string | null; action?: string } | null } | null;
  }>;
}

/**
 * A briefing item that is a waiver add. The server files the waiver tile as `top_priority` only when it is the single primary
 * recommendation; otherwise (a trade or lineup need outranks it, or the full Dashboard pass adds the trade tile after the first
 * pass) the SAME tile arrives as `waiver_opportunity`. Reading only `top_priority` made the waiver row flip between "Add X" and
 * "No adds worth it" from one load to the next, so both categories count.
 */
export function isWaiverAddItem(i: Pick<DecisionItem, "category" | "destination"> & Partial<DecisionItem>): boolean {
  return (i.category === "top_priority" || i.category === "waiver_opportunity") && i.destination === "waivers" && !isTrade(i as DecisionItem);
}

/** The player the waiver decision leads with (its first named add), so the caller knows whose cut to look up; null when no waiver add is named. */
export function waiverLeadId(items: ReadonlyArray<DecisionItem>): string | null {
  const lead = items.find((i) => isWaiverAddItem(i) && i.route_player_id && i.route_player_name);
  return lead ? lead.route_player_id : null;
}

/** The suggested cut for the add `addId` (the Today waiver row's lead player), as a DecisionPlayer; null when there is none. */
export function waiverCutFor(waivers: WaiverCutSource | null | undefined, addId: string | null | undefined): { addId: string; drop: DecisionPlayer } | null {
  if (!waivers || !addId) return null;
  const drop = (waivers.priority_adds ?? []).find((p) => p.player_id === addId)?.drop_suggestion?.drop;
  if (!drop) return null;
  return {
    addId,
    drop: { id: drop.player_id, name: drop.name, position: drop.position, team: drop.team ?? null, tier: drop.tier ?? null, injuryStatus: null, note: drop.action === "move_to_ir" ? "To IR" : "Drop", stat: null },
  };
}

export interface DecisionPlayer {
  id: string | null;
  name: string;
  position: string | null;
  team: string | null;
  tier: string | null;
  injuryStatus: string | null;
  /** The muted second line under the name ("On bye this week", "FAAB $6"). */
  note: string | null;
  /** The one figure at the right edge ("+4.1" with caption "GAIN"). */
  stat: { value: string; label: string } | null;
}

export interface DecisionAction {
  label: string;
  target: DecisionTarget;
  /** Waivers / Trade Hub open on this player when set. */
  playerId?: string;
}

/** One lineup problem with its fix: a starter who is out / on bye / injured, the best healthy bench player for the slot, and the projected gain. */
export interface DecisionSwap {
  key: string;
  /** The starter with the problem; null for an empty slot. */
  out: DecisionPlayer | null;
  /** "OUT", "BYE", "Questionable": the short status shown beside the name. */
  status: string;
  /** The longer reason for the collapsed row ("On bye this week", "Ruled out this week", or the injury label). */
  reason: string;
  tone: "danger" | "warning";
  /** The bench replacement (the move's `start`). */
  replacement: DecisionPlayer | null;
  gain: number | null;
}

export interface Decision<T extends DecisionItem = DecisionItem> {
  key: string;
  kind: DecisionKind;
  /** 1-based position in the ordered queue. */
  rank: number;
  urgency: number;
  impact: number;
  tone: DecisionTone;
  /** Small caps kicker: LINEUP, WAIVERS, DEADLINE. */
  label: string;
  title: string;
  /** One line shown collapsed under the title. */
  summary: string;
  /** The reasons, shown when the row expands. */
  why: string | null;
  players: DecisionPlayer[];
  primary: DecisionAction;
  /** The briefing item behind it, so the page can render its full card when expanded. */
  item: T | null;
  /** Extra expanded-only facts ("2 trade ideas", "Deadline Wk 12"). */
  facts: string[];
  /** The lineup decision's one-tap fixes (empty on every other decision). Locked moves are never in here. */
  swaps: DecisionSwap[];
  /**
   * The waiver decision's cut for its lead add, when the waivers read has one (see waiverCutFor): Today's top-add row shows
   * it as the add -> drop pair. Absent / null on every other decision, and when the league has no cut to name.
   */
  drop?: DecisionPlayer | null;
}

export interface DecisionQueue<T extends DecisionItem = DecisionItem> {
  /** Every decision, ordered. */
  all: Decision<T>[];
  /** At most DECISION_VISIBLE_LIMIT. */
  visible: Decision<T>[];
  /** The rest, behind "See all (N)". */
  rest: Decision<T>[];
  /** "See all (N)" count: every decision. 0 when nothing needs the user. */
  total: number;
  /** The one next action the hero leads with. Null when the queue is empty. */
  next: Decision<T> | null;
  /** Free account with moves hidden behind Pro: the "N more on Pro" line. */
  proUpsell: { hidden: number } | null;
  /** Set only when `all` is empty. */
  empty: { title: string; detail: string | null } | null;
}

const EMPTY_TITLE = "Nothing needs you this week";

/** Case/punctuation/"(+N more)"-insensitive title, so the same alert never shows twice. */
function normTitle(title: string | null | undefined): string {
  return (title ?? "")
    .toLowerCase()
    .replace(/\(\+\d+ more\)/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const round1 = (n: number): number => Math.round(n * 10) / 10;
const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The league's waiver day (Sleeper numbering, Monday = 0) and the day before it; Tuesday and Wednesday when unknown (same rule as lib/todayPlan.ts). */
export function isWaiverDay(now: Date, leagueWaiverDay?: number | null): boolean {
  const day = now.getDay();
  if (typeof leagueWaiverDay === "number" && Number.isInteger(leagueWaiverDay) && leagueWaiverDay >= 0 && leagueWaiverDay <= 6) {
    return day === leagueWaiverDay || day === (leagueWaiverDay + 1) % 7;
  }
  return day === 2 || day === 3;
}

/** "Next up: Week 7 vs Mock Mavericks" (or the pieces that are known); null when nothing is known. Never guessed. */
export function nextGameLine(nextGame: { week: number | null; opponentName: string } | null | undefined): string | null {
  if (!nextGame) return null;
  const opp = nextGame.opponentName?.trim();
  if (nextGame.week != null && opp) return `Next up: Week ${nextGame.week} vs ${opp}`;
  if (opp) return `Next up: vs ${opp}`;
  if (nextGame.week != null) return `Next up: Week ${nextGame.week}`;
  return null;
}

function mapPlayer(p: DecisionMovePlayer, note: string | null, stat: DecisionPlayer["stat"]): DecisionPlayer {
  return {
    id: p.player_id,
    name: p.name ?? "",
    position: p.position,
    team: p.team,
    tier: p.tier,
    injuryStatus: p.injury_label || null,
    note,
    stat,
  };
}

function itemPlayer(item: DecisionItem, note: string | null): DecisionPlayer | null {
  if (!item.route_player_id || !item.route_player_name) return null;
  return {
    id: item.route_player_id,
    name: item.route_player_name,
    position: item.route_player_position || null,
    team: item.route_player_team || null,
    tier: item.route_player_tier || null,
    injuryStatus: item.route_player_injury_status || null,
    note,
    stat: null,
  };
}

function isTrade(item: DecisionItem): boolean {
  return Boolean(item.presentation && item.presentation.trade_package);
}

/** "OUT" / "BYE" / the injury label ("Questionable") for the starter being swapped out. */
function swapStatus(m: DecisionMove): { status: string; tone: "danger" | "warning" } {
  if (m.over_reason === "bye_week") return { status: "BYE", tone: "danger" };
  if (m.over_reason === "ruled_out") return { status: m.over?.injury_label?.trim() || "OUT", tone: "danger" };
  const label = m.over?.injury_label?.trim() || "Injured";
  return { status: label, tone: /^(questionable|q)$/i.test(label) ? "warning" : "danger" };
}

/**
 * The lineup problems that have a fix: starters who are out, on bye or injured with a healthy bench player to start
 * instead, plus empty slots. A move whose game has started (`locked`, Sleeper locks it, see modules/lineup_lock.py) is
 * never offered. Biggest gain first.
 */
export function lineupSwaps(moves: ReadonlyArray<DecisionMove> | null | undefined): DecisionSwap[] {
  const rows: DecisionSwap[] = [];
  for (const [i, m] of (moves ?? []).entries()) {
    if (m.locked || !m.start.name) continue;
    const gain = m.gain != null && m.gain > 0 ? round1(m.gain) : null;
    const replacement = mapPlayer(m.start, null, null);
    if (m.over_reason === "empty_slot") {
      rows.push({ key: `slot-${i}`, out: null, status: "OPEN SLOT", reason: "Empty starter slot", tone: "warning", replacement, gain });
      continue;
    }
    const hard = m.over_reason === "bye_week" || m.over_reason === "ruled_out";
    if (!m.over || !m.over.name || !(hard || m.over.injury_label?.trim())) continue;
    const { status, tone } = swapStatus(m);
    const reason = m.over_reason === "bye_week" ? "On bye this week" : m.over_reason === "ruled_out" ? "Ruled out this week" : status;
    rows.push({ key: `swap-${m.over.player_id ?? i}`, out: mapPlayer(m.over, null, null), status, reason, tone, replacement, gain });
  }
  return rows.sort((a, b) => (b.gain ?? 0) - (a.gain ?? 0));
}

function lineupDecision(input: DecisionInput): Decision | null {
  const swaps = lineupSwaps(input.moves);
  const holes = swaps.filter((s) => s.out);
  const hard = (input.moves ?? []).filter((m) => !m.locked && (m.over_reason === "bye_week" || m.over_reason === "ruled_out") && m.over && m.over.name).length;
  const soft = holes.length - hard;
  const empty = swaps.filter((s) => !s.out).length + Math.max(0, input.openSlots ?? 0);
  const weekRow = (input.thisWeek?.rows ?? []).find((r) => r.key === "lineup" && r.tone === "risk") ?? null;
  if (holes.length === 0 && empty === 0 && !weekRow) return null;

  const players: DecisionPlayer[] = holes.slice(0, DECISION_VISIBLE_LIMIT).map((s) => ({
    ...(s.out as DecisionPlayer),
    note: `${s.reason}${s.replacement?.name ? ` · Start ${s.replacement.name} instead` : " · Needs a replacement"}`,
    stat: s.gain != null ? { value: `+${s.gain.toFixed(1)}`, label: "GAIN" } : null,
  }));
  const impact = Math.min(99, round1(swaps.reduce((sum, s) => sum + (s.gain ?? 0), 0)));
  const parts: string[] = [];
  if (hard > 0) parts.push(`${plural(hard, "starter")} can't play (bye or out)`);
  if (soft > 0) parts.push(`${plural(soft, "injured starter")}`);
  if (empty > 0) parts.push(plural(empty, "open slot"));
  const title = parts.length > 0 ? parts.join(", ") : (weekRow?.headline ?? "Fix your lineup");
  const best = holes[0];
  const swap = best?.replacement?.name ? `Best swap: start ${best.replacement.name}${best.out?.name ? ` over ${best.out.name}` : ""}${best.gain ? ` (+${best.gain} pts)` : ""}` : null;
  const summary = swap ?? weekRow?.why ?? (parts.length > 0 ? "Fix it before lineups lock" : "A starter cannot play this week");
  const facts = holes.length > 0 && impact > 0 ? [`Swaps add about ${impact.toFixed(1)} projected points`] : [];
  return {
    key: "lineup",
    kind: "lineup",
    rank: 0,
    urgency: decisionScore({
      clock: clockFromHours(input.lockAtMs != null ? (input.lockAtMs - input.now.getTime()) / 3_600_000 : null, 70),
      size: impact > 0 ? impact * 12 : 40,
      permanence: 85,
      doable: swaps.some((x) => x.replacement) ? 100 : 30,
    }),
    impact,
    tone: "danger",
    label: KIND_LABEL.lineup,
    title,
    summary,
    why: weekRow?.why ?? (holes.length > 0 ? "A starter who is out or on bye scores nothing. The swap below is the best healthy replacement on your roster." : null),
    players,
    primary: { label: "Fix lineup", target: "matchup" },
    item: null,
    facts,
    swaps,
  };
}

function deadlineDecision(input: DecisionInput): Decision | null {
  const w = input.tradeWindow;
  if (!w || w.trade_deadline_passed || w.trade_deadline_week == null) return null;
  const current = w.current_week;
  if (current == null || current > w.trade_deadline_week) return null;
  const left = w.trade_deadline_week - current;
  if (left > 1) return null;
  const ideas = Math.max(0, input.tradeIdeaCount ?? 0);
  const when = left === 0 ? `This week (Wk ${w.trade_deadline_week})` : `1 wk left (Wk ${w.trade_deadline_week})`;
  return {
    key: "deadline",
    kind: "deadline",
    rank: 0,
    urgency: decisionScore({ clock: left === 0 ? 90 : 55, size: Math.max(20, ideas * 25), permanence: 100, doable: ideas > 0 ? 100 : 30 }),
    impact: ideas,
    tone: "warning",
    label: KIND_LABEL.deadline,
    title: `Trade deadline: ${when}`,
    summary: ideas > 0 ? `${plural(ideas, "trade idea")} ready to review` : "Trades lock after the deadline",
    why: "Trades lock after the deadline. Review your plan before then.",
    players: [],
    primary: ideas > 0 ? { label: "Review ideas", target: "trade_hub" } : { label: "Open GM Plan", target: "gm_plan" },
    item: null,
    facts: ideas > 0 ? [plural(ideas, "trade idea")] : [],
    swaps: [],
  };
}

function waiverDecision(input: DecisionInput, taken: Set<string>): Decision | null {
  const waiverItems = input.items.filter(isWaiverAddItem);
  const row = (input.thisWeek?.rows ?? []).find((r) => r.key === "waiver") ?? null;
  if (waiverItems.length === 0 && !row) return null;
  const players: DecisionPlayer[] = [];
  const seen = new Set<string>();
  const add = (p: DecisionPlayer | null) => {
    if (!p || (p.id && seen.has(p.id))) return;
    if (p.id) seen.add(p.id);
    players.push(p);
  };
  for (const item of waiverItems) add(itemPlayer(item, item.headline));
  const top = waiverItems[0] ?? null;
  const rowPlayer = row?.player_id ? row.player_id : "";
  if (row && rowPlayer && !seen.has(rowPlayer)) {
    // The row's player was not in a waiver card: it is still the same single waiver decision.
    players.push({ id: rowPlayer, name: "", position: null, team: null, tier: null, injuryStatus: null, note: row.headline, stat: null });
  }
  const named = players.filter((p) => p.name);
  for (const item of waiverItems) taken.add(normTitle(item.headline));
  const day = isWaiverDay(input.now, input.thisWeek?.waiver_day_of_week);
  const impact = Math.max(0, ...waiverItems.map((i) => i.route_player_score ?? 0));
  const title = top ? top.headline : (row?.headline ?? "Waiver opportunity");
  const first = named[0] ?? null;
  return {
    key: "waiver",
    kind: "waiver",
    rank: 0,
    urgency: decisionScore({ clock: day ? 80 : 35, size: impact > 0 ? impact : 40, permanence: day ? 90 : 50, doable: named.length > 0 ? 100 : 40 }),
    impact,
    tone: "accent",
    label: KIND_LABEL.waiver,
    title,
    summary: day ? "Waivers clear today and tomorrow" : (row?.why ?? top?.reason ?? "A waiver add fits your roster"),
    why: [top?.reason, row && row.why !== top?.reason ? row.why : null].filter(Boolean).join(" ") || null,
    players: named,
    primary: { label: named.length > 1 ? "Review adds" : "Claim", target: "waivers", playerId: first?.id ?? (rowPlayer || undefined) },
    item: top,
    facts: named.length > 1 ? [`${named.length} recommended adds`] : [],
    swaps: [],
    drop: input.waiverCut && first?.id === input.waiverCut.addId ? input.waiverCut.drop : null,
  };
}

function nextActionDecision(input: DecisionInput): Decision | null {
  const next = input.thisWeek?.next_action;
  if (!next) return null;
  const live = next.route === "live_draft";
  if (!live && next.route !== "draft_center") return null; // trade_hub / connect_league are not decisions here
  return {
    key: live ? "live_draft" : "draft",
    kind: live ? "live_draft" : "draft",
    rank: 0,
    urgency: live ? decisionScore({ clock: 100, size: 100, permanence: 100, doable: 100 }) : decisionScore({ clock: 40, size: 50, permanence: 40, doable: 100 }),
    impact: 0,
    tone: live ? "danger" : "accent",
    label: KIND_LABEL[live ? "live_draft" : "draft"],
    title: next.headline,
    summary: next.why,
    why: next.why,
    players: [],
    primary: { label: next.cta_label || (live ? "Join draft" : "Open draft"), target: live ? "live_draft" : "draft_center" },
    item: null,
    facts: [],
    swaps: [],
  };
}

function itemTarget(destination: string): DecisionTarget {
  if (destination === "waivers") return "waivers";
  if (destination === "trade_hub") return "trade_hub";
  if (destination === "draft_center") return "draft_center";
  return "item";
}

function itemVerb(destination: string): string {
  if (destination === "waivers") return "Claim";
  if (destination === "trade_hub") return "Review";
  if (destination === "draft_center") return "Open draft";
  return "Open";
}

/** The empty queue's message. Injured starters with no better bench option say so instead of "Nothing needs you". */
function emptyState(input: DecisionInput): { title: string; detail: string | null } {
  const injured = Math.max(0, input.injuredStarters ?? 0);
  if (injured > 0) {
    return { title: "No better lineup swaps", detail: `${plural(injured, "starter")} ${injured === 1 ? "is" : "are"} injured, but no bench player projects higher.` };
  }
  return { title: EMPTY_TITLE, detail: nextGameLine(input.nextGame) };
}

/** Build the ordered, deduped, capped queue. */
export function buildDecisionQueue<T extends DecisionItem>(input: DecisionInput<T>): DecisionQueue<T> {
  const out: Decision<T>[] = [];
  const takenTitles = new Set<string>();

  const lineup = lineupDecision(input);
  if (lineup) out.push(lineup as Decision<T>);
  const lineupIds = new Set((lineup?.players ?? []).map((p) => p.id).filter(Boolean) as string[]);

  const deadline = deadlineDecision(input);
  if (deadline) out.push(deadline as Decision<T>);

  const waiver = waiverDecision(input, takenTitles);
  if (waiver) out.push(waiver as Decision<T>);

  const draft = nextActionDecision(input);
  if (draft) out.push(draft as Decision<T>);

  const waiverPlayerIds = new Set((waiver?.players ?? []).map((p) => p.id).filter(Boolean) as string[]);
  for (const item of input.items) {
    if (item.category !== "top_priority") continue;
    if (isTrade(item)) continue; // trade ideas live in the Trade ideas module (and the deadline decision)
    if (item.destination === "waivers") continue; // merged into the one waiver decision
    const title = normTitle(item.headline);
    if (!title || takenTitles.has(title)) continue;
    const mentioned = (item.mentioned_players ?? []).map((p) => p.player_id).filter(Boolean);
    const coveredByLineup =
      (item.route_player_id && lineupIds.has(item.route_player_id)) || (mentioned.length > 0 && mentioned.every((id) => lineupIds.has(id)));
    if (coveredByLineup) continue; // the lineup decision already says it (the lineup issue appears once)
    if (item.route_player_id && waiverPlayerIds.has(item.route_player_id)) continue;
    takenTitles.add(title);
    const injured = Boolean(item.route_player_injury_status && item.route_player_injury_status.trim());
    const kind: DecisionKind = injured ? "injury" : "item";
    const player = itemPlayer(item, injured ? (item.route_player_injury_status ?? null) : null);
    out.push({
      key: `item-${out.length}-${title.replace(/ /g, "-").slice(0, 40)}`,
      kind,
      rank: 0,
      urgency: decisionScore({ clock: injured ? 60 : 40, size: item.route_player_score != null && item.route_player_score > 0 ? item.route_player_score : 30, permanence: injured ? 40 : 30, doable: 70 }),
      impact: item.route_player_score ?? 0,
      tone: injured ? "danger" : "accent",
      label: KIND_LABEL[kind],
      title: item.headline,
      summary: item.reason,
      why: item.reason || null,
      players: player ? [player] : [],
      primary: { label: itemVerb(item.destination), target: itemTarget(item.destination), playerId: item.route_player_id || undefined },
      item,
      facts: [],
      swaps: [],
    });
  }

  out.sort((a, b) => b.urgency - a.urgency || b.impact - a.impact || KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  out.forEach((d, i) => {
    d.rank = i + 1;
  });

  const ent = input.entitlement;
  const proUpsell = ent && !ent.isPremium && ent.hiddenCount > 0 ? { hidden: ent.hiddenCount } : null;
  return {
    all: out,
    visible: out.slice(0, DECISION_VISIBLE_LIMIT),
    rest: out.slice(DECISION_VISIBLE_LIMIT),
    total: out.length,
    next: out[0] ?? null,
    proUpsell,
    empty: out.length === 0 ? emptyState(input) : null,
  };
}

export interface DecisionSummaryPart {
  key: string;
  text: string;
  tone?: DecisionTone | "muted";
  strong?: boolean;
}

/** The collapsed summary line: the title (bold, toned) then the one-line reason ("1 starter on bye or out"). */
export function decisionSummaryParts(d: Decision): DecisionSummaryPart[] {
  const parts: DecisionSummaryPart[] = [{ key: "title", text: d.title, tone: d.tone, strong: true }];
  if (d.summary && d.summary !== d.title) parts.push({ key: "summary", text: d.summary, tone: "muted" });
  return parts;
}

/** "See all (N)" label; the toggle reads "Show top 3" once opened. Null when nothing is hidden. */
export function seeAllLabel(queue: { total: number; rest: unknown[] }, open: boolean): string | null {
  if (queue.rest.length === 0) return null;
  return open ? `Show top ${DECISION_VISIBLE_LIMIT}` : `See all (${queue.total})`;
}
// SHARED END
