/**
 * Season in Review: a typed, data-driven list of recap sections.
 *
 * The Fantasy Sim final grade page renders `ReviewSection[]`; the real-league
 * yearly summary will feed the same section components by mapping its own data
 * into the same list (see docs/season-in-review-sections.md). Nothing here is
 * specific to the sim except `buildSimReviewSections`, which maps the backend
 * `review` payload (modules/sim/game_review.py) and `decisions_that_mattered`.
 *
 * Web and mobile hold a byte-identical copy of this file
 * (scripts/check_lib_twins.mjs), so it has no imports. Every input field is
 * optional: an older stored result has no `review`, and a malformed value is
 * skipped rather than thrown on.
 */

export type ReviewTone = "success" | "accent" | "warning" | "danger" | "muted";

/** One glyph per kind of card or section; each renderer draws its own icon from this key. */
export type ReviewGlyph =
  | "lineup" | "waiver" | "trade" | "draft" | "injury" | "boom" | "bust"
  | "game" | "trophy" | "rank" | "leader" | "stats" | "path";

export interface ReviewPlayer {
  id: string;
  name: string;
  pos: string;
  team?: string | null;
  headshot_id?: string | null;
  /** get / give / add / drop / pick / hurt / bench / started: how the player figures in the card. */
  role?: string;
  status?: "out" | null;
}

/** A swap that should have been made: who sat, who started instead (null = an empty spot), each with his points that week. */
export interface ReviewSwap {
  in: ReviewPlayer;
  inPts: string;
  out: ReviewPlayer | null;
  outPts: string;
  gain: string;
}

/** A card shows this many swaps; the rest are added up in one line, so the card still sums to its headline. */
export const REVIEW_SWAPS_SHOWN = 3;

export interface ReviewDelta {
  text: string;
  tone: ReviewTone;
}

export interface ReviewChip {
  label: string;
  tone: ReviewTone;
}

export interface ReviewCard {
  id: string;
  glyph: ReviewGlyph;
  tone: ReviewTone;
  /** Small uppercase kind label ("Best trade"). */
  label: string;
  headline: string;
  players: ReviewPlayer[];
  swaps?: ReviewSwap[];
  /** "2 more swaps: +6.1 pts" when there are more than the card shows. */
  swapsMore?: string | null;
  delta?: ReviewDelta | null;
  detail?: string;
  chip?: ReviewChip | null;
}

export interface ReviewStat {
  label: string;
  value: string;
  sub?: string;
  tone: ReviewTone;
  player?: ReviewPlayer | null;
}

export interface ReviewPathStep {
  label: string;
  sub?: string;
  /** "win" | "loss" | "bye" colors the node. */
  result: "win" | "loss" | "bye";
  score?: string;
}

export interface ReviewJourneyPoint {
  label: string;
  rank: number;
  sub?: string;
}

export interface ReviewLeaderRow {
  player: ReviewPlayer;
  value: string;
  sub?: string;
  highlight?: boolean;
}

export interface ReviewLeaderGroup {
  title: string;
  /** Position code when the group is a position (drives the position badge). */
  pos?: string;
  rows: ReviewLeaderRow[];
}

export interface ReviewGameRow {
  label: string;
  sub?: string;
  score: string;
  tone: ReviewTone;
  chip?: ReviewChip | null;
}

/** One holder of a weekly award over the season: a player (player of the week) or a team (the rest). */
export interface ReviewTallyRow {
  id: string;
  /** "J. Surname" for a player, the team name otherwise. */
  name: string;
  /** The team's fixed seat id (a team award); null for a player. */
  team_id?: string | null;
  count: number;
  /** The weeks it was won ("Weeks 2, 5, 9"). */
  sub: string;
  player?: ReviewPlayer | null;
  isYou: boolean;
}

export interface ReviewTallyGroup {
  key: string;
  title: string;
  rows: ReviewTallyRow[];
}

interface SectionBase {
  id: string;
  title: string;
  note?: string;
  glyph: ReviewGlyph;
}

