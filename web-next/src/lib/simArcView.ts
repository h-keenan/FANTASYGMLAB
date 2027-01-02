// Twin file: web-next/src/lib/simArcView.ts and mobile/src/lib/simArcView.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// Fantasy Sim overhaul, phase 2: the pure view models behind the game-day screen, the season arc (rank-by-week race, playoff picture,
// your path), the weekly awards and the rivalry badge. Everything is read off what the engine sent (GET /home `arc`, the week recap);
// a figure the engine does not have is left out and said so ("since Season 1, Week 3"), never estimated here. Colour with meaning:
// green up, amber down or on the line, never red.

import {
  simFmtPts,
  type SimArc,
  type SimArcPathGame,
  type SimArcRival,
  type SimArcTeam,
  type SimGameTone,
  type SimGlyphName,
  type SimRecapStarter,
  type SimWeekAward,
  type SimWeekRecap,
} from "./simGame";
import type { ReviewShareModel, ReviewTone } from "./simReview";

type Tone = Exclude<SimGameTone, "danger">;

// ---------------------------------------------------------------------------------------------------------------------
// Rank by week (the race)
// ---------------------------------------------------------------------------------------------------------------------

export interface SimRaceSeries {
  teamId: string;
  name: string;
  isYou: boolean;
  /** "you" is the cyan accent, "leader" green, "rival" indigo, "field" a muted tint. */
  role: "you" | "leader" | "rival" | "field";
  /** One point per stored week, in week order. */
  points: { week: number; rank: number }[];
}

export interface SimRaceModel {
  weeks: number[];
  /** The number of ranks on the vertical axis (rank 1 at the top). */
  teams: number;
  /** The cut falls between this rank and the next (null when there is none). */
  cutAfter: number | null;
  series: SimRaceSeries[];
  /** Your best rank and the first week you held it, when you moved at all. */
  peak: { week: number; rank: number } | null;
  /** One honest line when part of the season has no stored table, else null. */
  note: string | null;
}

/** The chart needs two stored weeks to draw a line. You, the leader and the teams nearest you are drawn; the rest is background. */
export function simRaceModel(arc: SimArc | null | undefined, maxSeries = 5): SimRaceModel | null {
  if (!arc || arc.weeks.length < 2 || arc.picture.length === 0) return null;
  const you = arc.picture.find((t) => t.is_you);
  if (!you) return null;
  const leader = arc.picture[0];
  const nearest = arc.picture
    .filter((t) => !t.is_you && t.team_id !== leader.team_id)
    .sort((a, b) => Math.abs(a.rank - you.rank) - Math.abs(b.rank - you.rank) || a.rank - b.rank);
  const chosen: [SimArcTeam, SimRaceSeries["role"]][] = [[you, "you"]];
  if (!you.is_you || leader.team_id !== you.team_id) chosen.push([leader, "leader"]);
  const nearIds = nearest.slice(0, Math.max(0, maxSeries - chosen.length));
  nearIds.forEach((t, i) => chosen.push([t, i === 0 ? "rival" : "field"]));
  const series: SimRaceSeries[] = chosen.map(([t, role]) => ({
    teamId: t.team_id,
    name: t.name,
    isYou: t.is_you,
    role,
    points: arc.weeks.filter((w) => typeof w.ranks[t.team_id] === "number").map((w) => ({ week: w.week, rank: w.ranks[t.team_id] })),
  }));
  const mine = series[0].points;
  let peak: SimRaceModel["peak"] = null;
  if (mine.length >= 2) {
    const best = Math.min(...mine.map((p) => p.rank));
    const worst = Math.max(...mine.map((p) => p.rank));
    if (best !== worst) peak = { week: mine.find((p) => p.rank === best)!.week, rank: best };
  }
  const note = arc.missing_weeks.length
    ? `Standings were not stored for week${arc.missing_weeks.length === 1 ? "" : "s"} ${arc.missing_weeks.join(", ")}: the race starts at week ${arc.history_from ?? "?"}.`
    : null;
  return { weeks: arc.weeks.map((w) => w.week), teams: arc.picture.length, cutAfter: arc.playoff_spots > 0 && arc.playoff_spots < arc.picture.length ? arc.playoff_spots : null, series, peak, note };
}

export interface SimRaceChip {
  key: string;
  label: string;
  role: SimRaceSeries["role"];
}

