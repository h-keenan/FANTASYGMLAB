// Shared (web + mobile twin, byte-identical): the college prospect detail sheet's payload types and presentation rules
// (GET /v1/scouting/prospects/{id}/profile, modules/college_scouting.py build_prospect_profile). Import-free.
//
// Every stat is College Football Data's (cited on screen). Fantasy points are derived from those lines and labelled so.
// Nothing here invents a number: a missing value is "no data", never a zero.

export interface ProspectStatLine {
  passing?: Record<string, number>;
  rushing?: Record<string, number>;
  receiving?: Record<string, number>;
}

export interface ProspectSeason extends ProspectStatLine {
  season: number;
  team: string | null;
  fantasy_points: number | null;
}

export interface ProspectGame extends ProspectStatLine {
  week: number;
  opponent: string | null;
  fantasy_points: number | null;
}

export interface ProspectAdvanced {
  season: number;
  ppa: { avg?: Record<string, number>; total?: Record<string, number> } | null;
  usage: Record<string, number> | null;
}

export interface ProspectRecruiting {
  year: number | null;
  stars: number | null;
  rating: number | null;
  national_rank: number | null;
  high_school: string | null;
  city: string | null;
  state: string | null;
}

export interface ProspectAdp {
  adp: number;
  adp_formatted?: string | null;
  drafts?: number | null;
  label: string;
  source: { source: string; url: string; as_of?: string | null; total_drafts?: number | null } | null;
}

export interface ProspectProfileResponse {
  ok: boolean;
  reason?: string;
  prospect?: {
    id: string;
    name: string;
    position: string;
    school: string;
    draft_year: number | null;
    drafted: boolean;
    nfl_team: string | null;
    draft_round: number | null;
    draft_pick: number | null;
    sleeper_player_id: string | null;
  };
  bio?: { class_year: number | null; height_in: number | null; weight_lb: number | null; hometown: string | null; school_logo_url: string | null };
  stats_available?: boolean;
  seasons?: ProspectSeason[];
  weekly?: { season: number; games: ProspectGame[] } | null;
  fantasy_rules?: string;
  advanced?: ProspectAdvanced | null;
  advanced_available?: boolean;
  /** The server withheld advanced metrics because the caller is not Pro. */
  advanced_locked?: boolean;
  recruiting?: ProspectRecruiting | null;
  adp?: ProspectAdp | null;
  /** Same estimate as the list row, with the formula's nominal weights (percent). */
  projected_rating?: ProspectProjectedRating | null;
  source?: { name: string; url: string; detail?: string | null; as_of?: string | null };
}

export interface ProspectProjectedRating {
  value: number;
  projected: true;
  label: string;
  basis: "draft_capital" | "college_production";
  confidence: "low" | "medium" | "high";
  components: Record<string, number>;
  weights?: Record<string, number>;
  formula_version: number;
}

/** The list row's compact last-season line (GET /v1/scouting/prospects, `last_season`). */
export interface ProspectLastSeason extends ProspectStatLine {
  season: number;
}

export interface ProspectTile {
  label: string;
  value: string;
  note: string;
  percentile: null;
}

const CLASS_LABELS: Record<number, string> = { 1: "Freshman", 2: "Sophomore", 3: "Junior", 4: "Senior" };

/** 76 -> 6'4" */
export function heightLabel(inches: number | null | undefined): string | null {
  if (!inches || inches < 48) return null;
  return `${Math.floor(inches / 12)}'${Math.round(inches % 12)}"`;
}

export function classYearLabel(classYear: number | null | undefined): string | null {
  if (!classYear) return null;
  return CLASS_LABELS[classYear] ?? "Senior";
}

/** The header's second line, e.g. "Class of 2027 · 6'4" · 215 lb". Only what is on file. */
export function prospectMetaLine(draftYear: number | null | undefined, bio: ProspectProfileResponse["bio"] | null | undefined): string {
  const bits = [
    draftYear ? `Class of ${draftYear}` : null,
    heightLabel(bio?.height_in),
    bio?.weight_lb ? `${bio.weight_lb} lb` : null,
  ].filter((bit): bit is string => Boolean(bit));
  return bits.join(" · ");
}

function tile(label: string, value: number | string | null | undefined, note = ""): ProspectTile | null {
  if (value == null || value === "") return null;
  return { label, value: typeof value === "number" ? value.toLocaleString("en-US") : value, note, percentile: null };
}

function fixed(value: number | undefined, digits = 1): string | null {
  return value == null ? null : value.toFixed(digits);
}