export type ReviewSection =
  | (SectionBase & { kind: "stats"; items: ReviewStat[] })
  | (SectionBase & { kind: "cards"; cards: ReviewCard[] })
  | (SectionBase & { kind: "path"; steps: ReviewPathStep[]; caption?: string })
  | (SectionBase & { kind: "journey"; points: ReviewJourneyPoint[]; teams: number })
  | (SectionBase & { kind: "leaders"; groups: ReviewLeaderGroup[] })
  | (SectionBase & { kind: "games"; rows: ReviewGameRow[] })
  | (SectionBase & { kind: "tally"; groups: ReviewTallyGroup[] });

// ---------------------------------------------------------------------------
// Tolerant readers

type Obj = Record<string, unknown>;

function obj(value: unknown): Obj | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Obj) : null;
}
function arr(value: unknown): Obj[] {
  return Array.isArray(value) ? (value.filter((v) => obj(v)) as Obj[]) : [];
}
function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : typeof value === "number" && Number.isFinite(value) ? String(value) : fallback;
}
function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function reviewPlayer(raw: unknown): ReviewPlayer | null {
  const o = obj(raw);
  if (!o || o.id == null || !o.name) return null;
  return {
    id: String(o.id),
    name: str(o.name),
    pos: str(o.pos),
    team: typeof o.team === "string" ? o.team : null,
    headshot_id: typeof o.headshot_id === "string" ? o.headshot_id : null,
    role: typeof o.role === "string" ? o.role : undefined,
  };
}

function players(raw: unknown): ReviewPlayer[] {
  return Array.isArray(raw) ? (raw.map(reviewPlayer).filter(Boolean) as ReviewPlayer[]) : [];
}

// ---------------------------------------------------------------------------
// Formatting