/** "You #2", "Pythons #1", "Scaries #3": the legend under the chart. */
export function simRaceChips(arc: SimArc | null | undefined, model: SimRaceModel | null): SimRaceChip[] {
  if (!arc || !model) return [];
  const rank = (id: string) => arc.picture.find((t) => t.team_id === id)?.rank;
  return model.series.slice(0, 3).map((s) => ({ key: s.teamId, role: s.role, label: `${s.isYou ? "You" : simShortName(s.name)} #${rank(s.teamId) ?? "?"}` }));
}

/** "Prime Time Pythons" to "Pythons"; a one-word name is kept. */
export function simShortName(name: string): string {
  const words = name.trim().split(/\s+/);
  return words.length > 1 ? words[words.length - 1] : name;
}

// ---------------------------------------------------------------------------------------------------------------------
// Playoff picture and path
// ---------------------------------------------------------------------------------------------------------------------

export interface SimPictureRow {
  team: SimArcTeam;
  label: string;
  tone: Tone;
  /** "~63%" from the engine's estimate, or null. */
  odds: string | null;
  /** The dashed cut line is drawn under this row. */
  cutBelow: boolean;
}

function winsWord(n: number): string {
  const v = Math.abs(n);
  return `${Number.isInteger(v) ? v : v.toFixed(1)} win${v === 1 ? "" : "s"}`;
}

/** The chip for one team: clinched / bye / in with the margin / on the line / games back. Never red. */
export function simPictureChip(t: SimArcTeam, spots: number): { label: string; tone: Tone } {
  if (t.playoff_status === "champion") return { label: "Champion", tone: "success" };
  if (t.clinch === "clinched") return { label: t.bye ? "Clinched, bye" : "Clinched", tone: "success" };
  // Mid-season "out" only means "not in the top N today" (the cut chip says how far back); it is final when the games are done.
  if (t.clinch === "eliminated" || t.playoff_status === "eliminated") return { label: "Eliminated", tone: "muted" };
  if (t.games_left === 0 && t.rank > spots) return { label: "Out", tone: "muted" };
  if (t.cut_margin == null) return { label: t.rank <= spots ? "In" : "Out", tone: t.rank <= spots ? "success" : "muted" };
  if (Math.abs(t.cut_margin) <= 0.5 + 1e-9) return { label: "On the line", tone: "warning" };
  if (t.rank <= spots) {
    if (t.bye) return { label: "Bye path", tone: "success" };
    return { label: `+${t.cut_margin} over cut`, tone: "accent" };
  }
  return { label: `${winsWord(t.cut_margin)} back`, tone: "muted" };
}

export function simPictureRows(arc: SimArc | null | undefined, opts: { window?: number } = {}): SimPictureRow[] {
  if (!arc) return [];
  const spots = arc.playoff_spots;
  let picks = arc.picture;
  if (opts.window && picks.length > opts.window) {
    const you = picks.find((t) => t.is_you)?.rank ?? 1;
    const keep = new Set<number>([1, you, spots, spots + 1, you - 1, you + 1, 2].filter((r) => r >= 1 && r <= picks.length));
    for (let r = 1; keep.size < opts.window && r <= picks.length; r += 1) keep.add(r);
    picks = picks.filter((t) => keep.has(t.rank));
  }
  return picks.map((team) => {
    const chip = simPictureChip(team, spots);
    return { team, ...chip, odds: team.odds == null ? null : `~${Math.round(team.odds * 100)}%`, cutBelow: team.rank === spots };
  });
}

export interface SimPathModel {
  games: { week: number; bye: boolean; name: string; team_id: string | null; rank: number | null; record: string; difficulty: "Hard" | "Even" | "Soft" | null; tone: Tone }[];
  /** "8 games left" / "Regular season complete". */
  line: string;
}

/** Difficulty is the opponent's current rank in thirds of the league: top third Hard (amber), bottom third Soft (green). */
export function simPathModel(arc: SimArc | null | undefined): SimPathModel | null {
  if (!arc || arc.path.length === 0) return null;
  const n = arc.picture.length || 1;
  const rec = (g: SimArcPathGame) => `${g.wins ?? 0}-${g.losses ?? 0}${g.ties ? `-${g.ties}` : ""}`;
  const games = arc.path.map((g) => {
    if (g.bye || g.rank == null) return { week: g.week, bye: true, name: "Bye", team_id: null, rank: null, record: "", difficulty: null, tone: "muted" as Tone };
    const difficulty = g.rank <= n / 3 ? "Hard" : g.rank > (2 * n) / 3 ? "Soft" : "Even";
    return { week: g.week, bye: false, name: g.name ?? "Opponent", team_id: g.team_id ?? null, rank: g.rank, record: rec(g), difficulty: difficulty as "Hard" | "Even" | "Soft", tone: (difficulty === "Hard" ? "warning" : difficulty === "Soft" ? "success" : "muted") as Tone };
  });
  const left = games.filter((g) => !g.bye).length;
  return { games, line: `${left} game${left === 1 ? "" : "s"} left` };
}