function compact(tiles: Array<ProspectTile | null>): ProspectTile[] {
  return tiles.filter((t): t is ProspectTile => t != null);
}

/** Season (or any stat line) as stat tiles, by position. Passing for QB, rushing for RB, receiving for WR/TE; the other lines follow when he has them. */
export function lineTiles(line: ProspectStatLine, position: string): ProspectTile[] {
  const pass = line.passing;
  const rush = line.rushing;
  const rec = line.receiving;
  const passing = pass
    ? compact([
        tile("Pass yds", pass.yds),
        tile("Pass TD", pass.td),
        tile("INT", pass.int),
        pass.pct != null ? tile("Comp %", `${(pass.pct <= 1 ? pass.pct * 100 : pass.pct).toFixed(1)}%`) : pass.cmp != null && pass.att ? tile("Comp %", `${((pass.cmp / pass.att) * 100).toFixed(1)}%`) : null,
        tile("Yds/att", fixed(pass.ypa) ?? (pass.att && pass.yds != null ? (pass.yds / pass.att).toFixed(1) : null)),
      ])
    : [];
  const rushing = rush
    ? compact([tile("Rush yds", rush.yds), tile("Rush TD", rush.td), tile("Carries", rush.car), tile("Yds/carry", fixed(rush.ypc) ?? (rush.car && rush.yds != null ? (rush.yds / rush.car).toFixed(1) : null))])
    : [];
  const receiving = rec
    ? compact([tile("Rec", rec.rec), tile("Rec yds", rec.yds), tile("Rec TD", rec.td), tile("Yds/rec", fixed(rec.ypr) ?? (rec.rec && rec.yds != null ? (rec.yds / rec.rec).toFixed(1) : null))])
    : [];
  const pos = position.toUpperCase();
  const order = pos === "QB" ? [passing, rushing, receiving] : pos === "RB" ? [rushing, receiving, passing] : [receiving, rushing, passing];
  // His main line in full; the other lines just their two headline numbers, so the grid stays a glance.
  return order.flatMap((tiles, index) => (index === 0 ? tiles : tiles.slice(0, 2)));
}

/** "312 pass yds · 3 TD" / "7 rec · 100 yds · 1 TD": one line for a game. */
export function gameStatLine(game: ProspectStatLine, position: string): string {
  const bits: string[] = [];
  const { passing: p, rushing: r, receiving: c } = game;
  const parts: Array<[string, string[]]> = [];
  if (p) parts.push(["pass", [p.yds != null ? `${p.yds} pass yds` : "", p.td ? `${p.td} pass TD` : "", p.int ? `${p.int} INT` : ""]]);
  if (r) parts.push(["rush", [r.car != null ? `${r.car} car` : "", r.yds != null ? `${r.yds} rush yds` : "", r.td ? `${r.td} rush TD` : ""]]);
  if (c) parts.push(["rec", [c.rec != null ? `${c.rec} rec` : "", c.yds != null ? `${c.yds} rec yds` : "", c.td ? `${c.td} rec TD` : ""]]);
  const lead = position.toUpperCase() === "QB" ? "pass" : position.toUpperCase() === "RB" ? "rush" : "rec";
  parts.sort((a, b) => (a[0] === lead ? -1 : b[0] === lead ? 1 : 0));
  for (const [, list] of parts) bits.push(...list.filter(Boolean));
  return bits.join(" · ");
}

export interface ProspectWeeklySeries {
  weeks: { week: number; fantasy_points_ppr: number | null; snap_share: null }[];
  season: number;
}

/** The weekly rows in the one shape the shared weekly chart takes (college fantasy points per game). Null with no games. */
export function prospectWeeklySeries(weekly: ProspectProfileResponse["weekly"]): ProspectWeeklySeries | null {
  const games = weekly?.games ?? [];
  const weeks = games
    .filter((g) => g.fantasy_points != null)
    .map((g) => ({ week: g.week, fantasy_points_ppr: g.fantasy_points, snap_share: null as null }));
  return weeks.length > 0 && weekly ? { weeks, season: weekly.season } : null;
}

function pct(value: number | undefined): string | null {
  return value == null ? null : `${Math.round(value * 100)}%`;
}

function signed(value: number | undefined, digits = 2): string | null {
  if (value == null) return null;
  const text = value.toFixed(digits);
  return value > 0 ? `+${text}` : text;
}