/** One decimal, trailing ".0" dropped: 12 -> "12", 12.34 -> "12.3". */
export function reviewFmt(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

export function reviewToneForSign(value: number, threshold = 0): ReviewTone {
  return value > threshold ? "success" : value < -threshold ? "warning" : "muted";
}

/** "+12.3 pts" / "-4 pts" with the tone that matches its sign. */
export function reviewSignedDelta(value: number, unit: string): ReviewDelta {
  const sign = value > 0 ? "+" : value < 0 ? "-" : "";
  return { text: `${sign}${reviewFmt(Math.abs(value))} ${unit}`.trim(), tone: reviewToneForSign(value) };
}

function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[n % 10] ?? "th"}`;
}

function deltaFor(raw: unknown): ReviewDelta | null {
  const d = obj(raw);
  const value = d ? num(d.value) : null;
  if (!d || value == null) return null;
  const unit = str(d.unit);
  if (unit === "adp") return { text: `${value >= 0 ? "+" : "-"}${reviewFmt(Math.abs(value))} vs ADP`, tone: reviewToneForSign(value) };
  if (unit === "ppg") return { text: `${reviewFmt(value)} pts/game`, tone: "warning" };
  return reviewSignedDelta(value, unit || "pts");
}

const AWARD_GLYPH: Record<string, ReviewGlyph> = {
  trade: "trade", waiver: "waiver", draft: "draft", boom: "boom", bust: "bust", injury: "injury", lineup: "lineup",
};

// ---------------------------------------------------------------------------
// Weekly awards, added up over the season (server: modules/sim/game_awards.py `season_award_tally`)

const TALLY_TITLE: Record<string, string> = {
  player_of_week: "Player of the week",
  best_manager: "Best manager",
  upset: "Upsets",
  hard_luck: "Hard luck",
};

function tallyShortName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return parts[0] ?? "";
  const suffix = /^(jr\.?|sr\.?|ii|iii|iv|v)$/i;
  const last = suffix.test(parts[parts.length - 1]) && parts.length > 2 ? `${parts[parts.length - 2]} ${parts[parts.length - 1]}` : parts[parts.length - 1];
  return `${parts[0][0].toUpperCase()}. ${last}`;
}

/** "Week 4" / "Weeks 2, 5, 9". */
export function reviewTallyWeeks(weeks: number[]): string {
  return `${weeks.length === 1 ? "Week" : "Weeks"} ${weeks.join(", ")}`;
}

/** The season's weekly awards as one section; null when the save stored none (an older game) or the payload is malformed. */
export function reviewAwardTally(raw: unknown): ReviewSection | null {
  const t = obj(raw);
  if (!t) return null;
  const groups: ReviewTallyGroup[] = [];
  for (const award of arr(t.awards)) {
    const key = str(award.key);
    const title = TALLY_TITLE[key];
    if (!title) continue;
    const rows: ReviewTallyRow[] = [];
    for (const h of arr(award.holders)) {
      const count = num(h.count);
      if (count == null || count < 1) continue;
      const player = key === "player_of_week" ? reviewPlayer(h.player) : null;
      const name = player ? tallyShortName(player.name) : str(h.team_name);
      if (!name) continue;
      const weeks = Array.isArray(h.weeks) ? h.weeks.filter((w): w is number => typeof w === "number") : [];
      rows.push({ id: str(h.id, name), name, team_id: player ? null : str(h.team_id, "") || null, count, sub: weeks.length ? reviewTallyWeeks(weeks) : "", player, isYou: h.is_you === true });
    }
    if (rows.length) groups.push({ key, title, rows });
  }
  if (!groups.length) return null;
  const counted = num(t.weeks_counted);
  const total = num(t.weeks_total);
  const note = counted != null && total != null && counted < total ? `Counted from the ${counted} of ${total} weeks with stored awards.` : "Added up from every week of the season.";
  return { id: "weekly-awards", kind: "tally", glyph: "trophy", title: "Weekly awards, season total", note, groups };
}

// ---------------------------------------------------------------------------
// Decisions that mattered

function reviewSwaps(raw: unknown): { swaps: ReviewSwap[]; more: string | null } {
  const all = arr(raw).flatMap((s) => {
    const into = reviewPlayer(s.in);
    const inPts = num(obj(s.in)?.pts);
    const gain = num(s.gain);
    if (!into || inPts == null || gain == null) return [];
    const out = reviewPlayer(s.out);
    return [{ gainNum: gain, in: into, inPts: inPts.toFixed(1), out, outPts: (num(obj(s.out)?.pts) ?? 0).toFixed(1), gain: `+${gain.toFixed(1)}` }];
  });
  const rest = all.slice(REVIEW_SWAPS_SHOWN);
  const more = rest.length ? `${rest.length} more ${rest.length === 1 ? "swap" : "swaps"}: +${rest.reduce((t, s) => t + s.gainNum, 0).toFixed(1)} pts` : null;
  return { swaps: all.slice(0, REVIEW_SWAPS_SHOWN).map((s) => ({ in: s.in, inPts: s.inPts, out: s.out, outPts: s.outPts, gain: s.gain })), more };
}

/** A decision from the backend (`decisions_that_mattered`) as a card. */
export function reviewDecisionCard(raw: unknown, index: number): ReviewCard | null {
  const d = obj(raw);
  if (!d || (!d.title && !d.detail)) return null;
  const kind = str(d.kind, "trade");
  const impact = obj(d.impact);
  const value = impact ? num(impact.season_value) : null;
  const wins = impact ? num(impact.wins) : null;
  const ppg = impact ? num(impact.points_per_game) : null;
  let delta: ReviewDelta | null = null;
  if (kind === "lineup") {
    const left = /(\d+(?:\.\d+)?) points sat/.exec(str(d.title));
    delta = left ? { text: `-${left[1]} pts`, tone: "warning" } : null;
  } else if (wins != null && ppg != null) {
    // Never draw a zero part: "+0 W" or "+0 PPG" says nothing, and a win with no points behind it makes no sense.
    const parts: string[] = [];
    if (wins !== 0) parts.push(`${wins > 0 ? "+" : "-"}${reviewFmt(Math.abs(wins))} W`);
    if (Math.round(Math.abs(ppg) * 10) > 0) parts.push(`${ppg >= 0 ? "+" : "-"}${reviewFmt(Math.abs(ppg))} PPG`);
    delta = parts.length ? { text: parts.join(" · "), tone: reviewToneForSign(value ?? wins, 0.1) } : null;
  }
  const tone: ReviewTone = kind === "lineup" ? "warning" : value == null ? "accent" : value >= 0.25 ? "success" : value <= -0.25 ? "warning" : "muted";
  const swapped = reviewSwaps(d.swaps);
  const outcomeRaw = str(impact?.playoff_result_with);
  const outcomeLabel: Record<string, string> = {
    champion: "Won the title", runner_up: "Runner-up", semifinal: "Semifinals", missed: "Missed playoffs",
    lost_round_1: "Out in round 1", lost_round_2: "Out in round 2", lost_round_3: "Out in round 3",
  };
  const outcome = outcomeRaw ? outcomeLabel[outcomeRaw] ?? outcomeRaw.replace(/_/g, " ") : "";
  return {
    id: `decision-${index}`,
    glyph: AWARD_GLYPH[kind] ?? "trade",
    tone,
    label: kind === "lineup" ? "Lineup" : kind === "waiver" ? "Waiver" : kind === "trade" ? "Trade" : kind.replace(/_/g, " "),
    headline: str(d.title),
    players: players(d.players),
    swaps: swapped.swaps,
    swapsMore: swapped.more,
    delta,
    detail: str(d.detail),
    chip: kind !== "lineup" && outcome ? { label: outcome, tone: outcomeRaw === "champion" ? "success" : outcomeRaw === "missed" ? "muted" : "accent" } : null,
  };
}

// ---------------------------------------------------------------------------
// Builders (one per section)

function awardCard(raw: Obj, index: number): ReviewCard | null {
  if (!raw.headline && !raw.label) return null;
  const kind = str(raw.kind);
  const tone: ReviewTone = raw.tone === "good" ? "success" : raw.tone === "bad" ? "warning" : "accent";
  const outcome = str(raw.outcome);
  return {
    id: str(raw.key, `award-${index}`),
    glyph: AWARD_GLYPH[kind] ?? "stats",
    tone,
    label: str(raw.label),
    headline: str(raw.headline),
    players: players(raw.players),
    delta: deltaFor(raw.delta),
    detail: str(raw.detail),
    chip: outcome ? { label: outcome, tone } : null,
  };
}

function statItems(raw: unknown): ReviewStat[] {
  return arr(raw).map((s) => ({
    label: str(s.label),
    value: str(s.value),
    sub: str(s.sub) || undefined,
    tone: (s.tone === "good" ? "success" : s.tone === "bad" ? "warning" : "muted") as ReviewTone,
    player: reviewPlayer(s.player),
  })).filter((s) => s.label && s.value);
}

function pathSteps(raw: unknown): ReviewPathStep[] {
  const path = obj(raw);
  if (!path) return [];
  const total = num(path.total_rounds) ?? 0;
  return arr(path.rounds).map((r) => {
    const round = num(r.round) ?? 0;
    const name = total && round === total ? "Final" : total && round === total - 1 && total >= 2 ? "Semifinal" : `Round ${round}`;
    if (r.bye) return { label: name, sub: "First-round bye", result: "bye" as const };
    const won = r.won === true;
    const seed = num(r.opponent_seed);
    return {
      label: name,
      sub: `vs ${str(r.opponent, "opponent")}${seed ? ` (#${seed} seed)` : ""}`,
      result: won ? ("win" as const) : ("loss" as const),
      score: `${reviewFmt(num(r.pts) ?? 0)}-${reviewFmt(num(r.opp_pts) ?? 0)}`,
    };
  });
}

function gameRow(g: Obj, youId?: boolean): ReviewGameRow {
  const home = str(g.home);
  const away = str(g.away);
  const yours = g.is_yours === true || youId === true;
  const won = g.you_won === true;
  const lost = g.you_won === false;
  const phase = g.kind === "playoff" ? "Playoffs" : "Week";
  return {
    label: `${home} vs ${away}`,
    sub: `${phase} ${num(g.week) ?? ""}`.trim() + (num(g.margin) != null ? ` · decided by ${reviewFmt(num(g.margin) as number)}` : ""),
    score: `${reviewFmt(num(g.home_pts) ?? 0)}-${reviewFmt(num(g.away_pts) ?? 0)}`,
    tone: yours ? (won ? "success" : lost ? "muted" : "muted") : "muted",
    chip: yours ? { label: won ? "You won" : lost ? "You lost" : "You tied", tone: won ? "success" : lost ? "muted" : "muted" } : null,
  };
}

/** The sim's finished-game sections, in page order. Pure; tolerates a missing `review`. */
export function buildSimReviewSections(input: { decisions?: unknown; review?: unknown; components?: unknown }): ReviewSection[] {
  const out: ReviewSection[] = [];
  const review = obj(input.review) ?? {};

  const parts: ReviewStat[] = arr(input.components).map((c) => {
    const score = num(c.score);
    const weight = num(c.weight);
    return {
      label: str(c.label), value: score == null ? "" : String(Math.round(score)),
      sub: weight == null ? undefined : `${Math.round(weight * 100)}% of grade`,
      tone: score == null ? "muted" : score >= 70 ? "success" : score >= 45 ? "warning" : "warning",
    } as ReviewStat;
  }).filter((s) => s.label && s.value);
  if (parts.length) out.push({ id: "grade", kind: "stats", glyph: "trophy", title: "How your grade was built", note: "Each part is scored 0 to 100.", items: parts });

  const stats = statItems(review.season_stats);
  if (stats.length) out.push({ id: "stats", kind: "stats", glyph: "stats", title: "Your season by the numbers", items: stats });

  const decisions = (Array.isArray(input.decisions) ? input.decisions : []).map(reviewDecisionCard).filter(Boolean) as ReviewCard[];
  if (decisions.length) {
    out.push({ id: "decisions", kind: "cards", glyph: "lineup", title: "Decisions that mattered",
      note: "The moves that moved your season most, from replaying it without them.", cards: decisions });
  }

  const awards = arr(review.awards).map(awardCard).filter(Boolean) as ReviewCard[];
  const pick = (kinds: string[]) => awards.filter((a) => kinds.includes(a.glyph));
  const moves = pick(["trade", "waiver", "draft"]);
  if (moves.length) out.push({ id: "moves", kind: "cards", glyph: "trade", title: "Trades, waivers and the draft", cards: moves });
  const swings = pick(["boom", "bust"]);
  if (swings.length) out.push({ id: "swings", kind: "cards", glyph: "boom", title: "Boom and bust", cards: swings });

  const inj = obj(review.injuries);
  const injCards = pick(["injury"]);
  if (injCards.length || (inj && (num(inj.your_injuries) ?? 0) > 0)) {
    const injStats: ReviewStat[] = [];
    if (inj) {
      injStats.push({ label: "Your injuries", value: str(inj.your_injuries, "0"), tone: "danger" });
      injStats.push({ label: "Weeks missed", value: str(inj.weeks_missed, "0"), tone: "danger" });
      injStats.push({ label: "Points lost", value: reviewFmt(num(inj.points_lost) ?? 0), tone: "danger" });
      const worst = obj(inj.most_injured_team);
      if (worst && worst.name) injStats.push({ label: "Most banged-up team", value: str(worst.name), sub: `${str(worst.count)} injuries${worst.is_you ? " (you)" : ""}`, tone: "warning" });
    }
    out.push({ id: "injuries", kind: "cards", glyph: "injury", title: "Injuries", cards: injCards,
      note: injStats.map((s) => `${s.label}: ${s.value}`).join(" · ") || undefined });
  }

  const tally = reviewAwardTally(review.award_tally);
  if (tally) out.push(tally);

  const champ = obj(review.champion_path);
  const champSteps = pathSteps(champ);
  if (champ && champSteps.length) {
    out.push({ id: "champion-path", kind: "path", glyph: "trophy", title: "Champion path", steps: champSteps,
      caption: `${str(champ.name)}${champ.is_you ? " (you)" : ""}, the #${num(champ.seed) ?? "?"} seed` });
  }
  const mine = obj(review.your_path);
  const mineSteps = pathSteps(mine);
  if (mine && mineSteps.length) {
    out.push({ id: "your-path", kind: "path", glyph: "path", title: "Your playoff run", steps: mineSteps,
      caption: `The #${num(mine.seed) ?? "?"} seed` });
  }

  const journey = arr(review.rank_journey).map((r) => ({
    label: `W${num(r.week) ?? ""}`, rank: num(r.rank) ?? 0, sub: `${str(r.wins)}-${str(r.losses)}${num(r.ties) ? `-${str(r.ties)}` : ""}`,
  })).filter((p) => p.rank > 0);
  if (journey.length > 1) {
    const teams = num(review.team_count) ?? Math.max(...journey.map((p) => p.rank));
    const first = journey[0].rank;
    const last = journey[journey.length - 1].rank;
    out.push({ id: "journey", kind: "journey", glyph: "rank", title: "Standings journey", teams, points: journey,
      note: `${ordinal(first)} after week 1, ${ordinal(last)} at the end of the regular season${first === last ? "" : first > last ? ` (up ${first - last} ${first - last === 1 ? "spot" : "spots"})` : ` (down ${last - first} ${last - first === 1 ? "spot" : "spots"})`}.` });
  }

  const leaders = obj(review.leaders);
  const groups: ReviewLeaderGroup[] = [];
  for (const g of arr(leaders?.league)) {
    const rows = arr(g.rows).map((r): ReviewLeaderRow | null => {
      const player = reviewPlayer(r.player);
      return player ? { player, value: `${reviewFmt(num(r.pts) ?? 0)} pts`, sub: `${reviewFmt(num(r.ppg) ?? 0)} ppg · ${str(r.team_name)}`, highlight: r.is_you === true } : null;
    }).filter(Boolean) as ReviewLeaderRow[];
    if (rows.length) groups.push({ title: str(g.pos), pos: str(g.pos), rows });
  }
  if (groups.length) out.push({ id: "leaders", kind: "leaders", glyph: "leader", title: "League stat leaders", note: "Top scorers by position over the whole season.", groups });

  const yours: ReviewLeaderGroup[] = [];
  for (const g of arr(leaders?.yours)) {
    const rows = arr(g.rows).map((r): ReviewLeaderRow | null => {
      const player = reviewPlayer(r.player);
      return player ? { player, value: str(r.value) } : null;
    }).filter(Boolean) as ReviewLeaderRow[];
    if (rows.length) yours.push({ title: str(g.label), rows });
  }
  if (yours.length) out.push({ id: "your-leaders", kind: "leaders", glyph: "leader", title: "Your team's stat leaders", groups: yours });

  const games = obj(review.games);
  const closest = arr(games?.closest_yours).map((g) => gameRow(g));
  if (closest.length) out.push({ id: "closest-yours", kind: "games", glyph: "game", title: "Your closest games", rows: closest });
  const league = arr(games?.closest_league).map((g) => gameRow(g));
  if (league.length) out.push({ id: "closest-league", kind: "games", glyph: "game", title: "Closest games in the league", rows: league });

  return out;
}

