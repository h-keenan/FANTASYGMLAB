/**
 * The Beginner Desk's view model: your score in plain words, "Your 3 things this week" with a check once one is done, and
 * "Learn one thing" from the existing glossary. Pure; byte-identical twin of mobile/src/lib/beginnerDesk.ts. Built from the
 * same glance read as the advanced Desk (the lineup verdict, top add and top trade idea are the Dashboard's own engines), so
 * nothing is estimated here. An item with no data behind it is left out. Read-only: it never says "swap".
 */
import { BEGINNER_TERM_KEYS, GLOSSARY } from "./glossary.ts";
import type { GlanceLeagueLike, GlanceLike } from "./desk.ts";

export interface BeginnerScore {
  /** "You're winning" / "You're behind" / "Tied". */
  headline: string;
  /** "84 to 71". */
  numbers: string;
  tone: "positive" | "neutral";
  leagueId: string;
  leagueName: string;
}

const pts = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Your score in the first league that has one going. Null before kickoff or out of season (the Desk then shows the next step). */
export function beginnerScore(g: GlanceLike | null): BeginnerScore | null {
  for (const l of g?.leagues ?? []) {
    const m = l.matchup;
    if (!m || !m.result || m.points == null || m.opponent_points == null) continue;
    const headline = m.result === "winning" ? "You're winning" : m.result === "losing" ? "You're behind" : "Tied";
    return { headline, numbers: `${pts(m.points)} to ${pts(m.opponent_points)}`, tone: m.result === "winning" ? "positive" : "neutral", leagueId: l.league_id, leagueName: l.league_name };
  }
  return null;
}

export type BeginnerThingKey = "lineup" | "waiver" | "trade";
export interface BeginnerThing {
  key: BeginnerThingKey;
  title: string;
  why: string;
  done: boolean;
  /** Where it opens: the league's Matchup, Waivers or Trade Hub. */
  route: "matchup" | "waivers" | "trade_hub";
  leagueId: string;
  leagueName: string;
  playerId: string;
}

/** The three things, from the first league with data for each. Fewer than three is fine; the title says so. */
export function beginnerThree(g: GlanceLike | null): BeginnerThing[] {
  const leagues: GlanceLeagueLike[] = g?.leagues ?? [];
  const out: BeginnerThing[] = [];
  const lineupLeague = leagues.find((l) => l.lineup);
  if (lineupLeague?.lineup) {
    const done = lineupLeague.lineup.set;
    out.push({
      key: "lineup",
      title: done ? "Your lineup is set" : "Check your lineup",
      why: done ? "Nobody on it is out or on a bye" : (lineupLeague.action?.kind === "lineup" ? lineupLeague.action.headline : "A starter may not play this week"),
      done,
      route: "matchup",
      leagueId: lineupLeague.league_id,
      leagueName: lineupLeague.league_name,
      playerId: lineupLeague.action?.kind === "lineup" ? lineupLeague.action.player_id : "",
    });
  }
  const waiverLeague = leagues.find((l) => l.waiver?.name);
  if (waiverLeague?.waiver) {
    out.push({ key: "waiver", title: "Look at one free player", why: waiverLeague.waiver.reason || "A player nobody owns who could help", done: false, route: "waivers", leagueId: waiverLeague.league_id, leagueName: waiverLeague.league_name, playerId: waiverLeague.waiver.player_id });
  }
  const tradeLeague = leagues.find((l) => l.trade?.headline);
  if (tradeLeague?.trade) {
    out.push({ key: "trade", title: "Look at one trade", why: "We'll explain if it's fair", done: false, route: "trade_hub", leagueId: tradeLeague.league_id, leagueName: tradeLeague.league_name, playerId: "" });
  }
  return out;
}

export function beginnerThreeTitle(count: number): string {
  return count >= 3 ? "Your 3 things this week" : "Your things this week";
}

export interface LearnItem {
  key: string;
  title: string;
  /** The glossary's own one-sentence definition. */
  body: string;
}

/** Every beginner glossary term, in the glossary's order: the Learn tab's list. */
export function learnItems(): LearnItem[] {
  return BEGINNER_TERM_KEYS.map((key) => ({ key, title: GLOSSARY[key].label, body: GLOSSARY[key].definition }));
}

/** One term a day, the same for everyone that day. Day is days since the epoch (pass `Math.floor(Date.now() / 86400000)`). */
export function learnOneThing(day: number): LearnItem | null {
  const items = learnItems();
  return items.length ? items[((day % items.length) + items.length) % items.length] : null;
}
