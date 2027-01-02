/**
 * The Matchup page as templates (docs/ui-patterns.md "Module templates"): the pure model that turns the matchup read
 * into one Hero (win odds + score) and the collapsed summaries of its CompactModules (Insights, Teams & values,
 * Lineup comparison, Suggested moves). Import-light, byte-identical twin of mobile/src/lib/matchupModules.ts.
 */
import type { CompactPart, CompactTone } from "./compactModule";
import { bandSimTone, percentBand, percentWord } from "./verdictTone.ts";
import { scoreCardView, type ScoreCardView } from "./scoreCard.ts";

export interface MatchupEdgeInput {
  position: string;
  edge: number;
}

export interface MatchupHeroInput {
  week: number | null;
  myName: string;
  opponentName: string;
  /** Live/final points; null before any game starts. */
  myScore: number | null;
  opponentScore: number | null;
  myProjected: number | null;
  opponentProjected: number | null;
  /** My win chance, 0-100, null when not modeled. */
  winPercent: number | null;
  kickedOff: boolean;
  live: boolean;
  final: boolean;
}

export interface MatchupHeroModel {
  label: string;
  value: string;
  context: string;
  tone: "success" | "warning" | "danger" | "accent";
}

function fixed(n: number | null | undefined): string | null {
  return typeof n === "number" && Number.isFinite(n) ? n.toFixed(1) : null;
}

export function signedPoints(n: number): string {
  if (Math.abs(n) < 0.05) return "0.0";
  return `${n > 0 ? "+" : "-"}${Math.abs(n).toFixed(1)}`;
}

/** One big number: win chance when modeled, else the score (live/final), else the projections. Context names both teams. */
export function matchupHeroModel(input: MatchupHeroInput): MatchupHeroModel {
  const state = input.final ? "Final" : input.live ? "Live" : null;
  const score = input.kickedOff ? `${fixed(input.myScore) ?? "0.0"} - ${fixed(input.opponentScore) ?? "0.0"}` : null;
  const proj =
    fixed(input.myProjected) && fixed(input.opponentProjected) ? `Proj ${fixed(input.myProjected)} - ${fixed(input.opponentProjected)}` : null;
  const context = [`vs ${input.opponentName}`, score, proj].filter(Boolean).join(" · ");
  const label = [state, input.winPercent != null ? "Win chance" : "Matchup"].filter(Boolean).join(" · ");
  if (input.winPercent != null) {
    const tone = bandSimTone(percentBand(input.winPercent));
    return { label, value: `${Math.round(input.winPercent)}%`, context, tone };
  }
  if (score) return { label, value: score, context: [`vs ${input.opponentName}`, proj].filter(Boolean).join(" · "), tone: "accent" };
  return { label, value: proj ? proj.replace("Proj ", "") : "-", context: `vs ${input.opponentName}`, tone: "accent" };
}

export interface EdgeChip {
  position: string;
  label: string;
  tone: "success" | "muted";
}

/** Position edges as chips, biggest swing first ("RB +16.7"). */
export function edgeChips(edges: ReadonlyArray<MatchupEdgeInput> | null | undefined): EdgeChip[] {
  return [...(edges ?? [])]
    .sort((a, b) => Math.abs(b.edge) - Math.abs(a.edge))
    .map((e) => ({
      position: e.position,
      label: `${e.position} ${signedPoints(e.edge)}`,
      tone: Math.abs(e.edge) < 0.05 ? "muted" : e.edge > 0 ? "success" : "muted",
    }));
}

/** Insights collapsed: the verdict alone; the biggest position gap rides the row's value chip (`insightsValue`). */
export function insightsParts(headline: string): CompactPart[] {
  return [{ key: "verdict", text: headline.replace(/\.$/, "") }];
}