/** The plain-text share summary: grade line plus the headline award from each kind. */
export function reviewShareLines(sections: readonly ReviewSection[], max = 4): string[] {
  const lines: string[] = [];
  for (const s of sections) {
    if (s.kind !== "cards" || s.id === "decisions") continue;
    for (const c of s.cards) {
      if (lines.length >= max) return lines;
      const who = c.players[0]?.name;
      lines.push(`${c.label}: ${who ? `${who}, ` : ""}${c.delta ? c.delta.text : c.headline}`);
    }
  }
  return lines;
}

// ---------------------------------------------------------------------------
// Share card model (the same model feeds the web Satori card and the app's captured card)

export type ReviewOutcome = "champion" | "runner_up" | "playoffs" | "missed" | "none";

/** Which of the four headline results a playoff_result key means. */
export function reviewOutcome(playoffResult: string | null | undefined, isChampion = false): ReviewOutcome {
  if (isChampion || playoffResult === "champion") return "champion";
  if (!playoffResult) return "none";
  if (playoffResult === "runner_up") return "runner_up";
  if (playoffResult === "missed") return "missed";
  return "playoffs";
}

export const REVIEW_OUTCOME_TITLE: Record<ReviewOutcome, string> = {
  champion: "League Champion",
  runner_up: "Runner-up",
  playoffs: "Made the playoffs",
  missed: "Missed the playoffs",
  none: "Season complete",
};

