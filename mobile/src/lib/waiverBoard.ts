// The Waiver Board (modules/waiver_board.py): types and every sentence both clients show. Pure; web and app render
// the same copy from here (identical twin: web-next/src/lib and mobile/src/lib).
import type { WaiverPlayer } from "./api";

export type BoardCategory = "upgrades" | "streamers" | "stashes" | "block" | "next_year" | "dynasty_upside" | "swap";

export const BOARD_CATEGORY_ORDER: ReadonlyArray<BoardCategory> = ["upgrades", "streamers", "stashes", "block", "next_year", "dynasty_upside", "swap"];

/** Short chip label per category (the column's own `label` is the card title). */
export const BOARD_CHIP_LABEL: Record<BoardCategory, string> = {
  upgrades: "Upgrades",
  stashes: "Stashes",
  block: "Block",
  streamers: "Streamers",
  next_year: "Next year",
  dynasty_upside: "Dynasty upside",
  swap: "Dead weight",
};

/** One line under each card title. */
export const BOARD_CATEGORY_BLURB: Record<BoardCategory, string> = {
  upgrades: "Beats one of your starters. Ranked by lineup points per week.",
  stashes: "Handcuffs to your own starters. Insurance, ranked below upgrades and streamers.",
  block: "Players your likely playoff opponents need. Ranked by points they would gain.",
  streamers: "Weak-spot matchups at TE, K and FLEX. One week only.",
  next_year: "Dynasty: young players with rising roles. Ranked by projected value gain.",
  dynasty_upside: "Dynasty: young, valuable players who have not produced yet. Every reason comes from the data we hold.",
  swap: "Your worst bench player against the best available.",
};

export interface WaiverBoardSignal {
  key: "role" | "volume" | "output" | "outlook";
  label: string;
  /** true = supports the move, false = argues against, null = no data. */
  agree: boolean | null;
  text: string;
}

export interface WaiverBoardUsage {
  snap_pct: number | null;
  target_share_pct?: number | null;
  snap_delta: number | null;
  direction: "up" | "down" | "flat" | "unknown";
  volume: { per_game: number; unit: string; good: number } | null;
  flag: { key: string; label: string; tone: string } | null;
}

export interface WaiverBoardPlayerRef {
  player_id: string;
  name: string | null;
  position: string | null;
}

export interface WaiverBoardDropCost {
  player_id: string;
  name: string | null;
  position: string | null;
  /** League-wide rank by value at his position. */
  position_rank: number | null;
  ppg: number | null;
  value: number;
  start_share: number;
  /** The add's value minus his value. */
  value_delta: number;
  ppg_delta: number | null;
  lineup_pts_ros?: number | null;
  /** "You lose X (WR24, 9.8 ppg, value 2,768). Y vs him: +854 value, -1.2 ppg." */
  text: string;
}

