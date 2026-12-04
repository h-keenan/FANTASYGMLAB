/**
 * The desktop Top-moves rail (design plan step 5): the decisions Today already computes, as at most four one-action face
 * rows beside the matchup hero. Pure and web-only; nothing here is estimated: every row is an existing overview row
 * (waiver add, trade) (the lineup move lives in the hero), and a row with no action or no data is simply not listed.
 */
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

/**
 * The lineup move is NOT a rail row: the hero's "Best move" strip carries it (one home per action). The waiver and trade
 * tiles are hidden from the bento at 1024+ because the rail owns them there.
 */
export function buildTopMovesRail(overview: TodayOverview): TopMoveRow[] {
  const rows: TopMoveRow[] = [];
  for (const r of overview.rows) {
    if (r.state !== "act" || !r.action) continue;
    if (r.key === "waivers" && r.players[0]) {
      rows.push({ key: "waivers", kicker: "Waiver", title: `Add ${r.players[0].name}`, sub: r.reason ?? r.caption, player: r.players[0], action: r.action });
    } else if (r.key === "trades" && (r.get[0] ?? r.give[0])) {
      rows.push({ key: "trades", kicker: "Trade", title: r.partner ? `Trade with ${r.partner}` : r.status, sub: r.caption ?? r.chip, player: (r.get[0] ?? r.give[0]) as OverviewPlayer, action: r.action });
    }
  }
  return rows.slice(0, RAIL_MAX_ROWS);
}