/** Your own line on the arc screen: odds estimate, margin, clinch. One honest sentence. */
export function simYourPathLine(arc: SimArc | null | undefined): string | null {
  const me = arc?.picture.find((t) => t.is_you);
  if (!arc || !me) return null;
  if (me.clinch === "clinched") return me.bye ? "You have clinched a playoff bye." : "You have clinched a playoff spot.";
  if (me.clinch === "eliminated") return "You can no longer reach the playoffs this season.";
  const bits: string[] = [];
  if (me.cut_margin != null) bits.push(me.cut_margin > 0 ? `${winsWord(me.cut_margin)} over the cut` : me.cut_margin < 0 ? `${winsWord(me.cut_margin)} behind the cut` : "On the cut line");
  if (me.odds != null) bits.push(`about ${Math.round(me.odds * 100)}% to make it (the engine's estimate)`);
  return bits.length ? bits.join(" · ") : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Form and streaks (W and L runs)
// ---------------------------------------------------------------------------------------------------------------------

export interface SimFormModel {
  letters: { week: number; letter: "W" | "L" | "T"; tone: Tone; title: string }[];
  /** "Longest win run 4 · longest losing run 2" (only the runs that happened). */
  runs: string | null;
}

export function simFormModel(arc: SimArc | null | undefined): SimFormModel | null {
  if (!arc || arc.form.length === 0) return null;
  const letters = arc.form.map((g) => ({
    week: g.week,
    letter: g.result.toUpperCase() as "W" | "L" | "T",
    tone: (g.result === "w" ? "success" : g.result === "l" ? "warning" : "muted") as Tone,
    title: `Week ${g.week}: ${g.result === "w" ? "won" : g.result === "l" ? "lost" : "tied"} ${simFmtPts(g.pts)} to ${simFmtPts(g.opp_pts)} vs ${g.opponent_name}`,
  }));
  const parts: string[] = [];
  if (arc.runs.longest_w >= 2) parts.push(`Longest win run ${arc.runs.longest_w}`);
  if (arc.runs.longest_l >= 2) parts.push(`longest losing run ${arc.runs.longest_l}`);
  return { letters, runs: parts.length ? parts.join(" · ") : null };
}

// ---------------------------------------------------------------------------------------------------------------------
// Weekly awards
// ---------------------------------------------------------------------------------------------------------------------

export interface SimAwardRow {
  key: SimWeekAward["key"];
  title: string;
  glyph: SimGlyphName;
  /** The headline: a player or a team (you are "You"). */
  who: string;
  /** The supporting fact. */
  detail: string;
  isYou: boolean;
  award: SimWeekAward;
}

const AWARD_TITLE: Record<SimWeekAward["key"], string> = {
  player_of_week: "Player of the week",
  best_manager: "Best manager",
  upset: "Biggest upset",
  hard_luck: "Hard-luck award",
};
const AWARD_GLYPH: Record<SimWeekAward["key"], SimGlyphName> = { player_of_week: "trophy", best_manager: "check", upset: "hot", hard_luck: "alert" };
const AWARD_ORDER: SimWeekAward["key"][] = ["player_of_week", "best_manager", "upset", "hard_luck"];

export function simAwardRows(awards: readonly SimWeekAward[] | null | undefined, youId: string | null | undefined): SimAwardRow[] {
  return [...(awards ?? [])]
    .sort((a, b) => AWARD_ORDER.indexOf(a.key) - AWARD_ORDER.indexOf(b.key))
    .map((a) => {
      const isYou = !!youId && a.team_id === youId;
      const team = isYou ? "You" : a.team_name;
      let who = team;
      let detail = "";
      if (a.key === "player_of_week") {
        who = a.player?.name ?? team;
        detail = `${simFmtPts(a.pts ?? 0)} pts · ${isYou ? "your team" : a.team_name}`;
      } else if (a.key === "best_manager") {
        detail = `${Math.round((a.efficiency ?? 0) * 100)}% lineup efficiency (${simFmtPts(a.pts ?? 0)} of ${simFmtPts(a.optimal_pts ?? 0)})`;
      } else if (a.key === "upset") {
        detail = `Beat ${a.opponent_id === youId ? "you" : a.opponent_name ?? "a higher seed"}, ${a.rank_gap} spots above them in the table`;
      } else {
        detail = `${simFmtPts(a.pts ?? 0)} pts in a loss to ${a.opponent_id === youId ? "you" : a.opponent_name ?? "the winner"} (${simFmtPts(a.opp_pts ?? 0)})`;
      }
      return { key: a.key, title: AWARD_TITLE[a.key], glyph: AWARD_GLYPH[a.key], who, detail, isYou, award: a };
    });
}

/** "Awards since Season 1, Week 3" so the history never claims more than it has. */
export function simSinceLine(since: { season_no: number; week: number } | null | undefined, what: string): string {
  return since ? `${what} since Season ${since.season_no}, Week ${since.week}` : `${what}: none recorded yet`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Rivalry
// ---------------------------------------------------------------------------------------------------------------------

export interface SimRivalryModel {
  opponent: SimArcRival;
  /** "Series tied 1-1", "You lead 2-1", "They lead 2-1". */
  series: string;
  chips: string[];
  since: string;
}

/** A rivalry needs two meetings. The most-played opponent (then the closest game) is the rival. */
export function simRivalryModel(arc: SimArc | null | undefined): SimRivalryModel | null {
  if (!arc) return null;
  const pool = arc.rivals.filter((r) => r.games >= 2);
  if (pool.length === 0) return null;
  const rival = [...pool].sort((a, b) => b.games - a.games || (a.closest?.[0] ?? 99) - (b.closest?.[0] ?? 99) || a.team_id.localeCompare(b.team_id))[0];
  const rec = `${rival.w}-${rival.l}${rival.t ? `-${rival.t}` : ""}`;
  const series = rival.w === rival.l ? `Series tied ${rec}` : rival.w > rival.l ? `You lead ${rec}` : `They lead ${rival.l}-${rival.w}${rival.t ? `-${rival.t}` : ""}`;
  const chips: string[] = [`${rival.games} meetings`];
  if (rival.closest) chips.push(`Closest game ${simFmtPts(rival.closest[0])} pts`);
  return { opponent: rival, series, chips, since: simSinceLine(arc.rivals_since, "Head to head recorded") };
}

// ---------------------------------------------------------------------------------------------------------------------
// Game day (the week's result)
// ---------------------------------------------------------------------------------------------------------------------

export interface SimGamePerformer {
  starter: SimRecapStarter;
  pts: number;
  proj: number | null;
  /** Points minus projection; null without a projection. */
  delta: number | null;
}

export interface SimGameDayModel {
  result: "win" | "loss" | "tie";
  headline: string;
  yourPts: number;
  oppPts: number;
  opponent: string;
  margin: string;
  /** Pre-week win chance, 0 to 100; null when the recap predates it. */
  winPct: number | null;
  performers: SimGamePerformer[];
  /** The best single player line of the week: the engine stores no play-by-play, so this is a performance, not a play. */
  top: { performer: SimGamePerformer; line: string } | null;
  chips: string[];
  /** After the game: "5-1", "#1", "W4" from the stored table; null when absent. */
  record: string | null;
}

const STAT_LABELS: [string, string][] = [["pass_yds", "pass yds"], ["pass_td", "pass TD"], ["rush_yds", "rush yds"], ["rush_td", "rush TD"], ["rec", "rec"], ["rec_yds", "rec yds"], ["rec_td", "rec TD"], ["fg", "FG"], ["sacks", "sacks"], ["int", "INT"]];

/** A short stat line from whatever the engine stored for the player's game (never invented). */
export function simStatLine(stats: Record<string, number> | null | undefined): string {
  if (!stats) return "";
  const out: string[] = [];
  for (const [key, label] of STAT_LABELS) {
    const v = stats[key];
    if (typeof v === "number" && v > 0 && out.length < 3) out.push(`${Number.isInteger(v) ? v : v.toFixed(1)} ${label}`);
  }
  return out.join(" · ");
}

export function simGameDayModel(recap: SimWeekRecap, youId: string | null | undefined): SimGameDayModel | null {
  const g = recap.your_game;
  if (!g || g.result === "bye" || g.opponent_name == null) return null;
  const result = g.result === "win" ? "win" : g.result === "tie" ? "tie" : "loss";
  const diff = Math.abs(g.your_pts - g.opp_pts);
  const performers: SimGamePerformer[] = g.starters
    .filter((s) => s.player && s.flag == null)
    .map((s) => ({ starter: s, pts: s.pts, proj: typeof s.proj === "number" ? s.proj : null, delta: typeof s.proj === "number" ? s.pts - s.proj : null }))
    .sort((a, b) => b.pts - a.pts || (a.starter.player!.id < b.starter.player!.id ? -1 : 1))
    .slice(0, 3);
  const best = performers[0] ?? null;
  const me = (recap.standings ?? []).find((r) => (youId ? r.team_id === youId : r.is_you));
  const chips: string[] = [];
  if (me && typeof me.rank_delta === "number" && me.rank_delta > 0) chips.push(me.rank === 1 ? "Climbed to #1" : `Up ${me.rank_delta} to #${me.rank}`);
  if (g.efficiency != null) chips.push(`${Math.round(g.efficiency * 100)}% lineup efficiency`);
  const streak = /^([WL])(\d+)$/.exec(me?.streak ?? "");
  if (streak && Number(streak[2]) >= 2) chips.push(streak[1] === "W" ? `${streak[2]} wins in a row` : `${streak[2]} losses in a row`);
  return {
    result,
    headline: result === "win" ? "VICTORY" : result === "tie" ? "TIE" : "NEXT WEEK",
    yourPts: g.your_pts,
    oppPts: g.opp_pts,
    opponent: g.opponent_name,
    margin: result === "win" ? `Beat ${g.opponent_name} by ${simFmtPts(diff)}` : result === "tie" ? `Tied with ${g.opponent_name}` : `Lost to ${g.opponent_name} by ${simFmtPts(diff)}`,
    winPct: typeof g.win_prob === "number" ? Math.round(g.win_prob * 100) : null,
    performers,
    top: best ? { performer: best, line: [simStatLine(best.starter.stats), best.delta != null ? `${best.delta >= 0 ? "+" : ""}${simFmtPts(best.delta)} vs projection` : ""].filter(Boolean).join(" · ") } : null,
    chips,
    record: me ? `${me.wins}-${me.losses}${me.ties ? `-${me.ties}` : ""} · #${me.rank}` : null,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Share card (the existing Season-in-Review card, filled with the week: W / L / T in the lockup, the score as the headline)
// ---------------------------------------------------------------------------------------------------------------------

/** The week result as a ReviewShareModel, so the share-card renderer (web Satori, app view-shot) is reused as is. */
export function simWeekShareModel(recap: SimWeekRecap, youName: string, youId: string | null | undefined): ReviewShareModel | null {
  const day = simGameDayModel(recap, youId);
  if (!day) return null;
  const tone: ReviewTone = day.result === "win" ? "success" : day.result === "tie" ? "muted" : "warning";
  const top = day.top?.performer.starter.player ?? null;
  const highlights: ReviewShareModel["highlights"] = [];
  if (top && day.top) {
    highlights.push({ label: "Top performance", text: `${top.name} · ${simFmtPts(day.top.performer.pts)} pts`, delta: day.top.performer.delta != null && day.top.performer.delta > 0 ? `+${simFmtPts(day.top.performer.delta)}` : undefined, tone: "success", glyph: "boom", player: { name: top.name, pos: top.pos, team: top.team ?? "", headshotId: top.headshot_id ?? null } });
  }
  const eff = recap.your_game?.efficiency;
  if (eff != null) highlights.push({ label: "Lineup efficiency", text: `${Math.round(eff * 100)}% of your best possible`, tone: "accent", glyph: "lineup", player: null });
  const stats: ReviewShareModel["stats"] = [{ label: "You", value: simFmtPts(day.yourPts) }, { label: "Them", value: simFmtPts(day.oppPts) }];
  if (day.record) stats.push({ label: "Record · rank", value: day.record });
  return {
    title: `Week ${recap.week} result`,
    letter: day.result === "win" ? "W" : day.result === "tie" ? "T" : "L",
    gradeTone: tone,
    teamName: youName,
    outcome: "none",
    headline: day.result === "win" ? "Victory" : day.result === "tie" ? "Tie" : recap.kind === "playoff" ? "Eliminated" : "Loss", // a playoff loss ends the run (single elimination); never "Next week"
    subline: `${simFmtPts(day.yourPts)} to ${simFmtPts(day.oppPts)} · ${day.margin}`,
    record: day.record ?? "",
    tags: day.chips.slice(0, 3),
    highlights,
    stats: stats.slice(0, 4),
  };
}
