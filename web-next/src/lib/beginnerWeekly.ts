/**
 * "Your 3 things this week": a short, plain-language list for accounts that told us they are new to fantasy
 * (experience level new_to_fantasy or beginner). Pure and import-light; byte-identical twin of
 * mobile/src/lib/beginnerWeekly.ts.
 *
 * Every item is read from what Today already computes (the six-row overview from lib/todayOverview.ts, and the
 * matchup line). Nothing is estimated and nothing is invented:
 *   - lineup  : the Lineup row. A real swap ("Start X over Y") when one exists, otherwise a confirmation that the
 *               starters are active. Skipped while the lineup is unknown.
 *   - waivers : the Waiver row, only when it names a real player to look at. Skipped when there are no adds, the
 *               read is pending or failed, or the verdict is only "Watch".
 *   - matchup : the week's opponent, only when the matchup read has landed.
 * An item with no data behind it is left out, so the list can be shorter than three, or empty (the card then
 * does not render). Maximum BEGINNER_WEEKLY_MAX items. No red, no scores, no predictions.
 */
import type { DecisionSwap } from "./decisionQueue";
import type { GlossaryKey } from "./glossary";
import { shortPlayerName } from "./playerNameDisplay.ts";
import type { OverviewPlayer, OverviewRow, TodayOverview } from "./todayOverview.ts";

export type BeginnerWeeklyKey = "lineup" | "waivers" | "matchup";
/** Where an item opens: the Matchup page (optionally on one swap) or Waivers (optionally on one player). */
export type BeginnerWeeklyTarget = "matchup" | "waivers";

export interface BeginnerWeeklyItem {
  key: BeginnerWeeklyKey;
  /** The plain action ("Start J. Vele over T. Williams"). */
  title: string;
  /** ONE sentence saying why it matters. */
  why: string;
  target: BeginnerWeeklyTarget;
  /** Waivers only: the player the page opens on. */
  playerId: string | null;
  /** Lineup only: the swap the Matchup planner opens on. */
  swap: DecisionSwap | null;
  /** The player the item is about, for the avatar (null for the matchup item). */
  player: OverviewPlayer | null;
}

export interface BeginnerWeeklyMatchup {
  week: number | null;
  opponentName: string;
}

export interface BeginnerWeeklyInput {
  overview: TodayOverview | null | undefined;
  matchup: BeginnerWeeklyMatchup | null | undefined;
}

export const BEGINNER_WEEKLY_MAX = 3;
export const BEGINNER_WEEKLY_TITLE = "Your 3 things this week";
/** Shown when fewer than three items have data behind them: the title never promises a number we cannot fill. */
export const BEGINNER_WEEKLY_TITLE_FEW = "Your things this week";

export function beginnerWeeklyTitle(count: number): string {
  return count >= BEGINNER_WEEKLY_MAX ? BEGINNER_WEEKLY_TITLE : BEGINNER_WEEKLY_TITLE_FEW;
}

/** Strictly a beginner answer. An unanswered account (null) behaves like advanced here: this card is a nudge, not help text. */
export function showsBeginnerWeekly(level: string | null | undefined): boolean {
  return level === "new_to_fantasy" || level === "beginner";
}

const rowFor = (overview: TodayOverview | null | undefined, key: OverviewRow["key"]): OverviewRow | null => overview?.rows.find((r) => r.key === key) ?? null;

function swapStatusPhrase(status: string): string {
  const s = status.trim().toUpperCase();
  if (s === "BYE") return "is on a bye this week";
  if (s === "OUT") return "is out this week";
  return `is listed as ${status.trim().toLowerCase()}`;
}