/** The ONE value chip of the Insights row: the position with the widest gap ("TE -13.7"), green when it favors you, amber when it is your gap. */
export function insightsValue(edges: ReadonlyArray<MatchupEdgeInput> | null | undefined): { text: string; tone: CompactTone } | null {
  let pick: MatchupEdgeInput | null = null;
  for (const e of edges ?? []) if (Math.abs(e.edge) >= 0.05 && (!pick || Math.abs(e.edge) > Math.abs(pick.edge))) pick = e;
  return pick ? { text: `${pick.position} ${signedPoints(pick.edge)}`, tone: pick.edge > 0 ? "success" : "warning" } : null;
}

/** Teams and values collapsed: "Value 45,719 vs 48,673 · Proj margin +8.6"; the value margin is the row's chip (`teamsValuesValue`). */
export function teamsValuesParts(input: {
  myValue: string;
  opponentValue: string;
  valueMargin: string;
  edge: "you" | "opponent" | "even" | string;
  projectedMargin: number | null;
}): CompactPart[] {
  const parts: Array<CompactPart | null> = [
    { key: "value", text: `Value ${input.myValue} vs ${input.opponentValue}` },
    input.projectedMargin != null
      ? { key: "proj", text: `Proj margin ${signedPoints(input.projectedMargin)}`, tone: input.projectedMargin >= 0.05 ? ("success" as const) : ("muted" as const) }
      : null,
  ];
  return parts.filter((p): p is CompactPart => p != null);
}

export function teamsValuesValue(input: { valueMargin: string; edge: "you" | "opponent" | "even" | string }): { text: string; tone: CompactTone } {
  return { text: input.valueMargin, tone: input.edge === "you" ? "success" : "muted" };
}

/** Lineup comparison collapsed: "Suggested · 118.3 vs 109.7 · 9 slots"; the margin is the row's chip (`lineupValue`). */
export function lineupParts(input: {
  view: "suggested" | "actual";
  mineTotal: number | null;
  opponentTotal: number | null;
  slotCount: number;
  bestBall?: boolean;
}): CompactPart[] {
  if (input.slotCount === 0) return [{ key: "none", text: "No lineups posted for this week yet", tone: "muted" }];
  const m = fixed(input.mineTotal);
  const o = fixed(input.opponentTotal);
  const parts: Array<CompactPart | null> = [
    { key: "view", text: input.bestBall ? "Best ball" : input.view === "actual" ? "Actual" : "Suggested" },
    m && o ? { key: "totals", text: `${m} vs ${o}` } : null,
    { key: "slots", text: `${input.slotCount} slots` },
  ];
  return parts.filter((p): p is CompactPart => p != null);
}

/** The lineup row's chip: your total minus theirs ("-9.7"), green when ahead, neutral when behind (never red). */
export function lineupValue(mineTotal: number | null, opponentTotal: number | null): { text: string; tone: CompactTone } | null {
  if (mineTotal == null || opponentTotal == null) return null;
  const margin = mineTotal - opponentTotal;
  return { text: signedPoints(margin), tone: margin >= 0.05 ? "success" : "muted" };
}

/** Suggested moves collapsed: "Start Gibbs +4.2 pts"; the count is the row's chip (`movesValue`). */
export function movesParts(moves: ReadonlyArray<{ startName: string; gain: number | null }> | null): CompactPart[] {
  if (moves === null) return [{ key: "wait", text: "Appear once Sleeper has your lineup", tone: "muted" }];
  if (moves.length === 0) return [{ key: "none", text: "Your lineup already matches ours", tone: "success" }];
  const top = [...moves].sort((a, b) => (b.gain ?? -Infinity) - (a.gain ?? -Infinity))[0];
  return [{ key: "top", text: top.gain != null ? `Start ${top.startName} ${signedPoints(top.gain)} pts` : `Start ${top.startName}`, tone: top.gain != null && top.gain >= 0.05 ? "success" : "muted" }];
}

