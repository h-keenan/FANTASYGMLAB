/**
 * The Desk home as a live display (founder layout, frozen): one panel per league (your score, theirs, a team-colour band with one
 * of your starters), Your players (points, how many are on), NFL games (score and clock), and optional Trades / Waivers / News
 * facts that start off. Pure view model, byte-identical twin of mobile/src/lib/deskPanels.ts. Every value comes from the glance
 * response the Desk already has; a panel with no real data is left out, a number that only means "not loaded" is never shown, and
 * nothing is invented (no win chance and no latest-play text until the server sends them). Tapping a panel opens an EXISTING full
 * page (`target`), never a pop-up.
 */
import {
  deskLeagueRows,
  deskNews,
  deskPlayersOn,
  deskTradeIdeas,
  deskWaiverTargets,
  formatKickoff,
  type DeskLeagueRow,
  type DeskOptions,
  type DeskPlayerOn,
  type GlanceGame,
  type GlanceLike,
} from "./desk.ts";
import { deskSectionTitle, normalizeDeskLayout, DESK_SECTIONS, type DeskLayout, type DeskMode } from "./deskSections.ts";

export type DeskTargetKind = "home" | "matchup" | "waivers" | "trade_hub" | "news";
/** Where a tap goes: an existing page of that league. */
export interface DeskPanelTarget {
  kind: DeskTargetKind;
  leagueId: string;
  leagueName: string;
  playerId?: string;
}

export interface DeskGameRow {
  key: string;
  away: string;
  home: string;
  /** Null before the game starts. */
  awayScore: number | null;
  homeScore: number | null;
  /** The clock ("Q4 2:11", "Final") or, before the game, the kickoff time when one of your players has it. */
  label: string;
  live: boolean;
}

export interface DeskStarter {
  playerId: string;
  name: string;
  team: string;
  position: string;
}

export type DeskPanel =
  | { kind: "league"; id: string; sectionId: string; title: string; line: string; row: DeskLeagueRow; starter: DeskStarter | null; target: DeskPanelTarget }
  | { kind: "players"; id: string; sectionId: string; title: string; line: string; players: DeskPlayerOn[]; target: DeskPanelTarget }
  | { kind: "games"; id: string; sectionId: string; title: string; line: string; games: DeskGameRow[]; target: DeskPanelTarget }
  | { kind: "fact"; id: string; sectionId: string; title: string; fact: string; line: string; target: DeskPanelTarget };

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

function gameRows(games: readonly GlanceGame[], players: DeskPlayerOn[], opts: DeskOptions): DeskGameRow[] {
  const kickoffByTeam = new Map<string, string>();
  for (const p of players) if (p.team && p.kickoff) kickoffByTeam.set(p.team, p.kickoff);
  return games.map((g) => {
    const started = g.state === "in" || g.state === "post";
    const kickoff = kickoffByTeam.get(g.away) ?? kickoffByTeam.get(g.home);
    const when = kickoff ? formatKickoff(kickoff, opts.timeZone) : null;
    return {
      key: `${g.away}-${g.home}`,
      away: g.away,
      home: g.home,
      awayScore: started && typeof g.away_score === "number" ? g.away_score : null,
      homeScore: started && typeof g.home_score === "number" ? g.home_score : null,
      label: g.label ?? (when ? when : g.state === "post" ? "Final" : ""),
      live: g.state === "in",
    };
  });
}

/** Whether anything on the Desk is live right now: poll only then. */
export function deskIsLive(glance: GlanceLike | null): boolean {
  if (!glance) return false;
  if ((glance.nfl_games ?? []).some((g) => g.state === "in")) return true;
  return glance.leagues.some((l) => (l.playing_today ?? []).some((p) => p.status === "live"));
}

function leaguePanels(glance: GlanceLike, mode: DeskMode, opts: DeskOptions): DeskPanel[] {
  const rows = deskLeagueRows(glance, { ...opts, beginner: mode === "beginner" });
  const panels: DeskPanel[] = [];
  for (const row of rows) {
    if (row.state === "unavailable") continue;
    const league = glance.leagues.find((l) => l.league_id === row.leagueId);
    const first = (league?.playing_today ?? [])[0];
    const starter: DeskStarter | null = first ? { playerId: first.player_id, name: first.name, team: first.team, position: first.position } : null;
    const line = row.failed ? row.label : row.kickoff ? `Kickoff ${row.kickoff}` : [row.label, row.detail].filter(Boolean).join(", ");
    panels.push({ kind: "league", id: `league:${row.leagueId}`, sectionId: "league_scores", title: row.name, line, row, starter, target: { kind: "home", leagueId: row.leagueId, leagueName: row.name } });
  }
  // The Beginner Desk shows one matchup: the first league that is going, else the first.
  if (mode === "beginner") {
    const going = panels.find((p) => p.kind === "league" && p.row.mine !== null) ?? panels[0];
    return going ? [going] : [];
  }
  return panels;
}