/** Advanced metrics (Pro): predicted points added per play and usage (share of his team's plays). Both are CFBD's; neither is a rating of ours. */
export function advancedTiles(advanced: ProspectAdvanced | null | undefined, position: string): ProspectTile[] {
  if (!advanced) return [];
  const avg = advanced.ppa?.avg ?? {};
  const total = advanced.ppa?.total ?? {};
  const usage = advanced.usage ?? {};
  const pos = position.toUpperCase();
  const lead = pos === "QB" ? "pass" : pos === "RB" ? "rush" : "pass";
  return compact([
    tile("PPA / play", signed(avg.all), "points added per play"),
    avg[lead] != null ? tile(lead === "pass" ? "PPA passing" : "PPA rushing", signed(avg[lead]), "per play") : null,
    total.all != null ? tile("Total PPA", signed(total.all, 1), "season") : null,
    tile("Usage", pct(usage.overall), "of team plays"),
    usage.pass != null && pos !== "RB" ? tile("Pass usage", pct(usage.pass), "of team pass plays") : null,
    usage.rush != null && pos === "RB" ? tile("Rush usage", pct(usage.rush), "of team rush plays") : null,
  ]);
}

/** Recruiting profile tiles (CFBD recruiting feed): stars, national rank, rating, class. */
export function recruitingTiles(rec: ProspectRecruiting | null | undefined): ProspectTile[] {
  if (!rec) return [];
  return compact([
    rec.stars ? tile("Stars", `${rec.stars}-star`, "high school recruit") : null,
    tile("National rank", rec.national_rank ? `#${rec.national_rank}` : null, "in his class"),
    tile("Rating", rec.rating != null ? rec.rating.toFixed(4) : null, "recruiting rating"),
    tile("Signed", rec.year ? String(rec.year) : null, "recruiting class"),
  ]);
}

export function hometownLine(rec: ProspectRecruiting | null | undefined, bioHometown: string | null | undefined): string | null {
  const place = [rec?.city, rec?.state].filter(Boolean).join(", ") || bioHometown || null;
  const school = rec?.high_school || null;
  if (place && school) return `${place} · ${school}`;
  return place || school;
}

/** The hero's Rookie ADP tile. Off-season there is none: "No ADP yet", never a stale or guessed number. */
export function adpHeroTile(adp: ProspectAdp | null | undefined): { label: string; value: string; note: string } {
  if (!adp) return { label: "Rookie ADP", value: "—", note: "No ADP yet" };
  return { label: "Rookie ADP", value: adp.adp_formatted || adp.adp.toFixed(1), note: adp.label };
}

/** The hero's round tile, from the crowd's average round projection. */
export function roundHeroTile(avgRound: number | null | undefined, scoutCount: number): { label: string; value: string; note: string } {
  if (avgRound == null || scoutCount <= 0) return { label: "Proj. round", value: "—", note: "No projection yet" };
  return { label: "Proj. round", value: String(Math.max(1, Math.round(avgRound))), note: "crowd average" };
}

/** The post-draft hand-off: a drafted, mapped prospect opens the normal NFL player card by his Sleeper id. */
export function handOffPlayerId(prospect: { sleeper_player_id?: string | null } | null | undefined): string | null {
  const id = prospect?.sleeper_player_id;
  return id ? String(id) : null;
}

export const PROSPECT_SOURCE_NAME = "College Football Data";
export const PROSPECT_SOURCE_URL = "https://collegefootballdata.com";

export const PROSPECT_NO_STATS = "They fill in weekly during the season.";

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function asRows<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value.filter((v) => v && typeof v === "object") as T[]) : [];
}

/** The payload with every list defaulted, so a missing field renders an empty state instead of crashing the sheet. */
export function normalizeProspectProfile(raw: unknown): ProspectProfileResponse {
  const r = asRecord(raw);
  const weekly = r.weekly && typeof r.weekly === "object" ? asRecord(r.weekly) : null;
  return {
    ...r,
    ok: r.ok === true,
    seasons: asRows<ProspectSeason>(r.seasons),
    weekly: weekly ? ({ ...weekly, games: asRows<ProspectGame>(weekly.games) } as ProspectProfileResponse["weekly"]) : null,
    advanced: r.advanced && typeof r.advanced === "object" ? (r.advanced as ProspectAdvanced) : null,
    recruiting: r.recruiting && typeof r.recruiting === "object" ? (r.recruiting as ProspectRecruiting) : null,
    adp: r.adp && typeof r.adp === "object" ? (r.adp as ProspectAdp) : null,
  } as ProspectProfileResponse;
}