/** "A-" -> { base: "A", modifier: "-" }: the card draws the modifier as its own small glyph. */
export function splitReviewGrade(letter: string | null | undefined): { base: string; modifier: "+" | "-" | "" } {
  const text = (letter ?? "").trim().replace(/[\u2212\u2013\u2014]/g, "-");
  const match = /^([A-Za-z])\s*([+-]?)/.exec(text);
  if (!match) return { base: text ? text.slice(0, 1) : "-", modifier: "" };
  return { base: match[1].toUpperCase(), modifier: match[2] as "+" | "-" | "" };
}

/** Facts from the backend grade summary object (record, finish, ranks); anything else is ignored. */
export function reviewSummaryFacts(summary: unknown): { record: string; finish: number | null; pointsRank: number | null; efficiencyPct: number | null; draftGrade: string } {
  const o = obj(summary);
  return {
    record: o ? str(o.record) : "",
    finish: o ? num(o.finish) : null,
    pointsRank: o ? num(o.points_rank) : null,
    efficiencyPct: o && num(o.lineup_efficiency) != null ? Math.round((num(o.lineup_efficiency) as number) * 100) : null,
    draftGrade: o ? str(o.draft_grade) : "",
  };
}

/** The Sleeper headshot id the card fetches (null: draw initials). */
export function reviewHeadshotId(p: Pick<ReviewPlayer, "id" | "headshot_id">): string | null {
  if (p.headshot_id) return p.headshot_id;
  return /^\d+$/.test(p.id) ? p.id : null;
}