/** The panels for one section (the leagues section gives one per league), or none when it has no real data. */
export function deskPanelsFor(id: string, glance: GlanceLike | null, mode: DeskMode, opts: DeskOptions = {}): DeskPanel[] {
  const def = DESK_SECTIONS.find((s) => s.id === id);
  if (!def || !glance) return [];
  const title = deskSectionTitle(def, mode);
  switch (id) {
    case "league_scores":
      return leaguePanels(glance, mode, opts);
    case "players_on_now": {
      const players = deskPlayersOn(glance, opts);
      if (players.length === 0) return [];
      const live = players.filter((p) => p.live).length;
      const first = players[0];
      return [
        {
          kind: "players",
          id,
          sectionId: id,
          title,
          line: live > 0 ? `${live} playing` : `${players.length} play later today`,
          players,
          target: { kind: "matchup", leagueId: first.leagueIds[0], leagueName: first.leagueNames[0], playerId: first.playerId },
        },
      ];
    }
    case "nfl_games": {
      const players = deskPlayersOn(glance, opts);
      const games = gameRows(glance.nfl_games ?? [], players, opts);
      if (games.length === 0 || players.length === 0) return [];
      const live = games.filter((g) => g.live).length;
      const first = players[0];
      return [
        { kind: "games", id, sectionId: id, title, line: live > 0 ? `${live} live` : "Today", games, target: { kind: "matchup", leagueId: first.leagueIds[0], leagueName: first.leagueNames[0] } },
      ];
    }
    case "trade_ideas": {
      const rows = deskTradeIdeas(glance);
      if (rows.length === 0) return [];
      return [{ kind: "fact", id, sectionId: id, title, fact: rows.length === 1 ? rows[0].title : String(rows.length), line: rows.length === 1 ? rows[0].detail : "ideas worth a look", target: { kind: "trade_hub", leagueId: rows[0].leagueId, leagueName: rows[0].leagueName } }];
    }
    case "waiver_targets": {
      const rows = deskWaiverTargets(glance);
      if (rows.length === 0) return [];
      return [{ kind: "fact", id, sectionId: id, title, fact: String(rows.length), line: plural(rows.length, "good player available", "good players available"), target: { kind: "waivers", leagueId: rows[0].leagueId, leagueName: rows[0].leagueName, playerId: rows[0].playerId } }];
    }
    case "news": {
      const rows = deskNews(glance);
      if (rows.length === 0) return [];
      return [{ kind: "fact", id, sectionId: id, title, fact: String(rows.length), line: plural(rows.length, "league has news", "leagues have news"), target: { kind: "news", leagueId: rows[0].leagueId, leagueName: rows[0].leagueName } }];
    }
    default:
      return [];
  }
}

/** The home panels in the person's order: only sections that are on, in this mode, with real data. */
export function deskPanels(glance: GlanceLike | null, layout: DeskLayout, mode: DeskMode, opts: DeskOptions = {}): DeskPanel[] {
  return normalizeDeskLayout(layout).sections.flatMap((e) => {
    const def = DESK_SECTIONS.find((s) => s.id === e.id);
    if (!def || !e.on || !def.hasSource || !def.modes.includes(mode)) return [];
    return deskPanelsFor(e.id, glance, mode, opts);
  });
}

/** "Updated 2 min ago" when the data is not live, from the server's own read time; empty when unknown. */
export function updatedAgo(updatedAt: string | null | undefined, now: Date): string {
  if (!updatedAt) return "";
  const t = Date.parse(updatedAt);
  if (Number.isNaN(t)) return "";
  const min = Math.max(0, Math.round((now.getTime() - t) / 60_000));
  if (min < 1) return "Updated just now";
  if (min < 60) return `Updated ${min} min ago`;
  const h = Math.round(min / 60);
  return h < 24 ? `Updated ${h} ${h === 1 ? "hour" : "hours"} ago` : "";
}