// ---------------------------------------------------------------------------
// Prospect list + sheet presentation (web + app twin). Pure: every value comes from the API row, nothing is invented.
// ---------------------------------------------------------------------------

const CLASS_SHORT: Record<number, string> = { 1: "Fr", 2: "So", 3: "Jr", 4: "Sr" };

export function classShort(classYear: number | null | undefined): string | null {
  if (!classYear) return null;
  return CLASS_SHORT[classYear] ?? "Sr";
}

export interface ProspectStatColumn {
  label: string;
  value: string;
}

function whole(value: number | null | undefined): string | null {
  return value == null ? null : Math.round(value).toLocaleString("en-US");
}

function passPct(pass: Record<string, number>): string | null {
  if (pass.pct != null) return (pass.pct <= 1 ? pass.pct * 100 : pass.pct).toFixed(1);
  if (pass.cmp != null && pass.att) return ((pass.cmp / pass.att) * 100).toFixed(1);
  return null;
}

/** Three position-specific columns from last season: QB pass yds / TD / comp %, RB rush yds / TD / yds per carry, WR and TE rec / rec yds / TD. A value we do not have is "N/A", never a zero. */
export function prospectStatColumns(position: string, last: ProspectLastSeason | null | undefined): ProspectStatColumn[] {
  const na = "N/A";
  const pos = position.toUpperCase();
  if (pos === "QB") {
    const p = last?.passing;
    return [
      { label: "Pass yds", value: whole(p?.yds) ?? na },
      { label: "TD", value: whole(p?.td) ?? na },
      { label: "Comp %", value: (p && passPct(p)) ?? na },
    ];
  }
  if (pos === "RB") {
    const r = last?.rushing;
    const ypc = r?.ypc != null ? r.ypc.toFixed(1) : r?.car && r.yds != null ? (r.yds / r.car).toFixed(1) : null;
    return [
      { label: "Rush yds", value: whole(r?.yds) ?? na },
      { label: "TD", value: whole(r?.td) ?? na },
      { label: "Yds/carry", value: ypc ?? na },
    ];
  }
  const c = last?.receiving;
  return [
    { label: "Rec", value: whole(c?.rec) ?? na },
    { label: "Rec yds", value: whole(c?.yds) ?? na },
    { label: "TD", value: whole(c?.td) ?? na },
  ];
}

/** "Jr, 2027": class year then the draft class he is eligible for. */
export function classAndEligibility(classYear: number | null | undefined, draftYear: number | null | undefined): string | null {
  const bits = [classShort(classYear), draftYear ? String(draftYear) : null].filter((b): b is string => Boolean(b));
  return bits.length ? bits.join(", ") : null;
}

/** "State U · Jr, 2027" (what we have; school alone when nothing else is on file). */
export function prospectListDetail(school: string, classYear: number | null | undefined, draftYear: number | null | undefined): string {
  return [school, classAndEligibility(classYear, draftYear)].filter(Boolean).join(" · ");
}

export type ProspectSortKey = "projected" | "class" | "yards" | "td" | "ppa" | "school";
export const PROSPECT_SORT_OPTIONS: { value: ProspectSortKey; label: string }[] = [
  { value: "projected", label: "Projected score" },
  { value: "class", label: "Class year" },
  { value: "yards", label: "Pass / Rush / Rec yards" },
  { value: "td", label: "Touchdowns" },
  { value: "ppa", label: "PPA (efficiency)" },
  { value: "school", label: "School" },
];
export const PROSPECT_POSITION_FILTERS = ["All", "QB", "RB", "WR", "TE"] as const;
export const PROSPECT_PAGE_SIZE = 40;

export function prospectSortLabel(sort: string): string {
  return PROSPECT_SORT_OPTIONS.find((o) => o.value === sort)?.label ?? "Projected score";
}

export const PROJECTED_EXPLAINER =
  "Projected score is our estimate of NFL value, 0 to 100, from last season's production, efficiency, recruiting rank and class year. It changes as stats update.";

/** "Showing 40 of 907 · sorted by Projected score". */
export function prospectShowingLine(shown: number, total: number, sort: string): string {
  return `Showing ${shown.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} · sorted by ${prospectSortLabel(sort)}`;
}

export function confidenceCaption(confidence: string | null | undefined): string {
  return confidence ? `${confidence} confidence` : "";
}

