/**
 * My Team's compact page model (docs/ui-patterns.md, "My Team"). Pure and import-free; byte-identical twin of
 * mobile/src/lib/myTeamCompact.ts. Turns the roster and the room statuses into the four small things the page draws:
 * the position-strength tiles (one per QB/RB/WR/TE, a bar, a face stack and an amber/green status chip, never a red
 * one), the lineup face grid (slot badge, projection, amber ring for a locked/hurt starter), the Bench / IR / Taxi
 * summary rows (face stack + value chip) and the one-line "where your value sits" split.
 */

export type TileTone = "success" | "warning" | "information";

export interface FacePlayer {
  player_id: string;
  name: string | null;
  position: string | null;
  team?: string | null;
  tier?: string | null;
  score?: number | null;
}

export interface StrengthRowInput {
  position: string;
  status: string;
  tone: "success" | "warning" | "danger" | "information";
  body: string;
}

export interface StrengthTile {
  position: string;
  /** Short chip text: "Strength", "Thin", "Upgrade", "Covered". */
  status: string;
  tone: TileTone;
  /** 1-4 filled bar segments. */
  level: number;
  /** The room's best players by value (at most `TILE_FACES`). */
  faces: FacePlayer[];
  /** Players in the room beyond the faces shown. */
  extra: number;
  /** The full room sentence, shown when the tile opens. */
  body: string;
}

export const TILE_FACES = 2;
export const STACK_FACES = 5;
const TILE_POSITIONS = ["QB", "RB", "WR", "TE"];
const TILE_LEVEL: Record<TileTone, number> = { success: 4, information: 3, warning: 2 };
const SHORT_STATUS: Record<string, string> = { "Upgrade opportunity": "Upgrade", "Injury pressure": "Injuries", "Future risk": "Future risk" };

/** Red is banned for a room verdict: a "danger" analysis tone draws amber. */
export function tileTone(tone: StrengthRowInput["tone"]): TileTone {
  return tone === "danger" ? "warning" : tone;
}

function byScoreDesc(a: FacePlayer, b: FacePlayer): number {
  return (b.score ?? 0) - (a.score ?? 0);
}

/** One tile per QB/RB/WR/TE room that has a status, in that order; the faces are that room's best players. */
export function buildStrengthTiles(rows: ReadonlyArray<StrengthRowInput>, roster: ReadonlyArray<FacePlayer>): StrengthTile[] {
  const tiles: StrengthTile[] = [];
  for (const position of TILE_POSITIONS) {
    const row = rows.find((r) => r.position === position);
    if (!row) continue;
    const players = roster.filter((p) => (p.position ?? "").toUpperCase() === position).sort(byScoreDesc);
    const tone = tileTone(row.tone);
    tiles.push({
      position,
      status: SHORT_STATUS[row.status] ?? row.status,
      tone,
      level: TILE_LEVEL[tone],
      faces: players.slice(0, TILE_FACES),
      extra: Math.max(0, players.length - TILE_FACES),
      body: row.body,
    });
  }
  return tiles;
}

export interface LineupFace {
  player: FacePlayer;
  /** Slot badge: "QB", "FLEX", "SF". */
  slot: string;
  surname: string;
  /** Weekly projection (one decimal) when that is the basis, else the value; "" when neither is known. */
  figure: string;
  /** Amber ring + caption: "Left game", "Out", "Bye"; null when the starter is fine. */
  flag: string | null;
}

export interface LineupFaceInput extends FacePlayer {
  slot: string | null;
  lineup_points?: number | null;
  lineup_points_basis?: "projection" | "value_estimate" | "value" | null;
  injury_label?: string | null;
  injury_status?: string | null;
  ruled_out?: boolean | null;
  on_bye?: boolean | null;
  start_ineligible_reason?: string | null;
  game_started?: boolean | null;
  game_locked?: boolean | null;
  lineup_issue?: boolean | null;
  left_game?: boolean | null;
}

export function slotBadge(slot: string | null | undefined, position: string | null | undefined): string {
  if (!slot || slot === "BENCH") return position ?? "";
  if (slot === "IDP_FLEX") return "IDP";
  if (slot === "SUPER_FLEX") return "SF";
  return slot.replace("_", " ");
}