export interface ReviewShareHighlight {
  label: string;
  text: string;
  delta?: string;
  tone: ReviewTone;
  glyph: ReviewGlyph;
  player: { name: string; pos: string; team: string; headshotId: string | null } | null;
}

export interface ReviewShareModel {
  /** Header kicker, "Season in Review". */
  title: string;
  letter: string;
  gradeTone: ReviewTone;
  teamName: string;
  /** Your team id (its fixed seat): the crest on the card takes its colour from it. */
  teamId?: string | null;
  outcome: ReviewOutcome;
  /** The outcome title: "League Champion", "Runner-up", ... */
  headline: string;
  /** Record and finish, e.g. "7-6-1 · Finished 6th · 2nd in points". */
  subline: string;
  record: string;
  /** Extra true numbers under the subline: lineup efficiency, draft grade, who won the title. */
  tags: string[];
  highlights: ReviewShareHighlight[];
  stats: { label: string; value: string }[];
}

export function buildReviewShareModel(input: {
  title?: string;
  letter: string;
  gradeTone: ReviewTone;
  teamName?: string;
  teamId?: string | null;
  /** Raw playoff_result key from the standings row. */
  playoffResult?: string | null;
  isChampion?: boolean;
  record?: string;
  /** Regular-season finish when the grade summary has none. */
  finish?: number | null;
  /** Raw grade.summary (object from the backend). */
  summary?: unknown;
  championName?: string | null;
  /** Overrides the outcome title / the record line. */
  headline?: string;
  subline?: string;
  sections: readonly ReviewSection[];
}): ReviewShareModel {
  const highlights: ReviewShareModel["highlights"] = [];
  const stats: ReviewShareModel["stats"] = [];
  for (const s of input.sections) {
    if (s.kind === "stats" && s.id === "stats" && stats.length === 0) {
      for (const i of s.items.slice(0, 4)) stats.push({ label: i.label, value: i.value });
    }
    if (s.kind === "cards" && s.id !== "decisions") {
      for (const c of s.cards) {
        if (highlights.length >= 4) break;
        const p = c.players[0];
        highlights.push({
          label: c.label,
          text: p?.name ?? c.headline,
          delta: c.delta?.text,
          tone: c.tone,
          glyph: c.glyph,
          player: p ? { name: p.name, pos: p.pos, team: p.team ?? "", headshotId: reviewHeadshotId(p) } : null,
        });
      }
    }
  }
  const outcome = reviewOutcome(input.playoffResult, input.isChampion);
  const facts = reviewSummaryFacts(input.summary);
  const record = input.record || facts.record;
  const finish = facts.finish ?? input.finish ?? null;
  const subline =
    input.subline ??
    [record, finish != null ? `Finished ${ordinal(finish)}` : "", facts.pointsRank != null ? `${ordinal(facts.pointsRank)} in points` : ""].filter(Boolean).join(" \u00b7 ");
  const tags = [
    facts.efficiencyPct != null ? `${facts.efficiencyPct}% lineup efficiency` : "",
    facts.draftGrade ? `Draft grade ${facts.draftGrade}` : "",
    outcome !== "champion" && input.championName ? `${input.championName} won the title` : "",
  ].filter(Boolean);
  return {
    title: input.title ?? "Season in Review",
    letter: input.letter,
    gradeTone: input.gradeTone,
    teamName: input.teamName ?? "",
    teamId: input.teamId ?? null,
    outcome,
    headline: input.headline ?? REVIEW_OUTCOME_TITLE[outcome],
    subline,
    record,
    tags,
    highlights,
    stats,
  };
}