/** The sheet hero's last-season tile: the position's key stat, then the supporting numbers. Null with no stats. */
export function lastSeasonHeroTile(position: string, last: ProspectLastSeason | null | undefined): { label: string; value: string; note: string } | null {
  if (!last) return null;
  const pos = position.toUpperCase();
  const [first, second, third] = prospectStatColumns(pos, last);
  if (first.value === "N/A") return null;
  const lead = pos === "QB" ? "Pass yds" : pos === "RB" ? "Rush yds" : "Rec yds";
  if (pos === "QB" || pos === "RB") {
    const note = [second.value !== "N/A" ? `${second.value} TD` : null, third.value !== "N/A" ? (pos === "QB" ? `${third.value}%` : `${third.value} per carry`) : null].filter(Boolean).join(" · ");
    return { label: `${lead}, ${last.season}`, value: first.value, note };
  }
  // WR / TE: yards lead, receptions and TD support.
  const note = [first.value !== "N/A" ? `${first.value} rec` : null, third.value !== "N/A" ? `${third.value} TD` : null].filter(Boolean).join(" · ");
  return { label: `${lead}, ${last.season}`, value: second.value, note };
}

export interface WhyScoreRow {
  key: string;
  label: string;
  weight: number;
  /** 0-100, or null when that input has no data for him (it is left out and the rest are scaled up). */
  value: number | null;
  line: string;
}

const WHY_INPUTS: { key: string; label: string; line: string }[] = [
  { key: "production", label: "Production", line: "Last-season yards and touchdowns compared with a strong season at his position" },
  { key: "efficiency", label: "Efficiency (PPA)", line: "Points added per play compared with a strong mark at his position" },
  { key: "pedigree", label: "Recruiting rank", line: "How highly he was rated out of high school" },
  { key: "class_year", label: "Class year", line: "Freshmen and sophomores score highest because they have the most seasons left to grow" },
];

/** The four inputs with the formula's real weights (modules/prospect_rating.py) and his value for each. */
export function whyScoreRows(rating: ProspectProjectedRating | null | undefined): WhyScoreRow[] {
  if (!rating || rating.basis === "draft_capital") return [];
  const weights = rating.weights ?? { production: 45, efficiency: 20, pedigree: 20, class_year: 15 };
  return WHY_INPUTS.map((input) => ({
    key: input.key,
    label: input.label,
    weight: weights[input.key] ?? 0,
    value: rating.components[input.key] ?? null,
    line: input.line,
  }));
}

export function whyScoreNote(rating: ProspectProjectedRating): string {
  const missing = whyScoreRows(rating).some((row) => row.value == null);
  const base = `Estimate, ${rating.confidence} confidence. Not a grade from scouts.`;
  return missing ? `${base} Inputs we have no data for are left out and the rest are scaled up.` : base;
}

export interface SeasonTable {
  title: string;
  columns: string[];
  rows: { season: string; cells: string[] }[];
}

function cell(value: number | undefined, digits = 0): string {
  if (value == null) return "N/A";
  return digits > 0 ? value.toFixed(digits) : Math.round(value).toLocaleString("en-US");
}

/** Season-by-season tables, his own position's group first (passing for QB, rushing for RB, receiving for WR/TE). */
export function seasonTables(seasons: ProspectSeason[], position: string): SeasonTable[] {
  const sorted = [...seasons].sort((a, b) => b.season - a.season);
  const groups: Record<"passing" | "rushing" | "receiving", SeasonTable> = {
    passing: {
      title: "Passing",
      columns: ["Year", "Yds", "TD", "INT", "Comp %"],
      rows: sorted.filter((s) => s.passing).map((s) => ({ season: String(s.season), cells: [cell(s.passing?.yds), cell(s.passing?.td), cell(s.passing?.int), (s.passing && passPct(s.passing)) ?? "N/A"] })),
    },
    rushing: {
      title: "Rushing",
      columns: ["Year", "Att", "Yds", "TD", "Yds/att"],
      rows: sorted.filter((s) => s.rushing).map((s) => ({ season: String(s.season), cells: [cell(s.rushing?.car), cell(s.rushing?.yds), cell(s.rushing?.td), s.rushing?.ypc != null ? s.rushing.ypc.toFixed(1) : s.rushing?.car && s.rushing.yds != null ? (s.rushing.yds / s.rushing.car).toFixed(1) : "N/A"] })),
    },
    receiving: {
      title: "Receiving",
      columns: ["Year", "Rec", "Yds", "TD", "Yds/rec"],
      rows: sorted.filter((s) => s.receiving).map((s) => ({ season: String(s.season), cells: [cell(s.receiving?.rec), cell(s.receiving?.yds), cell(s.receiving?.td), s.receiving?.ypr != null ? s.receiving.ypr.toFixed(1) : s.receiving?.rec && s.receiving.yds != null ? (s.receiving.yds / s.receiving.rec).toFixed(1) : "N/A"] })),
    },
  };
  const pos = position.toUpperCase();
  const order: Array<keyof typeof groups> = pos === "QB" ? ["passing", "rushing", "receiving"] : pos === "RB" ? ["rushing", "receiving", "passing"] : ["receiving", "rushing", "passing"];
  return order.map((k) => groups[k]).filter((t) => t.rows.length > 0);
}

