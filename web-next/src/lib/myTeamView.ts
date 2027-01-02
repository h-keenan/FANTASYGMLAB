import { shortPlayerName } from "./playerNameDisplay.ts";
import { ordinalRank } from "./statusHeader.ts";

/**
 * Shared copy and view logic for the My Team screen (compact title row with the Roster / Needs switch, one team hero with the
 * biggest need, Starters and Bench as photo rows). Byte-identical twin on web and mobile (scripts/check_lib_twins.mjs).
 * Sentence case, middle dots, never an em-dash. Colour rule: a strong room is green, a thin room or a status to check is amber,
 * a plain room is neutral grey, the overall number is plain white. The one red thing is the injury chip on a roster row
 * (coridian_, 2026-12-18: injuries red, Questionable yellow), which shows the player's real status. Every figure comes from data the
 * screen already loads (team ranking, roster rows, needs summary); a field that is missing is left out, never invented.
 */

export const MY_TEAM_COPY = {
  title: "My team",
  roster: "Roster",
  needs: "Needs",
  yourTeam: "Your team",
  record: "Record",
  rank: "Rank",
  avgAge: "Avg age",
  biggestNeed: "Biggest need",
  offseasonTarget: "Offseason target",
  starters: "Starters",
  bench: "Bench",
  checkStatus: "Check status",
  overall: "Overall",
  value: "value",
} as const;

export type MyTeamTab = "roster" | "needs";

/** How many starters show before the "See all" row expands the rest. */
export const STARTERS_SHOWN = 3;
/** How many bench players show before the "See all" row expands the rest. */
export const BENCH_SHOWN = 3;

export interface TeamRankingLike {
  /** The team's roster id (its fixed seat): the generated crest takes its colour from it. */
  roster_id?: string | null;
  team_name?: string | null;
  avatar_url?: string | null;
  wins?: number | null;
  losses?: number | null;
  ties?: number | null;
  power_rank?: number | null;
  power_rank_tied?: boolean | null;
  average_age?: number | null;
  archetype_label?: string | null;
  strategy_label?: string | null;
}

export interface RosterPlayerLike {
  player_id: string;
  name: string | null;
  position: string | null;
  team: string | null;
  age?: number | null;
  tier?: string | null;
  slot?: string | null;
  injury_label?: string | null;
  ruled_out?: boolean;
  on_bye?: boolean;
  start_ineligible_reason?: string | null;
  opportunity_label?: string | null;
  overall_rating?: number | null;
  /** Model value; shown only where no overall rating exists (IDP). */
  score?: number | null;
  /** PPR points in the last completed week (desk roster API); null/absent on bye, not played, week 1. */
  last_week_points?: number | null;
}

export interface HeroTile {
  key: "record" | "rank" | "age";
  value: string;
  label: string;
}

export interface MyTeamHeroView {
  kicker: string | null;
  title: string;
  tag: { label: string; tone: "accent" } | null;
  tiles: HeroTile[];
}

/** "7-6" or "7-6-1"; null when the team has no record yet. */
export function recordLabel(r: TeamRankingLike | null | undefined): string | null {
  if (!r || r.wins == null || r.losses == null) return null;
  return `${r.wins}-${r.losses}${r.ties ? `-${r.ties}` : ""}`;
}

/** Average age of the rostered players that have an age, one decimal; null when none do. */
export function rosterAverageAge(players: readonly { age?: number | null }[]): number | null {
  const ages = players.map((p) => p.age).filter((a): a is number => typeof a === "number" && Number.isFinite(a) && a > 0);
  if (ages.length === 0) return null;
  return ages.reduce((sum, a) => sum + a, 0) / ages.length;
}

/** The hero: team name, an outlook tag (the model's own archetype or strategy label), and up to three stat tiles. */
export function myTeamHeroView(input: { ranking: TeamRankingLike | null | undefined; leagueSize: number; roster: readonly { age?: number | null }[] }): MyTeamHeroView {
  const { ranking, leagueSize, roster } = input;
  const name = ranking?.team_name?.trim() || null;
  const tiles: HeroTile[] = [];
  const record = recordLabel(ranking);
  if (record) tiles.push({ key: "record", value: record, label: MY_TEAM_COPY.record });
  if (ranking?.power_rank != null && ranking.power_rank > 0) {
    const ordinal = ordinalRank(ranking.power_rank);
    tiles.push({
      key: "rank",
      value: ranking.power_rank_tied ? `T-${ordinal}` : ordinal,
      label: leagueSize > 0 ? `of ${leagueSize} teams` : MY_TEAM_COPY.rank,
    });
  }
  const age = ranking?.average_age ?? rosterAverageAge(roster);
  if (age != null) tiles.push({ key: "age", value: age.toFixed(1), label: MY_TEAM_COPY.avgAge });
  const outlook = ranking?.archetype_label?.trim() || ranking?.strategy_label?.trim() || null;
  return {
    kicker: name ? MY_TEAM_COPY.yourTeam : null,
    title: name ?? MY_TEAM_COPY.yourTeam,
    tag: outlook ? { label: outlook, tone: "accent" } : null,
    tiles,
  };
}