export interface WaiverBoardItem extends WaiverPlayer {
  category: BoardCategory;
  also: string[];
  why: string;
  board_score: number;
  value: number;
  /** Value gained over the player you would cut (null when no cut is priced). */
  value_delta: number | null;
  lineup: {
    ppw?: number;
    ros?: number;
    bar?: number;
    vs_name?: string | null;
    vs_ppg?: number | null;
    at_risk_ppw?: number;
    week_gain?: number;
    week_proj?: number;
    vs_week_proj?: number;
    their_ppw?: number;
  };
  /** "now" = this season's points, "insurance" = a handcuff, "block" = denying a rival, "future" = value beyond this season. */
  kind: "now" | "insurance" | "block" | "future";
  /** 0-1 weighted choice score (category weight from posture and calendar times the pick's strength). */
  priority: number;
  /** Only on the Best move: one line on why it won (posture and calendar). */
  best_move_reason?: string;
  /** False when he has no real playing time (no usage, no current role): never the headline add, only a stash. */
  has_role?: boolean;
  /** "Stash, no role yet" on the one no-role stash the board shows below the headline. */
  stash_label?: string;
  add_drop: {
    add: WaiverBoardPlayerRef;
    drop: WaiverBoardPlayerRef | null;
    /** What the cut costs: rank, ppg, value and the delta against the add. Null with no cut. */
    drop_cost: WaiverBoardDropCost | null;
    open_spot: boolean;
    no_good_drop: boolean;
    /** A this-week pick whose cut gives up value but loses to the weighted gain (posture and calendar); the cost is shown. */
    weighted?: boolean;
    /** No legal cut: the user holds their spot. Never a recommendation to cut someone anyway. */
    hold: boolean;
    why: string;
  };
  evidence: {
    ppg: number | null;
    proj_ppg: number | null;
    position_rank: number | null;
    opponent: string | null;
    opponent_defense_tier: "tough" | "average" | "weak" | null;
    schedule_note?: string | null;
    usage: WaiverBoardUsage | null;
    roster_pct: number | null;
    cost: { text?: string; fair?: boolean };
  };
  signals: WaiverBoardSignal[];
  signals_agree: number;
  signals_known: number;
  signals_total: number;
  stash_kind?: "handcuff";
  upside_reasons?: string[];
  /** Dynasty upside only: true when he has no recorded NFL game (modules/waiver_never_played.py). */
  never_played?: boolean;
  depth?: { slot: number; ahead: { name: string; age: number | null } | null } | null;
  stash_for?: { player_id: string; name: string; position: string; ppg: number };
  block_for?: { team_name: string | null; seed: number | null; playoff_probability: number | null; meet_note: string | null; their_ppw: number };
  next_year_gain?: number;
  fills_future_gap?: boolean;
  week_only?: boolean;
}

export interface WaiverBoardColumn {
  label: string;
  count: number;
  items: WaiverBoardItem[];
  /** Why the card is empty, from the numbers; "" when it has items. */
  empty_reason: string;
}

export interface WaiverBoard {
  model_version: string;
  checked: number;
  actionable: number;
  total: number;
  counts: Record<BoardCategory, number>;
  needs: number;
  no_need: boolean;
  categories: Record<BoardCategory, WaiverBoardColumn>;
  /** Categories by their best pick's priority, so the order follows posture and calendar. */
  category_order?: BoardCategory[];
  priorities?: { now_weight: number; code: string; reason: string; posture: string; week: number | null; in_season: boolean; playoff_odds: number | null };
  best_move: WaiverBoardItem | null;
  /** A player with real long-term value but no role yet: a labelled stash in its own lower slot, never a lineup upgrade. */
  stash_pick?: WaiverBoardItem | null;
  not_shown: Array<{ category: BoardCategory; label: string; reason: string }>;
  /** player_id -> the category label he lives in (Explore all "Fits" column). */
  fits: Record<string, string>;
  cut: { player_id: string; name: string | null; value: number | null } | null;
}

