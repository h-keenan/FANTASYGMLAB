/**
 * The desktop Top-moves rail (design plan step 5): the decisions Today already computes, as at most four one-action face
 * rows beside the matchup hero. Pure and web-only; nothing here is estimated: every row is an existing overview row
 * (waiver add, trade, news) or the hero's own best lineup move, and a row with no action or no data is simply not listed.
 */
import type { DecisionSwap } from "./decisionQueue.ts";
import type { OverviewAction, OverviewPlayer, TodayOverview } from "./todayOverview.ts";

export const RAIL_MAX_ROWS = 4;

export interface TopMoveRow {
  key: string;
  /** Small caps kicker: LINEUP, WAIVER, TRADE, NEWS. */
  kicker: string;
  title: string;
  /** One muted line under the title; null when there is none. */
  sub: string | null;
  /** The face on the row (never an initials stand-in beyond the shared avatar slot's own fallback). */
  player: OverviewPlayer;
  /** The one action; `swap` is set for the lineup row. */
  action: OverviewAction;
}

export function buildTopMovesRail(overview: TodayOverview, move: { text: string; swap: DecisionSwap } | null | undefined): TopMoveRow[] {
  const rows: TopMoveRow[] = [];
  const asPlayer = (p: NonNullable<DecisionSwap["replacement"]>): OverviewPlayer => ({ id: p.id ?? null, name: p.name, position: p.position ?? null, team: p.team ?? null, tier: p.tier ?? null });
  const lead = move?.swap.replacement ?? move?.swap.out ?? null;
  if (move && lead) {
    rows.push({
      key: "lineup",
      kicker: "Lineup",
      title: move.text,
      sub: move.swap.reason || null,
      player: asPlayer(lead),
      action: { label: "Set lineup", target: "matchup", playerId: null, swap: move.swap, link: null, alertKey: null },
    });
  }
  for (const r of overview.rows) {
    if (r.key === "lineup" || r.state !== "act" || !r.action) continue;
    if (r.key === "waivers" && r.players[0]) {
      rows.push({ key: "waivers", kicker: "Waiver", title: `Add ${r.players[0].name}`, sub: r.reason ?? r.caption, player: r.players[0], action: r.action });
    } else if (r.key === "trades" && (r.get[0] ?? r.give[0])) {
      rows.push({ key: "trades", kicker: "Trade", title: r.partner ? `Trade with ${r.partner}` : r.status, sub: r.caption ?? r.chip, player: (r.get[0] ?? r.give[0]) as OverviewPlayer, action: r.action });
    } else if (r.key === "news" && r.players[0]) {
      rows.push({ key: "news", kicker: "News", title: r.status, sub: r.caption, player: r.players[0], action: r.action });
    }
  }
  return rows.slice(0, RAIL_MAX_ROWS);
}