export interface StrengthChipInput {
  position: string;
  status: string;
  tone: "success" | "warning" | "information";
}

export interface StrengthChip {
  key: string;
  label: string;
  tone: "positive" | "caution" | "neutral";
}

/** "QB strong" style chips: green for a strong room, amber for a thin one, neutral for the rest. */
export function strengthChips(tiles: readonly StrengthChipInput[]): StrengthChip[] {
  return tiles.map((t) => ({
    key: t.position,
    label: `${t.position} ${t.status.toLowerCase()}`,
    tone: t.tone === "success" ? "positive" : t.tone === "warning" ? "caution" : "neutral",
  }));
}

/** The server's framing of the headline: "offseason" when a rebuilding team has too few weeks left for a patch to matter. */
export type NeedFraming = "current" | "offseason";

/** The biggest-need row: "Biggest need: RB" (or "Offseason target: TE") with the server's one-line reason under it; null without a named need. */
export function biggestNeedView(need: { value: string; note: string; framing?: NeedFraming | null } | null | undefined, position: string | null): { title: string; note: string | null } | null {
  if (!need) return null;
  const subject = position || need.value;
  if (!subject) return null;
  const lead = need.framing === "offseason" ? MY_TEAM_COPY.offseasonTarget : MY_TEAM_COPY.biggestNeed;
  return { title: `${lead}: ${subject}`, note: need.note?.trim() || null };
}

/** Whether the headline is a look-ahead, so the hero button opens trade ideas instead of the waiver board. */
export function isOffseasonNeed(need: { framing?: NeedFraming | null } | null | undefined): boolean {
  return need?.framing === "offseason";
}

/** The primary hero button when the team has a named need: "Find RB help" (goes to the waivers board). */
export function findHelpLabel(position: string): string {
  return `Find ${position} help`;
}

/** The hero button without a named need: "See trade ideas for RB". */
export function tradeIdeasLabel(position: string | null): string {
  return position ? `See trade ideas for ${position}` : "See trade ideas";
}

/** Where the My Team hero button goes. "grade" is the Trade Analyzer, the one trades page an imported league can open. */
export type HeroStep = "waivers" | "trade-ideas" | "grade";

/**
 * The ONE hero button. With a named need it finds help on the waivers board; without one, or on a look-ahead headline
 * (rebuilding, few weeks left), it opens trade ideas. A page the league cannot open is never offered: an imported league
 * (no Waivers, no Trade Ideas) gets "Grade a trade" instead.
 */
export function heroPrimaryAction(input: {
  lookAhead: boolean;
  needPosition: string | null;
  hasNeed: boolean;
  waiversOpen: boolean;
  tradeIdeasOpen: boolean;
  gradeOpen: boolean;
}): { step: HeroStep; label: string } | null {
  const { lookAhead, needPosition, hasNeed, waiversOpen, tradeIdeasOpen, gradeOpen } = input;
  const wantsWaivers = Boolean(needPosition) && hasNeed && !lookAhead;
  if (wantsWaivers && waiversOpen && needPosition) return { step: "waivers", label: findHelpLabel(needPosition) };
  if (tradeIdeasOpen) return { step: "trade-ideas", label: tradeIdeasLabel(lookAhead && needPosition ? needPosition : null) };
  if (gradeOpen) return { step: "grade", label: "Grade a trade" };
  return null;
}

const STATUS_WORDS: Record<string, string> = {
  Q: "Questionable",
  D: "Doubtful",
  O: "Out",
  OUT: "Out",
  IR: "Injured reserve",
  PUP: "PUP list",
  SUS: "Suspended",
};

/** The real-status chip on a roster row: same fields the shared InjuryChip draws (red "danger", yellow "warning"). */
export interface RosterInjuryChip {
  text: string;
  tone: "danger" | "warning";
  ariaLabel: string;
  pulse: false;
}