export function movesValue(moves: ReadonlyArray<unknown> | null): string | null {
  return moves && moves.length > 0 ? `${moves.length} move${moves.length === 1 ? "" : "s"}` : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Matchup hero card (V1) and ticker. The same model feeds the FantasyDesk Matchup page, the Fantasy Sim Home card and
// the compact ticker on stacks. Structural inputs only; the sim adapter never carries a rating, only projection range.
// ---------------------------------------------------------------------------------------------------------------------

export interface MatchupSwingInput {
  playerId: string | null;
  name: string;
  position: string | null;
  team: string | null;
  tier?: string | null;
  /** The projection's low / high for the week (the sim's floor / ceiling). */
  low: number | null;
  high: number | null;
  /** His game is over (or he cannot play): nothing left to swing. */
  done: boolean;
  side: "mine" | "opponent";
}

export interface MatchupSwingPlayer {
  key: string;
  side: "mine" | "opponent";
  playerId: string | null;
  name: string;
  position: string | null;
  team: string | null;
  tier: string | null;
  /** Half the width of his projection range: how far he can move the score either way. */
  swing: number;
  /** "±9 either way" for your player, "±9 for Mike" for theirs. */
  label: string;
}

/** The widest-range player still to play on each side (yours first). A player with a range under 1 point is not a swing. */
export function matchupSwingPlayers(inputs: ReadonlyArray<MatchupSwingInput>, opponentName: string): MatchupSwingPlayer[] {
  const best = (side: "mine" | "opponent"): MatchupSwingPlayer | null => {
    let pick: MatchupSwingPlayer | null = null;
    for (const p of inputs) {
      if (p.side !== side || p.done || p.low == null || p.high == null) continue;
      const swing = Math.round(((p.high - p.low) / 2) * 10) / 10;
      if (swing < 1 || (pick && swing <= pick.swing)) continue;
      pick = {
        key: `${side}-${p.playerId ?? p.name}`,
        side,
        playerId: p.playerId,
        name: p.name,
        position: p.position,
        team: p.team,
        tier: p.tier ?? null,
        swing,
        label: side === "mine" ? `±${Math.round(swing)} either way` : `±${Math.round(swing)} for ${opponentName}`,
      };
    }
    return pick;
  };
  return [best("mine"), best("opponent")].filter((p): p is MatchupSwingPlayer => p != null);
}

export interface MatchupCardInput {
  week: number | null;
  /** "Week 7 playoffs" style prefix is the caller's; this builds "Week 7 · Live". */
  live: boolean;
  final: boolean;
  myName: string;
  opponentName: string;
  /** Real points once games started, else null. */
  myScore: number | null;
  opponentScore: number | null;
  myProjected: number | null;
  opponentProjected: number | null;
  /** 0-100, null when not modeled. */
  winPercent: number | null;
  kickedOff: boolean;
  playersLeft: number | null;
  swing: MatchupSwingPlayer[];
  /** The page's status line already says "Week N" (Matchup): the card must not repeat it. Today and Sim Home leave it on. */
  omitWeek?: boolean;
  /** The score card's top-left text when it is not "Week N" ("Playoffs 14"). */
  weekLabel?: string | null;
  /** The score card's top-right text ("Before kickoff", "Between games"); defaults to "Live" / "Final" / nothing. */
  status?: string | null;
}

export interface MatchupCardModel {
  kicker: string;
  win: { pct: number; word: string; label: string; tone: "success" | "warning" | "danger" | "accent" } | null;
  mine: { name: string; score: string };
  opponent: { name: string; score: string };
  /** Which numbers the big scores are: "points" (live/final) or "projected". */
  basis: "points" | "projected";
  /** 0-100 fill of the win bar; null when not modeled. */
  bar: number | null;
  detail: string | null;
  swing: MatchupSwingPlayer[];
  /** The facts the shared score card draws (lib/scoreCard.ts): week, status, both scores, the leader, the win line. */
  card: ScoreCardView;
}

export function matchupCardModel(input: MatchupCardInput): MatchupCardModel {
  const state = input.final ? "Final" : input.live ? "Live" : null;
  const kicker = [input.omitWeek ? null : input.week != null ? `Week ${input.week}` : "This week", state ?? (input.omitWeek ? "Head to head" : null)].filter(Boolean).join(" · ");
  const wp = input.winPercent != null ? Math.round(input.winPercent) : null;
  const win = wp != null ? { pct: wp, word: percentWord(wp), label: `${wp}% win · ${percentWord(wp)}`, tone: bandSimTone(percentBand(wp)) } : null;
  const useReal = input.kickedOff && input.myScore != null && input.opponentScore != null;
  const mineScore = useReal ? fixed(input.myScore) : fixed(input.myProjected);
  const oppScore = useReal ? fixed(input.opponentScore) : fixed(input.opponentProjected);
  const proj = fixed(input.myProjected) && fixed(input.opponentProjected) ? `${useReal && !input.final ? "Proj final" : "Projected"} ${fixed(input.myProjected)} - ${fixed(input.opponentProjected)}` : null;
  const left = input.playersLeft != null && input.playersLeft > 0 && !input.final ? `${input.playersLeft} ${input.playersLeft === 1 ? "player" : "players"} left` : null;
  return {
    kicker,
    win,
    mine: { name: input.myName, score: mineScore ?? "-" },
    opponent: { name: input.opponentName, score: oppScore ?? "-" },
    basis: useReal ? "points" : "projected",
    bar: wp,
    detail: [useReal ? proj : null, left].filter(Boolean).join(" · ") || null,
    swing: input.swing,
    card: scoreCardView({
      week: input.weekLabel ?? (input.week != null ? `Week ${input.week}` : "This week"),
      status: input.status !== undefined ? input.status : state,
      mineScore: useReal ? input.myScore : input.myProjected,
      theirsScore: useReal ? input.opponentScore : input.opponentProjected,
      winPercent: wp,
      decided: input.final,
      basis: input.final ? "final" : useReal ? "live" : "projected",
      mineName: input.myName,
      theirsName: input.opponentName,
    }),
  };
}

/** The lineup comparison's margin badge: names its basis ("now" = current totals) so it cannot read as contradicting the win chance. */
export function marginNowLabel(margin: number, signed: string): string {
  return Math.abs(margin) < 0.05 ? "Even now" : `${signed} now`;
}

/** The compact ticker's collapsed line: "Week 7 · You 112.4 - 98.1 Mike · 71%". Used where matchup is one module in a stack. */
export function matchupTickerParts(model: MatchupCardModel, week: number | null): CompactPart[] {
  const tone: CompactTone | undefined = model.win ? (model.win.tone === "success" ? "success" : model.win.tone === "danger" ? "danger" : "accent") : undefined;
  return [
    { key: "wk", text: week != null ? `Week ${week}` : "This week", tone: "muted" },
    { key: "score", text: `${model.mine.name} ${model.mine.score} - ${model.opponent.score} ${model.opponent.name}`, strong: true },
    ...(model.win ? [{ key: "win", text: `${model.win.pct}%`, tone }] : []),
  ];
}

/** Fantasy Sim: the Home matchup card from the weekly head-to-head (projection and floor/ceiling only). */
export interface SimMatchupCardInput {
  week: number;
  playoff: boolean;
  opponentName: string;
  youName: string;
  youProjection: number | null;
  oppProjection: number | null;
  /** 0-1 */
  winProb: number | null;
  /** False in a real NFL league: no projection, win chance or swing range exists, so the card shows the points so far (provisional) and nothing else. */
  projections?: boolean;
  rows: ReadonlyArray<{
    you: { id: string; headshot_id?: string | null; name: string; pos: string; team: string | null; floor: number; ceiling: number; status?: string; points?: number | null } | null;
    opp: { id: string; headshot_id?: string | null; name: string; pos: string; team: string | null; floor: number; ceiling: number; status?: string; points?: number | null } | null;
  }>;
}

/** One lineup player as the real matchup read carries him (structural: web and the app both satisfy it). */
export interface MatchupSwingSource {
  player_id: string | null;
  name: string | null;
  position: string | null;
  team: string | null;
  tier: string | null;
  projection?: { low?: number | null; high?: number | null; status?: string | null } | null;
  game_final?: boolean | null;
  ruled_out?: boolean | null;
}

export interface MatchupSwingSide {
  has_live_data: boolean;
  real_starters: ReadonlyArray<MatchupSwingSource>;
  starters: ReadonlyArray<MatchupSwingSource>;
}

/** Swing inputs (and how many of your starters still have a game to play) from the real matchup read; one rule for Today and the Matchup page. */
export function swingInputsFromMatchup(mine: MatchupSwingSide, opponent: MatchupSwingSide): { inputs: MatchupSwingInput[]; playersLeft: number | null } {
  const inputs: MatchupSwingInput[] = [];
  let playersLeft: number | null = null;
  for (const [side, team] of [["mine", mine], ["opponent", opponent]] as const) {
    const list = team.has_live_data ? team.real_starters : team.starters;
    for (const p of list) {
      if (!p.name) continue;
      const done = p.game_final === true || p.ruled_out === true || p.projection?.status === "bye_week";
      inputs.push({ playerId: p.player_id, name: p.name, position: p.position, team: p.team, tier: p.tier, low: p.projection?.low ?? null, high: p.projection?.high ?? null, done, side });
      if (side === "mine") playersLeft = (playersLeft ?? 0) + (done ? 0 : 1);
    }
  }
  return { inputs, playersLeft };
}

export function simMatchupCardModel(input: SimMatchupCardInput): MatchupCardModel {
  if (input.projections === false) {
    const total = (side: "you" | "opp") => {
      const got = input.rows.map((r) => r[side]?.points).filter((n): n is number => typeof n === "number");
      return got.length > 0 ? got.reduce((a, b) => a + b, 0) : null;
    };
    const mine = total("you");
    const theirs = total("opp");
    const model = matchupCardModel({
      week: input.week, live: false, final: false, myName: input.youName, opponentName: input.opponentName, myScore: mine ?? 0, opponentScore: theirs ?? 0,
      myProjected: null, opponentProjected: null, winPercent: null, kickedOff: true, playersLeft: null, swing: [],
    });
    const weekLabel = `${input.playoff ? "Playoffs" : "Week"} ${input.week}`;
    return { ...model, kicker: weekLabel, detail: "Points appear when each game is final", card: { ...model.card, week: weekLabel } };
  }
  const swingInputs: MatchupSwingInput[] = [];
  for (const row of input.rows) {
    for (const [side, p] of [["mine", row.you], ["opponent", row.opp]] as const) {
      if (!p) continue;
      swingInputs.push({ playerId: p.headshot_id ?? null, name: p.name, position: p.pos, team: p.team, low: p.floor, high: p.ceiling, done: p.status === "out" || p.status === "bye", side });
    }
  }
  const model = matchupCardModel({
    week: input.week,
    live: false,
    final: false,
    myName: input.youName,
    opponentName: input.opponentName,
    myScore: null,
    opponentScore: null,
    myProjected: input.youProjection,
    opponentProjected: input.oppProjection,
    winPercent: input.winProb != null ? Math.min(99, Math.max(1, Math.round(input.winProb * 100))) : null,
    kickedOff: false,
    playersLeft: null,
    swing: matchupSwingPlayers(swingInputs, input.opponentName),
  });
  const weekLabel = `${input.playoff ? "Playoffs" : "Week"} ${input.week}`;
  return { ...model, kicker: weekLabel, card: { ...model.card, week: weekLabel } };
}