function lastName(name: string | null): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  const suffix = /^(jr\.?|sr\.?|ii|iii|iv|v)$/i;
  const last = parts[parts.length - 1];
  return suffix.test(last) && parts.length > 2 ? `${parts[parts.length - 2]} ${last}` : parts.length === 1 || suffix.test(last) ? parts[0] : last;
}

/** Doubtful counts as a hole like Out (same rule as lib/lineupLock.ts isDoubtful; this file stays import-free). */
const isDoubtful = (p: { injury_status?: string | null; injury_label?: string | null }): boolean =>
  [p.injury_status, p.injury_label].some((v) => (v ?? "").trim().toLowerCase() === "doubtful");

/** A starter's flag: locked + hurt is information ("Left game"), an unfixed Out/bye is "Out"/"Bye"; both amber. */
export function lineupFlag(p: LineupFaceInput): string | null {
  const locked = !(p.on_bye || p.start_ineligible_reason === "Bye") && (p.game_started === true || p.game_locked === true);
  const left = typeof p.left_game === "boolean" ? p.left_game : locked && Boolean(p.ruled_out || (p.injury_label && p.injury_label.trim()));
  if (left) return "Left game";
  const fixable = new Set(["Bye", "Out", "IR", "PUP", "Suspended"]);
  const issue = typeof p.lineup_issue === "boolean" ? p.lineup_issue : !locked && Boolean(p.ruled_out || isDoubtful(p) || p.on_bye || (p.start_ineligible_reason && fixable.has(p.start_ineligible_reason)));
  if (!issue) return null;
  if (p.on_bye || p.start_ineligible_reason === "Bye") return "Bye";
  if (p.start_ineligible_reason && p.start_ineligible_reason !== "Out") return p.start_ineligible_reason;
  return !p.ruled_out && isDoubtful(p) ? "Doubtful" : "Out";
}

export function buildLineupFaces(starters: ReadonlyArray<LineupFaceInput>): LineupFace[] {
  return starters.map((p) => {
    const projected = p.lineup_points_basis === "projection" && p.lineup_points != null;
    const figure = projected ? (p.lineup_points as number).toFixed(1) : p.score ? Math.round(p.score).toLocaleString() : "";
    return { player: p, slot: slotBadge(p.slot, p.position), surname: lastName(p.name), figure, flag: lineupFlag(p) };
  });
}

/** Lineup health chip text: "All set" or "2 to fix" (holes = open slots + fixable starters). */
export function lineupHealth(openSlots: number, fixable: number): { label: string; tone: "success" | "warning" } {
  const holes = openSlots + fixable;
  return holes > 0 ? { label: `${holes} to fix`, tone: "warning" } : { label: "All set", tone: "success" };
}

export interface GroupSummary {
  key: string;
  label: string;
  count: number;
  value: number;
  faces: FacePlayer[];
  extra: number;
}

/** A Bench / IR / Taxi row: count, total value and the first faces (best value first). */
export function summarizeGroup(key: string, label: string, players: ReadonlyArray<FacePlayer>): GroupSummary {
  const sorted = [...players].sort(byScoreDesc);
  return {
    key,
    label,
    count: players.length,
    value: players.reduce((sum, p) => sum + (p.score ?? 0), 0),
    faces: sorted.slice(0, STACK_FACES),
    extra: Math.max(0, players.length - STACK_FACES),
  };
}

/** "Starters 42% · Bench 44% · IR 10% · Taxi 4%". */
export function valueSplitLine(segments: ReadonlyArray<{ label: string; percent: number }>): string {
  return segments.map((s) => `${s.label} ${s.percent}%`).join(" · ");
}

export interface RankBar {
  key: string;
  label: string;
  value: string;
  /** 0..1, higher is better; null draws an empty track. */
  fill: number | null;
  /** Which board explains it (an InsightKey in lib/insightLinks.ts). */
  insight?: "record" | "power" | "franchise" | "draft_capital" | "starter" | "bench";
}

/** The primary action label for the biggest need: "Find a QB" (an "A" before a vowel sound, "an RB"). */
export function needActionLabel(position: string | null | undefined): string | null {
  if (!position) return null;
  const pos = position.toUpperCase();
  return `Find ${/^[AEFHILMNORSX]/.test(pos) ? "an" : "a"} ${pos}`;
}