const FINAL_STATUS: Record<string, string> = {
  ir: "IR",
  "injured reserve": "IR",
  pup: "PUP",
  "pup list": "PUP",
  "physically unable to perform": "PUP",
  sus: "Suspended",
  suspended: "Suspended",
};

const LIVE_STATUS: Record<string, string> = {
  o: "Out",
  out: "Out",
  d: "Doubtful",
  doubtful: "Doubtful",
  q: "Questionable",
  questionable: "Questionable",
};

/**
 * The status a roster row shows as its chip. A final status (IR, Out, PUP, Suspended, ruled out) is red, Doubtful is red,
 * Questionable is yellow. null for a label we do not recognise, which keeps the amber "Check status" tag.
 */
export function rosterInjuryChip(injuryLabel: string | null | undefined, ruledOut?: boolean): RosterInjuryChip | null {
  const key = (injuryLabel ?? "").trim().toLowerCase();
  const text = FINAL_STATUS[key] ?? (ruledOut ? "Out" : LIVE_STATUS[key]);
  if (!text) return null;
  const tone = text === "Questionable" ? "warning" : "danger";
  return { text, tone, ariaLabel: `Injury: ${text}`, pulse: false };
}

export interface RosterRowView {
  playerId: string;
  title: string;
  sub: string;
  trailingValue: string | null;
  trailingLabel: string | null;
  /** Quiet muted line under the trailing number ("21.4 last wk"); null when the value is missing. */
  trailingNote: string | null;
  trailingTag: { label: string; tone: "caution" } | null;
  /** The real status (IR, Out, Questionable ...) as the injury chip; when set, trailingTag is null. */
  trailingInjury: RosterInjuryChip | null;
}

/** "21.4 last wk" from last completed week's points; null when missing (bye, not played, week 1). */
export function lastWeekNote(points: number | null | undefined): string | null {
  return typeof points === "number" && Number.isFinite(points) ? `${points.toFixed(1)} last wk` : null;
}

/** One roster row: "J. Surname", "POS · TM · note", then the plain overall number, or the real status as the injury chip (amber "Check status" only for a status we cannot read). */
export function rosterRowView(p: RosterPlayerLike, opts: { keeper?: boolean; valueFallback?: boolean } = {}): RosterRowView {
  const injury = (p.injury_label ?? "").trim();
  const isDefense = (p.position ?? "").toUpperCase() === "DEF";
  const slot = (p.slot ?? "").toUpperCase();
  const bye = Boolean(p.on_bye) || p.start_ineligible_reason === "Bye";
  const note = injury
    ? (STATUS_WORDS[injury.toUpperCase()] ?? injury)
    : bye
      ? "Bye week"
      : opts.keeper
        ? "Keeper"
        : slot === "FLEX" || slot === "SUPER_FLEX" || slot === "SUPERFLEX"
          ? "Flex"
          : (p.opportunity_label ?? "").trim() || null;
  const sub = [p.position, p.team, note].filter((part): part is string => Boolean(part)).join(" · ");
  const flagged = Boolean(injury) || Boolean(p.ruled_out);
  const chip = flagged ? rosterInjuryChip(injury, p.ruled_out) : null;
  const overall = isDefense ? null : p.overall_rating;
  const modelValue = opts.valueFallback && overall == null && typeof p.score === "number" && p.score > 0 ? Math.round(p.score).toLocaleString("en-US") : null;
  return {
    playerId: p.player_id,
    title: shortPlayerName(p.name || "Player"),
    sub,
    trailingValue: flagged ? null : overall != null ? String(Math.round(overall)) : modelValue,
    trailingLabel: flagged ? null : overall != null ? MY_TEAM_COPY.overall : modelValue ? MY_TEAM_COPY.value : null,
    trailingNote: lastWeekNote(p.last_week_points),
    trailingInjury: chip,
    trailingTag: flagged && !chip ? { label: MY_TEAM_COPY.checkStatus, tone: "caution" } : null,
  };
}

/** Section header count while a list is collapsed: "top 3 of 10"; null when nothing is hidden. */
export function topCountLabel(total: number, shown: number): string | null {
  return total > shown ? `top ${shown} of ${total}` : null;
}

/** The expand row: "See all 10 starters" / "See all 18 bench players" while closed, "Show fewer" once open; null when nothing is hidden. */
export function seeAllLabel(noun: "starters" | "bench players", total: number, shown: number, open: boolean): string | null {
  if (total <= shown) return null;
  return open ? "Show fewer" : `See all ${total} ${noun}`;
}

/** "2 players" / "1 player". */
export function playersCountLabel(count: number): string {
  return `${count} ${count === 1 ? "player" : "players"}`;
}
