/**
 * The Desk home: a grid of small panels, each with a title, one big fact and one short line. No lists on home. Pure view
 * model, byte-identical twin of mobile/src/lib/deskPanels.ts. Every fact is computed from the glance response the Desk
 * already has (nothing is fetched to draw home); a panel with no real data is left out, and a count that only means "not
 * loaded" is never shown as zero. Tapping a panel opens its rows (`detail`) in the shared Sheet.
 */
import {
  deskActions,
  deskLeagueRows,
  deskNews,
  deskPlayersOn,
  deskTradeIdeas,
  deskWaiverTargets,
  type DeskActionItem,
  type DeskIdeaItem,
  type DeskLeagueRow,
  type DeskPlayerOn,
  type DeskOptions,
  type GlanceLike,
} from "./desk.ts";
import { beginnerScore, beginnerThree, learnOneThing, type BeginnerScore, type BeginnerThing, type LearnItem } from "./beginnerDesk.ts";
import { deskSectionTitle, normalizeDeskLayout, DESK_SECTIONS, type DeskLayout, type DeskMode } from "./deskSections.ts";

export type DeskPanelDetail =
  | { kind: "leagues"; rows: DeskLeagueRow[] }
  | { kind: "actions"; rows: DeskActionItem[] }
  | { kind: "players"; rows: DeskPlayerOn[] }
  | { kind: "trades"; rows: DeskIdeaItem[] }
  | { kind: "waivers"; rows: DeskIdeaItem[] }
  | { kind: "news"; rows: DeskIdeaItem[] }
  | { kind: "score"; score: BeginnerScore }
  | { kind: "todo"; rows: BeginnerThing[] }
  | { kind: "learn"; item: LearnItem };

export interface DeskPanel {
  /** The section id (also the `?panel=` value that opens it). */
  id: string;
  title: string;
  /** The one big fact: "1 of 3", "2", "J. Cook for C. Lamb". */
  fact: string;
  /** The one short line under it: "winning", "to do". */
  line: string;
  detail: DeskPanelDetail;
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** The panel for one section, or null when it has no real data. */
export function deskPanel(id: string, glance: GlanceLike | null, mode: DeskMode, opts: DeskOptions & { day?: number } = {}): DeskPanel | null {
  const def = DESK_SECTIONS.find((s) => s.id === id);
  if (!def || !glance) return null;
  const title = deskSectionTitle(def, mode);
  const beginner = mode === "beginner";
  switch (id) {
    case "league_scores": {
      const rows = deskLeagueRows(glance, opts);
      const live = rows.filter((r) => !r.failed && r.state !== "unavailable");
      if (live.length === 0) return null;
      const decided = live.filter((r) => ["winning", "losing", "tied", "won", "lost"].includes(r.state));
      const winning = decided.filter((r) => r.state === "winning" || r.state === "won").length;
      if (decided.length > 0) return { id, title, fact: `${winning} of ${live.length}`, line: "winning", detail: { kind: "leagues", rows } };
      const kickoffs = live.filter((r) => r.state === "kickoff" && r.kickoff);
      if (kickoffs.length === 1 && live.length === 1) return { id, title, fact: kickoffs[0].kickoff as string, line: "kickoff", detail: { kind: "leagues", rows } };
      if (kickoffs.length > 0) return { id, title, fact: String(kickoffs.length), line: plural(kickoffs.length, "league kicks off soon", "leagues kick off soon"), detail: { kind: "leagues", rows } };
      return { id, title, fact: String(live.length), line: plural(live.length, "league, off-season", "leagues, off-season"), detail: { kind: "leagues", rows } };
    }
    case "my_score": {
      const score = beginnerScore(glance);
      return score ? { id, title, fact: score.numbers, line: score.headline, detail: { kind: "score", score } } : null;
    }
    case "needs_attention": {
      if (beginner) {
        const rows = beginnerThree(glance);
        if (rows.length === 0) return null;
        const open = rows.filter((r) => !r.done).length;
        return { id, title, fact: open > 0 ? String(open) : "All set", line: open > 0 ? "quick things this week" : "nothing to do", detail: { kind: "todo", rows } };
      }
      const rows = deskActions(glance, 8);
      return rows.length ? { id, title, fact: String(rows.length), line: plural(rows.length, "thing to fix", "things to fix"), detail: { kind: "actions", rows } } : null;
    }
    case "players_on_now": {
      const rows = deskPlayersOn(glance, opts);
      if (rows.length === 0) return null;
      const live = rows.filter((r) => r.live).length;
      if (live > 0) return { id, title, fact: String(live), line: beginner ? plural(live, "of your players is on", "of your players are on") : "playing now", detail: { kind: "players", rows } };
      return { id, title, fact: String(rows.length), line: "play later today", detail: { kind: "players", rows } };
    }
    case "trade_ideas": {
      const rows = deskTradeIdeas(glance);
      if (rows.length === 0) return null;
      return { id, title, fact: rows.length === 1 ? rows[0].title : String(rows.length), line: rows.length === 1 ? "worth a look" : "ideas worth a look", detail: { kind: "trades", rows } };
    }
    case "waiver_targets": {
      const rows = deskWaiverTargets(glance);
      return rows.length ? { id, title, fact: String(rows.length), line: plural(rows.length, "good player available", "good players available"), detail: { kind: "waivers", rows } } : null;
    }
    case "news": {
      const rows = deskNews(glance);
      return rows.length ? { id, title, fact: String(rows.length), line: plural(rows.length, "league has news", "leagues have news"), detail: { kind: "news", rows } } : null;
    }
    case "learn": {
      const item = learnOneThing(opts.day ?? Math.floor(Date.now() / 86_400_000));
      return item ? { id, title, fact: "1", line: "short lesson this week", detail: { kind: "learn", item } } : null;
    }
    default:
      return null;
  }
}

/** The home panels, in the person's order, only the ones that are on, in this mode, and have real data. */
export function deskPanels(glance: GlanceLike | null, layout: DeskLayout, mode: DeskMode, opts: DeskOptions & { day?: number } = {}): DeskPanel[] {
  return normalizeDeskLayout(layout).sections.flatMap((e) => {
    const def = DESK_SECTIONS.find((s) => s.id === e.id);
    if (!def || !e.on || !def.hasSource || !def.modes.includes(mode)) return [];
    const panel = deskPanel(e.id, glance, mode, opts);
    return panel ? [panel] : [];
  });
}