function lineupItem(row: OverviewRow | null): BeginnerWeeklyItem | null {
  if (!row || row.state === "muted") return null;
  if (row.state === "act") {
    const swap = row.swap;
    const out = swap?.out?.name ? shortPlayerName(swap.out.name) : null;
    const rep = swap?.replacement?.name ? shortPlayerName(swap.replacement.name) : null;
    if (swap && out && rep) {
      return {
        key: "lineup",
        title: `Start ${rep} over ${out}`,
        why: `${out} ${swapStatusPhrase(swap.status)}, and only players in your starting lineup score points.`,
        target: "matchup",
        playerId: null,
        swap,
        player: swap.replacement ? { id: swap.replacement.id ?? null, name: swap.replacement.name, position: swap.replacement.position ?? null, team: swap.replacement.team ?? null, tier: swap.replacement.tier ?? null } : null,
      };
    }
    return {
      key: "lineup",
      title: "Fix your lineup",
      why: `${row.status}: only players in your starting lineup score points.`,
      target: "matchup",
      playerId: null,
      swap: null,
      player: null,
    };
  }
  const m = /^(\d+)\/(\d+)$/.exec(row.big ?? "");
  return {
    key: "lineup",
    title: "Check your lineup is set",
    why: m ? `All ${m[2]} of your starters are active. Confirm the lineup in your league app before game time.` : "All of your starters are active. Confirm the lineup in your league app before game time.",
    target: "matchup",
    playerId: null,
    swap: null,
    player: null,
  };
}

function waiverItem(row: OverviewRow | null): BeginnerWeeklyItem | null {
  if (!row || row.state !== "act") return null;
  const player = row.players[0] ?? null;
  const action = row.action;
  if (!player || !player.name || !action || action.target !== "waivers") return null;
  const name = shortPlayerName(player.name);
  const reason = row.reason?.trim();
  // The server's own one-line summary when it wrote one, otherwise the plain fact that he is available.
  const why = reason ? (/[.!?]$/.test(reason) ? reason : `${reason}.`) : `${name} is available to add, and your team has room to improve.`;
  return { key: "waivers", title: `Check ${name} on waivers`, why, target: "waivers", playerId: action.playerId ?? player.id ?? null, swap: null, player };
}

function matchupItem(matchup: BeginnerWeeklyMatchup | null | undefined): BeginnerWeeklyItem | null {
  if (!matchup) return null;
  const opponent = matchup.opponentName?.trim();
  const week = matchup.week != null && Number.isFinite(matchup.week) && matchup.week > 0 ? Math.trunc(matchup.week) : null;
  if (!opponent && week == null) return null;
  const who = opponent ? `${week != null ? `Week ${week}: you play ${opponent}` : `You play ${opponent}`}` : `Week ${week}`;
  return { key: "matchup", title: "See your matchup", why: `${who}. See how the two lineups compare.`, target: "matchup", playerId: null, swap: null, player: null };
}

/** At most three items, in this order: lineup, waivers, matchup. Items without real data behind them are skipped. */
export function buildBeginnerWeekly(input: BeginnerWeeklyInput): BeginnerWeeklyItem[] {
  const items = [lineupItem(rowFor(input.overview, "lineup")), waiverItem(rowFor(input.overview, "waivers")), matchupItem(input.matchup)];
  return items.filter((i): i is BeginnerWeeklyItem => i != null).slice(0, BEGINNER_WEEKLY_MAX);
}

/** The collapsed one-line summary ("3 things" then the first action), as plain strings for CompactModule parts. */
export function beginnerWeeklySummary(items: ReadonlyArray<BeginnerWeeklyItem>): string[] {
  if (items.length === 0) return [];
  return [`${items.length} ${items.length === 1 ? "thing" : "things"}`, items[0].title];
}

/**
 * The glossary terms a Today tile actually shows, for its beginner-only "?" (InfoMark `glossary`). Only terms the tile's
 * own words or figures use: "Bid $4-$7" is FAAB, "starters active" is Starter, an out / bye starter is an injury
 * designation. Tiles with no jargon of their own (News) get none. Playoffs is deliberately NOT here: the Playoffs tile is a
 * plain row with no "?" (DashboardContent.beginner.test.tsx), so that term rides the "This week" heading's "?" instead.
 */
export function overviewTermKeys(row: Pick<OverviewRow, "key" | "state" | "chip">): GlossaryKey[] {
  switch (row.key) {
    case "lineup":
      return row.state === "act" ? ["starter", "injuryDesignations"] : ["starter"];
    case "waivers":
      return /^bid\b/i.test(row.chip ?? "") ? ["waivers", "faab"] : ["waivers"];
    case "trades":
      return ["trade"];
    case "nextWeek":
      return ["byeWeek"];
    default:
      return [];
  }
}