/** The labelled stash line under the headline add; null without a no-role stash. Never framed as a lineup upgrade. */
export function stashSlot(board: Pick<WaiverBoard, "stash_pick">): { label: string; name: string; sub: string; why: string } | null {
  const p = board.stash_pick;
  if (!p) return null;
  const sub = [p.team || "FA", p.position, p.age != null ? `Age ${Math.round(p.age)}` : null].filter(Boolean).join(" \u00B7 ");
  return { label: p.stash_label ?? "Stash, no role yet", name: p.name ?? "Player", sub, why: (p.why ?? "").trim() };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * Visible categories in display order, each with its items. The "Best move" player is shown once, in the
 * Best move card, so he is left out of his category list (and that card's count) rather than repeated.
 */
export function boardColumns(board: WaiverBoard): Array<{ key: BoardCategory } & WaiverBoardColumn> {
  const bestId = board.best_move?.player_id;
  const order = board.category_order && board.category_order.length === BOARD_CATEGORY_ORDER.length ? board.category_order : BOARD_CATEGORY_ORDER;
  return order.map((key) => {
    const col = board.categories[key];
    const items = bestId ? col.items.filter((i) => i.player_id !== bestId) : col.items;
    const removed = col.items.length - items.length;
    const count = Math.max(0, col.count - removed);
    return { key, ...col, items, count, empty_reason: count === 0 && !col.empty_reason ? "Its only pick is your Best move, shown above." : col.empty_reason };
  });
}

/** Items shown before "see more" on a card. */
export const BOARD_PREVIEW_ITEMS = 2;

export interface BoardHero {
  headline: string;
  sub: string;
  chips: string[];
}

export function boardHero(board: WaiverBoard): BoardHero {
  const upgrades = board.counts.upgrades;
  const elsewhere = board.total - upgrades;
  const headline =
    board.total === 0
      ? "Nothing on the wire beats what you have."
      : board.no_need
        ? `Strong roster. ${plural(board.total, "move")} still help you.`
        : `${plural(board.total, "move")} help you today.`;
  const sub =
    board.total === 0
      ? "We checked every free agent against your starters, bench, playoff opponents and next year. Reasons are below."
      : board.no_need
        ? "Nothing on the wire is a need, so we also look for stashes, blocks, streamers and the future. Every pick shows its numbers."
        : "Every pick shows its numbers: usage, points, schedule, lineup math and cost.";
  return {
    headline,
    sub,
    chips: [
      `Checked ${board.checked} free agents`,
      `${upgrades} beat${upgrades === 1 ? "s" : ""} a starter`,
      plural(board.needs, "need"),
      `${elsewhere} help elsewhere`,
    ],
  };
}

export function signalsLine(item: Pick<WaiverBoardItem, "signals_agree" | "signals_total" | "signals_known">): string {
  const locked = item.signals_total - item.signals_known;
  return `${item.signals_agree} of ${item.signals_total} signals agree${locked > 0 ? ` (${locked} unknown)` : ""}`;
}

export function signalsConfidence(item: Pick<WaiverBoardItem, "signals_agree" | "signals_total">): "High confidence" | "Medium confidence" | "Low confidence" {
  const share = item.signals_total > 0 ? item.signals_agree / item.signals_total : 0;
  return share >= 0.75 ? "High confidence" : share >= 0.5 ? "Medium confidence" : "Low confidence";
}

/** Evidence rows for the Best move card (label, text, tone). */
export function evidenceRows(item: WaiverBoardItem): Array<{ label: string; text: string; tone: "good" | "neutral"; signal: WaiverBoardSignal["key"] }> {
  return item.signals.map((s) => ({
    label: s.label,
    text: s.text,
    tone: s.agree ? "good" : "neutral",
    signal: s.key,
  }));
}

/** The line under the add: "Add X, drop Y" / "Add X (open roster spot)" / "No good drop: hold your spot". */
export function addDropLine(item: Pick<WaiverBoardItem, "add_drop">): string {
  const { add, drop, open_spot, no_good_drop } = item.add_drop;
  if (drop) return `Add ${add.name}, drop ${drop.name}`;
  if (open_spot) return `Add ${add.name} (open roster spot, no cut)`;
  return no_good_drop ? "No good drop: hold your spot" : `Add ${add.name}`;
}

/** What the suggested cut costs (position rank, ppg, value and the delta against the add); null with no cut. */
export function dropCostLine(item: Pick<WaiverBoardItem, "add_drop">): string | null {
  return item.add_drop.drop_cost?.text ?? null;
}

/** One line on why the Best move won (posture and calendar). */
export function bestMoveReason(board: Pick<WaiverBoard, "best_move" | "priorities">): string | null {
  return board.best_move?.best_move_reason ?? board.priorities?.reason ?? null;
}

/** The headline sentence for a category with an `also` tag line. */
export function alsoLine(item: Pick<WaiverBoardItem, "also">): string | null {
  return item.also.length > 0 ? `Also: ${item.also.join(", ")}` : null;
}

/** Today's waiver tile: the best board item with its category, or null. Never "no adds" when the board has anything. */
export interface BoardTile {
  playerId: string;
  name: string;
  category: BoardCategory;
  text: string;
  summary: string;
}

const TILE_VERB: Record<BoardCategory, string> = {
  upgrades: "Upgrade",
  stashes: "Handcuff",
  block: "Block",
  streamers: "Streamer",
  next_year: "Next-year stash",
  dynasty_upside: "Dynasty upside stash",
  swap: "Swap",
};

const TILE_NOUN: Record<BoardCategory, [string, string]> = {
  upgrades: ["upgrade", "upgrades"],
  stashes: ["stash", "stashes"],
  block: ["block", "blocks"],
  streamers: ["streamer", "streamers"],
  next_year: ["next-year stash", "next-year stashes"],
  dynasty_upside: ["dynasty upside stash", "dynasty upside stashes"],
  swap: ["swap", "swaps"],
};

export function boardTile(board: WaiverBoard | null | undefined): BoardTile | null {
  const best = board?.best_move;
  if (!board || !best || board.total === 0) return null;
  const drop = best.add_drop.drop;
  const parts = BOARD_CATEGORY_ORDER.filter((c) => board.counts[c] > 0).map((c) => plural(board.counts[c], TILE_NOUN[c][0], TILE_NOUN[c][1]));
  return {
    playerId: best.player_id,
    name: best.name ?? "",
    category: best.category,
    text: `${TILE_VERB[best.category]}: add ${best.name}${drop ? `, drop ${drop.name}` : ""}`,
    summary: `${board.no_need ? "No needs" : `${plural(board.needs, "need")}`}, ${parts.join(", ")}`,
  };
}

// --- Explore all -----------------------------------------------------------------------------------------------

export type ExploreSort = "delta" | "ppg" | "value" | "rank";

export interface ExploreRow {
  player: WaiverPlayer;
  ppg: number | null;
  rank: number | null;
  tier: "tough" | "average" | "weak" | null;
  value: number;
  /** Value minus the cut's value (the player you would drop); null with no priced cut. */
  delta: number | null;
  fits: string | null;
  usage: WaiverBoardUsage | null;
}

export const EXPLORE_SORT_LABEL: Record<ExploreSort, string> = {
  delta: "Value gained",
  ppg: "PPG",
  value: "Value",
  rank: "Position rank",
};

export function exploreRows(players: ReadonlyArray<WaiverPlayer>, board: WaiverBoard | null | undefined): ExploreRow[] {
  const usage = new Map<string, WaiverBoardUsage | null>();
  if (board) for (const c of BOARD_CATEGORY_ORDER) for (const i of board.categories[c].items) usage.set(i.player_id, i.evidence.usage);
  if (board?.best_move) usage.set(board.best_move.player_id, board.best_move.evidence.usage);
  const cutValue = board?.cut?.value ?? null;
  return players
    .filter((p) => !p.stale_free_agent)
    .map((p) => {
      const value = p.score ?? 0;
      return {
        player: p,
        ppg: p.ppg ?? null,
        rank: p.position_rank ?? null,
        tier: p.opponent_defense_tier ?? null,
        value,
        delta: cutValue == null ? null : Math.round(value - cutValue),
        fits: board?.fits?.[p.player_id] ?? null,
        usage: usage.get(p.player_id) ?? null,
      };
    });
}

export function sortExplore(rows: ReadonlyArray<ExploreRow>, key: ExploreSort, descending = true): ExploreRow[] {
  const num = (r: ExploreRow): number | null =>
    key === "delta" ? r.delta : key === "ppg" ? r.ppg : key === "value" ? r.value : r.rank == null ? null : -r.rank;
  const dir = descending ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = num(a);
    const y = num(b);
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return (y - x) * dir;
  });
}

export function formatDelta(delta: number | null): string {
  if (delta == null) return "—";
  return `${delta > 0 ? "+" : ""}${delta.toLocaleString("en-US")}`;
}

export function usageArrow(u: WaiverBoardUsage | null): string {
  if (!u || u.snap_pct == null) return "—";
  const arrow = u.direction === "up" ? "↑ " : u.direction === "down" ? "↓ " : u.direction === "flat" ? "→ " : "";
  return `${arrow}${Math.round(u.snap_pct)}%`;
}
