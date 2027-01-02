/**
 * Pure formatters for server-computed fields the pages used to drop on the floor (data-surfacing audit 2026-12-04).
 * Every function returns null / [] when its field is missing: nothing here invents a number or a label.
 * Byte-identical web/app twin (`scripts/check_lib_twins.mjs`, IDENTICAL).
 */

export type SurfaceTone = "accent" | "success" | "warning" | "neutral";
export interface SurfaceChip {
  key: string;
  label: string;
  tone: SurfaceTone;
}

const SUFFIXES = new Set(["jr", "jr.", "sr", "sr.", "ii", "iii", "iv", "v"]);

/** "Bijan Robinson" -> "Robinson"; "Marvin Harrison Jr." -> "Harrison". Chips stay short without clipping a name. */
export function shortSurname(name: string | null | undefined): string {
  const raw = (name ?? "").trim();
  // A descriptive phrase ("your injured starter") is not a name: keep it whole.
  if (/^[a-z]/.test(raw)) return raw;
  const parts = raw.split(/\s+/).filter(Boolean);
  while (parts.length > 1 && SUFFIXES.has(parts[parts.length - 1].toLowerCase())) parts.pop();
  return parts.length ? parts[parts.length - 1] : "";
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** "Waivers clear Wed" from the server's ISO hold-end time; null for a missing or unparsable value. */
export function waiverClearLabel(until: string | null | undefined): string | null {
  const raw = text(until);
  if (!raw) return null;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return null;
  return `Waivers clear ${date.toLocaleDateString("en-US", { weekday: "short" })}`;
}

export interface WaiverContextInput {
  position?: string | null;
  handcuff_of?: string | null;
  injury_cover_for?: string | null;
  schedule_note?: string | null;
  fills_need?: boolean | null;
  acquisition?: string | null;
  acquisition_until?: string | null;
}

/**
 * The waiver face row's context chips, in priority order: who he backs up, who he covers, the need he fills, when waivers
 * clear, the schedule note. `existing` is the labels already drawn on the row (the reason chips) so a fact is never said twice.
 */
export function waiverContextChips(player: WaiverContextInput, existing: readonly string[] = []): SurfaceChip[] {
  const out: SurfaceChip[] = [];
  const has = (label: string) => existing.some((e) => e.toLowerCase() === label.toLowerCase());
  const handcuff = shortSurname(player.handcuff_of);
  if (handcuff) out.push({ key: "handcuff", label: `Handcuff: ${handcuff}`, tone: "accent" });
  const cover = shortSurname(player.injury_cover_for);
  if (cover) out.push({ key: "cover", label: `Covers: ${cover}`, tone: "accent" });
  if (player.fills_need === true && !has("Fills need")) {
    const pos = text(player.position);
    out.push({ key: "fills", label: pos ? `Fills ${pos} need` : "Fills a need", tone: "success" });
  }
  const clear = player.acquisition === "on_waivers" ? waiverClearLabel(player.acquisition_until) : null;
  if (clear) out.push({ key: "until", label: clear, tone: "neutral" });
  const schedule = text(player.schedule_note);
  if (schedule) out.push({ key: "schedule", label: schedule, tone: "neutral" });
  return out;
}

/** Split chips into the two the face row shows and the rest the expansion adds. */
export function splitChips<T>(chips: readonly T[], max = 2): { visible: T[]; hidden: T[] } {
  return { visible: chips.slice(0, max), hidden: chips.slice(max) };
}

export interface RosterRoomInput {
  active_limit?: number | null;
  open_spots?: number | null;
  is_full?: boolean | null;
}

/** "2 open spots" / "1 open spot" / "Roster full"; null when the league's roster limit is unknown. */
export function rosterRoomChip(roster: RosterRoomInput | null | undefined): { label: string; tone: "success" | "warning"; full: boolean } | null {
  if (!roster || roster.active_limit == null) return null;
  const open = roster.open_spots;
  if (roster.is_full === true || open === 0) return { label: "Roster full", tone: "warning", full: true };
  if (typeof open === "number" && open > 0) return { label: `${open} open ${open === 1 ? "spot" : "spots"}`, tone: "success", full: false };
  return null;
}

/** "Starts 12% of weeks" from DropPlayer.start_share (a 0-1 share); null when missing. */
export function startShareLabel(share: number | null | undefined): string | null {
  if (typeof share !== "number" || !Number.isFinite(share) || share < 0 || share > 1) return null;
  return `Starts ${Math.round(share * 100)}% of weeks`;
}

/** The lineup points per week a swap is worth (null when the server did not price it). */
export function dropPointsPerWeek(effect: { lineup_points_per_week?: number | null } | null | undefined): number | null {
  const v = effect?.lineup_points_per_week;
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export interface FaabBand {
  low: number;
  high: number;
  /** True when the range was widened because the bid rests on thin market data. */
  widened: boolean;
}

/**
 * The bid range to draw. A "low" `data_confidence` means the server had little real market data behind the bid, so the
 * range is drawn 25% wider each way (never past what is left to spend). High / medium / missing confidence is unchanged.
 */
export function faabBand(faab: { low_bid: number; high_bid: number; remaining?: number | null; data_confidence?: string | null }): FaabBand {
  if (faab.data_confidence !== "low") return { low: faab.low_bid, high: faab.high_bid, widened: false };
  const low = Math.max(0, Math.floor(faab.low_bid * 0.75));
  let high = Math.ceil(faab.high_bid * 1.25);
  if (typeof faab.remaining === "number") high = Math.min(high, Math.max(faab.remaining, faab.high_bid));
  return { low, high: Math.max(high, faab.high_bid), widened: high > faab.high_bid || low < faab.low_bid };
}

/** The expander's one-line hint when the bid is low-confidence; null otherwise. */
export function faabConfidenceHint(faab: { data_confidence?: string | null } | null | undefined): string | null {
  return faab?.data_confidence === "low" ? "Low confidence: little bidding data behind this, so the range is drawn wider." : null;
}

// ---- Matchup honesty -----------------------------------------------------------------------------------------

export interface ImputedCaveat {
  label: string;
  /** The server's plain-words explanation, shown when the chip is tapped. */
  note: string | null;
}

/**
 * "Win % assumes 2 projected starters": the win chance counted starters without projection data at a replacement-level week.
 * Null when the server flagged none (a probability with no caveat stays without one).
 */
export function imputedCaveat(odds: { available?: boolean; imputed_starters?: { my: number; opponent: number } | null; note?: string | null } | null | undefined): ImputedCaveat | null {
  if (!odds || odds.available === false || !odds.imputed_starters) return null;
  const total = (odds.imputed_starters.my || 0) + (odds.imputed_starters.opponent || 0);
  if (!(total > 0)) return null;
  return { label: `Win % assumes ${total} projected ${total === 1 ? "starter" : "starters"}`, note: text(odds.note) || null };
}

/** "QB 1 v 1 · RB 2 v 2" for the position edges, plus how many starters had no usable number; null with no edges. */
export function edgeCountsLine(
  edges: ReadonlyArray<{
    position: string;
    my_count?: number | null;
    opponent_count?: number | null;
    unmodeled?: number | null;
    matched?: boolean | null;
    slot_group?: string | null;
    flex_mix?: ReadonlyArray<{ position: string; my_count: number; opponent_count: number }> | null;
  }> | null | undefined,
): string | null {
  const list = edges ?? [];
  const counted = list.filter((e) => typeof e.my_count === "number" && typeof e.opponent_count === "number");
  const parts = counted.map((e) => `${e.position} ${e.my_count} v ${e.opponent_count}`);
  if (parts.length === 0) return null;
  // Positions started in unequal numbers are compared as one flex block, never as an edge: say so plainly.
  const folded: string[] = [];
  for (const e of counted) {
    if (e.slot_group === "flex") {
      for (const m of e.flex_mix ?? []) if (m.my_count !== m.opponent_count) folded.push(`${m.position} ${m.my_count} v ${m.opponent_count}`);
    } else if (e.matched === false) {
      folded.push(`${e.position} ${e.my_count} v ${e.opponent_count}`);
    }
  }
  const note = folded.length ? ` · Compared as flex: ${folded.join(", ")}` : "";
  const unmodeled = list.reduce((sum, e) => sum + (typeof e.unmodeled === "number" ? e.unmodeled : 0), 0);
  const tail = unmodeled > 0 ? ` · ${unmodeled} ${unmodeled === 1 ? "starter has" : "starters have"} no projection and ${unmodeled === 1 ? "adds" : "add"} nothing` : "";
  return `Starters compared: ${parts.join(" · ")}${note}${tail}`;
}

/** What each lineup was ranked on ("weekly projection"); one phrase when both sides match, both when they differ; null with no label. */
export function lineupBasisLine(mine: { lineup_basis_label?: string | null } | null | undefined, opponent: { lineup_basis_label?: string | null } | null | undefined): string | null {
  const a = text(mine?.lineup_basis_label);
  const b = text(opponent?.lineup_basis_label);
  if (a && b) return a === b ? `Lineups ranked on: ${a}` : `Lineups ranked on: you ${a}, opponent ${b}`;
  return a || b ? `Lineup ranked on: ${a || b}` : null;
}

export interface WeatherNote {
  reason: string;
  /** Projection points the forecast cost (now minus before); null when either number is missing or equal. */
  delta: number | null;
}

/** The weather reason on a player row, with the points it moved when both projections are known. Null unless the adjustment was applied. */
export function weatherNote(
  weather: { applied?: boolean | null; reason?: string | null; points_before?: number | null } | null | undefined,
  pointsNow?: number | null,
): WeatherNote | null {
  const reason = text(weather?.reason);
  if (!weather || weather.applied === false || !reason) return null;
  const before = weather.points_before;
  const delta = typeof before === "number" && typeof pointsNow === "number" && Number.isFinite(before) && Number.isFinite(pointsNow) && before !== pointsNow ? Math.round((pointsNow - before) * 10) / 10 : null;
  return { reason, delta };
}

// ---- Trade Finder / Build an offer ---------------------------------------------------------------------------

/** "Checked 11 partners"; null when the search did not report a count. */
export function partnersCheckedLabel(count: number | null | undefined): string | null {
  if (typeof count !== "number" || !Number.isFinite(count) || count <= 0) return null;
  const n = Math.round(count);
  return `Checked ${n} ${n === 1 ? "partner" : "partners"}`;
}

export interface OfferGainLines {
  /** What the offer does for you (the server's reason) and the lineup points it is worth; either may be missing. */
  you: { text: string | null; points: number | null } | null;
  /** What it does for the other team. */
  they: { text: string | null } | null;
}

/**
 * The two sides of a built offer: your gain and theirs. The server's `you_gain` / `they_gain` are plain-words reasons, so they are
 * shown as words (never turned into a made-up number); the only number is `lineup_points`, which belongs to your side. A line the
 * offer's own `why` list already says is dropped, so nothing is repeated.
 */
export function offerGainLines(offer: { you_gain?: string | null; they_gain?: string | null; lineup_points?: number | null; why?: readonly string[] | null }): OfferGainLines {
  const why = new Set((offer.why ?? []).map((line) => line.trim()));
  const clean = (value: string | null | undefined) => {
    const t = text(value);
    return t && !why.has(t) ? t : null;
  };
  const points = typeof offer.lineup_points === "number" && Number.isFinite(offer.lineup_points) ? offer.lineup_points : null;
  const youText = clean(offer.you_gain);
  const theyText = clean(offer.they_gain);
  return {
    you: youText || points != null ? { text: youText, points } : null,
    they: theyText ? { text: theyText } : null,
  };
}

/**
 * The number under an offer's title: the server's own `value_delta` (the Analyzer's read, the same number its price note is worded from),
 * so the title and "You'd pay about 100 more" can never disagree. Only an older response without it falls back to the two side totals.
 */
export function offerNet(offer: { value_delta?: number | null; receive_value: number; send_value: number }): number {
  return typeof offer.value_delta === "number" && Number.isFinite(offer.value_delta) ? offer.value_delta : offer.receive_value - offer.send_value;
}

/**
 * The offer's reasons without what the card already shows: the lineup-points line (the gain split says "+8.0 pts") and the "You send
 * 3,800 in value and get 3,900 back" line (both side totals are on the card), so each fact is stated once.
 */
export function offerWhyLines(offer: { lineup_points?: number | null; why?: readonly string[] | null }): string[] {
  const pointsShown = typeof offer.lineup_points === "number" && Number.isFinite(offer.lineup_points) && Math.abs(offer.lineup_points) >= 1;
  return (offer.why ?? []).filter((line) => {
    const t = line.trim();
    if (pointsShown && /^This (adds|costs) about \d+ lineup points\b/.test(t)) return false;
    return !/^You send [\d,]+ in value and get [\d,]+ back\.?$/.test(t);
  });
}

// ---- GM Plan header / Today ----------------------------------------------------------------------------------

/**
 * The GM Plan header's phase chip ("Trade Deadline Approaching") and, only when the page has no declared stance of its own to
 * show, the plan's stance label. The plan's `team_stance` IS the declared stance, so once the "Stance" tile is on screen a
 * second chip would say it twice.
 */
export function planPhaseChips(input: { phaseLabel?: string | null; stanceLabel?: string | null; stanceTileShown: boolean }): SurfaceChip[] {
  const out: SurfaceChip[] = [];
  const phase = text(input.phaseLabel);
  if (phase) out.push({ key: "phase", label: phase, tone: "accent" });
  const stance = text(input.stanceLabel);
  if (stance && !input.stanceTileShown) out.push({ key: "stance", label: `Stance: ${stance}`, tone: "neutral" });
  return out;
}

/** Today's one-line reason nothing needs you, shown only when every tile is quiet and the server gave a reason. */
export function quietReasonLine(reason: string | null | undefined, allQuiet: boolean): string | null {
  const t = text(reason);
  // A reason code ("empty_roster") is never a sentence: an older server sent one here, so it is dropped, not shown.
  if (/^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/.test(t)) return null;
  return allQuiet && t ? t : null;
}

// ---- Portfolio -----------------------------------------------------------------------------------------------

/** "Roster value #3" / "Roster value T3" (the league's value-based roster rank, tied or not); null with no rank. */
export function rosterValueRankLabel(rank: number | null | undefined, tied?: boolean | null): string | null {
  if (typeof rank !== "number" || !Number.isFinite(rank) || rank <= 0) return null;
  return `Roster value ${tied ? "T" : "#"}${Math.round(rank)}`;
}

/** The dynasty value across every league, with thousands separators ("48,200"); null when missing or zero. */
export function exposureTotalValue(total: number | null | undefined): string | null {
  if (typeof total !== "number" || !Number.isFinite(total) || total <= 0) return null;
  return Math.round(total).toLocaleString("en-US");
}

// ---- Roundup -------------------------------------------------------------------------------------------------

/** "62%" from RoundupSeasonTally.foreseeable_share (a 0-1 share); null when missing or out of range. */
export function foreseeableShareLabel(share: number | null | undefined): string | null {
  if (typeof share !== "number" || !Number.isFinite(share) || share < 0 || share > 1) return null;
  return `${Math.round(share * 100)}%`;
}

export interface RoundupHero {
  /** "62%" */
  share: string;
  /** Average points left on the bench per week, as a negative number for a Delta (a loss); null when not reported. */
  avgLostPerWeek: number | null;
  /** "6 weeks · 49.8 pts left on the bench" */
  caption: string;
}

/**
 * The season bench-regret hero: how much of the points you left on the bench were foreseeable. Null unless the server gave a valid
 * share AND points were actually left (a season with nothing lost has no share worth a hero; the summary sentence says so).
 */
export function roundupHero(season: { foreseeable_share?: number | null; total_left_on_bench?: number | null; avg_left_on_bench?: number | null; weeks_reviewed?: number | null } | null | undefined): RoundupHero | null {
  const share = foreseeableShareLabel(season?.foreseeable_share);
  const total = season?.total_left_on_bench;
  if (!season || !share || typeof total !== "number" || !(total > 0)) return null;
  const avg = typeof season.avg_left_on_bench === "number" && Number.isFinite(season.avg_left_on_bench) && season.avg_left_on_bench > 0 ? -season.avg_left_on_bench : null;
  const weeks = typeof season.weeks_reviewed === "number" && season.weeks_reviewed > 0 ? season.weeks_reviewed : null;
  const caption = [weeks ? `${weeks} ${weeks === 1 ? "week" : "weeks"}` : null, `${(Math.round(total * 10) / 10).toFixed(1)} pts left on the bench`].filter(Boolean).join(" · ");
  return { share, avgLostPerWeek: avg, caption };
}

// ---- Usage: "Why this flag" ----------------------------------------------------------------------------------

export interface UsageWhyRow {
  key: string;
  label: string;
  /** "Last 4 61% vs season 48% · 6 games · season total 214" */
  text: string;
}

export interface UsageWhy {
  flagKey: string;
  rows: UsageWhyRow[];
  /** "Based on 6 games" when the profile reports it. */
  sample: string | null;
}

type UsageMetricLike = {
  key: string;
  label: string;
  unit?: string;
  season?: number | null;
  last4?: number | null;
  games_with_data?: number | null;
  percentile_note?: string | null;
  season_total?: number | null;
  last4_total?: number | null;
};

function usageValue(value: number | null | undefined, unit: string | undefined): string | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return unit === "pct" ? `${Math.round(value * 100)}%` : (Math.round(value * 10) / 10).toString();
}

/**
 * The numbers behind each role flag: for every metric the flag names in `evidence_metrics`, last-4 vs season, the games of data,
 * the raw totals and the percentile caveat. A flag whose evidence names no metric on the profile gets no entry (nothing to show).
 */
export function usageWhy(profile: { metrics?: readonly UsageMetricLike[] | null; flags?: ReadonlyArray<{ key: string; evidence_metrics?: readonly string[] | null }> | null; games_played?: number | null } | null | undefined): UsageWhy[] {
  if (!profile) return [];
  const metrics = new Map((profile.metrics ?? []).map((m) => [m.key, m] as const));
  const games = typeof profile.games_played === "number" && profile.games_played > 0 ? profile.games_played : null;
  const out: UsageWhy[] = [];
  for (const flag of profile.flags ?? []) {
    const rows: UsageWhyRow[] = [];
    for (const key of flag.evidence_metrics ?? []) {
      const m = metrics.get(key);
      if (!m) continue;
      const last4 = usageValue(m.last4, m.unit);
      const season = usageValue(m.season, m.unit);
      const parts: string[] = [];
      if (last4 && season) parts.push(`Last 4 ${last4} vs season ${season}`);
      else if (season) parts.push(`Season ${season}`);
      else if (last4) parts.push(`Last 4 ${last4}`);
      if (typeof m.games_with_data === "number" && m.games_with_data > 0) parts.push(`${m.games_with_data} ${m.games_with_data === 1 ? "game" : "games"} of data`);
      const total = usageValue(m.season_total, "count");
      const total4 = usageValue(m.last4_total, "count");
      if (total) parts.push(`season total ${total}${total4 ? `, last 4 ${total4}` : ""}`);
      const note = text(m.percentile_note);
      if (note) parts.push(note);
      if (parts.length > 0) rows.push({ key, label: m.label, text: parts.join(" · ") });
    }
    if (rows.length > 0) out.push({ flagKey: flag.key, rows, sample: games ? `Based on ${games} ${games === 1 ? "game" : "games"}` : null });
  }
  return out;
}

// ---- Matchup, trending and injury-gap chips (waiver board, polish batch 2026-12-12) --------------------------------------------------------

/** "vs CIN · soft D" / "@ DAL · tough D": the opponent, home or away, and the defense's real points-allowed tier. Null with no opponent. Never red. */
export function matchupChip(opponent: string | null | undefined, tier: "tough" | "average" | "weak" | null | undefined, isHome: boolean | null | undefined): SurfaceChip | null {
  const opp = text(opponent);
  if (!opp) return null;
  const side = isHome === false ? "@" : "vs";
  const word = tier === "weak" ? "soft D" : tier === "tough" ? "tough D" : tier === "average" ? "avg D" : "";
  return { key: "matchup", label: word ? `${side} ${opp} · ${word}` : `${side} ${opp}`, tone: tier === "weak" ? "success" : tier === "tough" ? "warning" : "neutral" };
}

/** "↑ 1,240 adds": Sleeper's cross-league 24h add count. Null with no positive count. */
export function trendingAddsChip(count: number | null | undefined): SurfaceChip | null {
  if (typeof count !== "number" || !Number.isFinite(count) || count <= 0) return null;
  return { key: "trending", label: `\u2191 ${Math.round(count).toLocaleString("en-US")} adds`, tone: "accent" };
}

export interface WaiverBoardChipInput {
  sleeper_trending_add_count?: number | null;
  opponent_is_home?: boolean | null;
  injury_replacement_note?: string | null;
  evidence?: { opponent?: string | null; opponent_defense_tier?: "tough" | "average" | "weak" | null } | null;
}

/** The board card's data chips in order: trending adds, the matchup, the injury gap (its note shows in the expansion). */
export function waiverBoardChips(item: WaiverBoardChipInput): SurfaceChip[] {
  const out: SurfaceChip[] = [];
  const trending = trendingAddsChip(item.sleeper_trending_add_count);
  if (trending) out.push(trending);
  const matchup = matchupChip(item.evidence?.opponent, item.evidence?.opponent_defense_tier, item.opponent_is_home);
  if (matchup) out.push(matchup);
  if (text(item.injury_replacement_note)) out.push({ key: "injury_gap", label: "Injury gap", tone: "warning" });
  return out;
}

/** The injury-gap note (shown when the chip is opened); null when there is none. */
export function injuryGapNote(item: Pick<WaiverBoardChipInput, "injury_replacement_note">): string | null {
  return text(item.injury_replacement_note) || null;
}

/**
 * A position rank as a plain label ("WR45"). Deliberately NOT graded or coloured: a steady 10-ppg WR45 is a fine starter, so
 * colouring the rank by band misled. Null with no real rank, so nothing is invented.
 */
export function positionRankLabel(position: string | null | undefined, rank: number | null | undefined): string | null {
  if (typeof rank !== "number" || !Number.isFinite(rank) || rank <= 0) return null;
  const pos = text(position).toUpperCase();
  return pos ? `${pos}${Math.round(rank)}` : null;
}

export type LineupRoleKey = "starter" | "flex" | "depth";
export interface LineupRole {
  key: LineupRoleKey;
  label: "Starter" | "Flex" | "Depth";
  /** The existing tone names: Starter = success, Flex = accent, Depth = muted (neutral). */
  tone: "success" | "accent" | "muted";
}

const FLEX_SLOTS = new Set(["FLEX", "SUPER_FLEX", "SUPERFLEX", "REC_FLEX", "WRRB_FLEX", "WRT_FLEX", "IDP_FLEX"]);

/**
 * His role in the user's lineup model (the suggested lineup /my-team already returns): in a FLEX-type slot = Flex, in any
 * other starting slot = Starter, benched = Depth. IR and taxi players have no lineup role (null), as does a row with no slot data.
 */
export function lineupRole(row: { slot?: string | null; suggested_starter?: boolean | null; roster_slot?: string | null } | null | undefined): LineupRole | null {
  if (!row || row.suggested_starter == null) return null;
  if (row.roster_slot === "ir" || row.roster_slot === "taxi") return null;
  if (!row.suggested_starter) return { key: "depth", label: "Depth", tone: "muted" };
  const slot = text(row.slot).toUpperCase();
  if (!slot || slot === "BENCH") return null;
  return FLEX_SLOTS.has(slot) ? { key: "flex", label: "Flex", tone: "accent" } : { key: "starter", label: "Starter", tone: "success" };
}

/** "10.4 ppg" from a season points-per-game figure; null when missing or no games played (0 is not a real average). */
export function ppgLabel(ppg: number | null | undefined): string | null {
  return typeof ppg === "number" && Number.isFinite(ppg) && ppg > 0 ? `${ppg.toFixed(1)} ppg` : null;
}