// ---------------------------------------------------------------------------
// Collapsed summaries (CompactModule `parts`): a review section is never an empty header on a phone.

export interface ReviewSummaryPart {
  key: string;
  text: string;
  tone?: "success" | "danger" | "warning" | "muted" | "accent" | "action";
  strong?: boolean;
}

function clip(text: string, max: number): string {
  const t = text.trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** The dense collapsed line of one section: counts and the headline fact, e.g. "Peak #1 · Low #8 · #6 → #3". */
export function reviewSectionParts(section: ReviewSection): ReviewSummaryPart[] {
  switch (section.kind) {
    case "stats": {
      const shown = section.items.slice(0, 3).map((s, i): ReviewSummaryPart => ({
        key: `s${i}`,
        text: `${s.label} ${s.value}${s.sub && section.id !== "grade" ? ` ${s.sub}` : ""}`,
        tone: s.tone === "muted" ? undefined : s.tone,
        strong: i === 0,
      }));
      const more = section.items.length - shown.length;
      return more > 0 ? [...shown, { key: "more", text: `+${more} more`, tone: "muted" }] : shown;
    }
    case "cards": {
      const first = section.cards[0];
      const out: ReviewSummaryPart[] = [{ key: "n", text: `${section.cards.length} ${section.cards.length === 1 ? "item" : "items"}`, strong: true }];
      if (first) out.push({ key: "head", text: clip(first.headline, 44) });
      if (first?.delta) out.push({ key: "delta", text: first.delta.text, tone: first.delta.tone === "muted" ? undefined : first.delta.tone });
      if (section.note && section.id === "injuries") out.push({ key: "note", text: clip(section.note, 60), tone: "danger" });
      return out;
    }
    case "path": {
      const wins = section.steps.filter((s) => s.result === "win").length;
      const losses = section.steps.filter((s) => s.result === "loss").length;
      const bye = section.steps.some((s) => s.result === "bye");
      const out: ReviewSummaryPart[] = [{ key: "res", text: `${wins}-${losses}${bye ? " after a bye" : ""}`, strong: true, tone: losses > 0 ? "muted" : "success" }];
      out.push({ key: "rounds", text: `${section.steps.length} ${section.steps.length === 1 ? "round" : "rounds"}` });
      if (section.caption) out.push({ key: "cap", text: clip(section.caption, 44), tone: "muted" });
      return out;
    }
    case "journey": {
      const ranks = section.points.map((p) => p.rank);
      const first = ranks[0];
      const last = ranks[ranks.length - 1];
      const best = Math.min(...ranks);
      const worst = Math.max(...ranks);
      return [
        { key: "arc", text: `#${first} → #${last}`, strong: true, tone: last < first ? "success" : last > first ? "warning" : undefined },
        { key: "peak", text: `Peak #${best}`, tone: "success" },
        { key: "low", text: `Low #${worst}`, tone: "warning" },
        { key: "wk", text: `${section.points.length} weeks`, tone: "muted" },
      ];
    }
    case "leaders": {
      const lead = section.groups.slice(0, 3).map((g, i): ReviewSummaryPart => ({
        key: `g${i}`,
        text: `${g.title} ${clip(g.rows[0]?.player.name ?? "", 18)}`.trim(),
        strong: i === 0,
      }));
      const more = section.groups.length - lead.length;
      return more > 0 ? [...lead, { key: "more", text: `+${more} more`, tone: "muted" }] : lead;
    }
    case "tally": {
      const lead = section.groups.slice(0, 3).map((g, i): ReviewSummaryPart => ({
        key: `t${i}`,
        text: `${g.title} ${clip(g.rows[0].name, 18)} ${g.rows[0].count}`,
        strong: i === 0,
      }));
      const more = section.groups.length - lead.length;
      return more > 0 ? [...lead, { key: "more", text: `+${more} more`, tone: "muted" }] : lead;
    }
    case "games": {
      const first = section.rows[0];
      const out: ReviewSummaryPart[] = [{ key: "n", text: `${section.rows.length} ${section.rows.length === 1 ? "game" : "games"}`, strong: true }];
      if (first) out.push({ key: "top", text: `${clip(first.label, 34)} ${first.score}` });
      return out;
    }
  }
}