/** Plain definitions for the Stats tab. Definitions only: no "good" threshold, since we have no per-position benchmark data to back one. */
export const PPA_MEANS =
  "PPA is points added per play: how much each play changed the team's expected points compared with an average play. Higher is better. Usage is the share of his team's plays he is involved in.";

export const NO_STATS_REASON =
  "No college stats yet. He has not played a game that counts, or the data has not loaded. We will add his stats after his first games.";

export const PROJECTED_EMPTY_REASON = "Needs a season of stats";
export const CROWD_EMPTY_REASON = "No scouts yet";
export const ADP_EMPTY_REASON = "Opens in rookie draft season";

// --- Draft Center: "Top prospects at your pick" ---------------------------------------------------------

export interface DraftPickLike {
  season: number | null;
  round: number | null;
}

function ordinalWord(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10 < 4 ? n % 10 : 0]}`;
}

/** The pick the module is about: the earliest class he holds a pick in, and his highest round there. */
export function nextPickOf<T extends DraftPickLike>(picks: readonly T[]): T | null {
  const dated = picks.filter((p) => p.season != null && p.round != null);
  if (dated.length === 0) return null;
  return [...dated].sort((a, b) => a.season! - b.season! || a.round! - b.round!)[0];
}

export function pickChipLabel(pick: DraftPickLike | null): string | null {
  return pick && pick.season != null && pick.round != null ? `Your ${pick.season} ${ordinalWord(pick.round)}` : null;
}

/** "1,106 rec yds · 74 rec": the two numbers that matter for his position, from last season. */
export function prospectStatSummary(position: string, last: ProspectLastSeason | null | undefined): string | null {
  if (!last) return null;
  const [c1, c2] = prospectStatColumns(position, last);
  const pos = position.toUpperCase();
  const parts: Array<[ProspectStatColumn, string]> = pos === "QB" ? [[c1, "pass yds"], [c2, "TD"]] : pos === "RB" ? [[c1, "rush yds"], [c2, "TD"]] : [[c2, "rec yds"], [c1, "rec"]];
  const text = parts.filter(([c]) => c.value !== "N/A").map(([c, label]) => `${c.value} ${label}`);
  return text.length ? text.join(" · ") : null;
}

export interface TopProspectsPick<T> {
  rows: T[];
  /** The honest one-line description of what the list is (and is not). */
  copy: string;
}

/**
 * The 3-4 best projected prospects, best score first, for the class of his next pick. We do not know his draft slot, so the copy
 * says "best projected in the class" and never claims who will be available. Missing pick or needs data is said plainly.
 */
export function topProspectsAtPick<T extends { position: string; draft_year: number | null; projected_rating?: { value: number } | null }>(
  rows: readonly T[],
  pick: DraftPickLike | null,
  needPositions: ReadonlySet<string> | null,
  count = 4,
): TopProspectsPick<T> {
  const inClass = rows.filter((r) => r.projected_rating && (!pick || pick.season == null || r.draft_year === pick.season));
  const top = [...inClass].sort((a, b) => b.projected_rating!.value - a.projected_rating!.value).slice(0, count);
  const needs = needPositions ? [...needPositions].filter((p) => top.some((r) => r.position.toUpperCase() === p)).sort() : [];
  let copy: string;
  if (!pick) {
    copy = "We could not find a pick for you in this league, so this shows the best projected scores across the board.";
  } else if (!needPositions || needPositions.size === 0) {
    copy = `Best projected scores in the ${pick.season} class. We have no roster needs for you yet, so nothing is tagged for fit.`;
  } else if (needs.length > 0) {
    copy = `Best projected scores in the ${pick.season} class. Tagged where a prospect fits a thin spot (${needs.join(", ")}).`;
  } else {
    copy = `Best projected scores in the ${pick.season} class. None of these play a position you are thin at.`;
  }
  return { rows: top, copy };
}
