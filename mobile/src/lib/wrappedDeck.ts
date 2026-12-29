// Season Wrapped, the swipeable deck: the server's cards (modules/wrapped_real.py, modules/sim/game_wrapped.py) turned into the
// nine story slides, with ALL of their copy and every number already formatted. Pure and import-light: web and the app keep
// byte-identical copies (scripts/check_lib_twins.mjs, scripts/check_wrapped_copy.mjs), so both clients say the same thing.
//
// Nothing is invented. A slide is built only when its card exists, is unlocked and carries the numbers it draws; anything else is
// left out of the deck (a real league has no trade, grade or playoff-path data, so those slides simply do not appear there).

import {
  wrappedFmt,
  wrappedNum,
  wrappedOrdinal,
  wrappedShortName,
  wrappedSigned,
  wrappedView,
  type WrappedCard,
  type WrappedDeck,
  type WrappedPlayer,
  type WrappedTone,
  type WrappedTradeSide,
} from "./wrapped";
import { isRecapTrades, isRecapWaiver, recapDraftSlide, recapPersonaSlide, recapTradesSlide, recapWaiverSlide, type RecapBody, type RecapSlide, type RecapTint } from "./wrappedRecap";

export const WRAPPED_COPY = {
  introFoot: "Swipe for the highs, the lows and the moves that mattered.",
  introRankLabel: "Final rank",
  introRankLabelPartial: "Rank so far",
  pointsFor: "Points for",
  winsVsExpected: "Wins vs expected",
  mvpChip: "MVP",
  ppg: "Per game",
  bestGame: "Best game",
  shareOfPoints: "Of your points",
  best: "Best",
  worst: "Worst",
  chartCaption: "Your points, week by week",
  rivalYourRecord: "Your record",
  rivalClosestWin: "Closest win",
  rivalClosestLoss: "Closest loss",
  rivalMeetings: "Most points against you, head to head",
  rivalSingle: "The game that came closest",
  movesTrade: "Best trade",
  movesPickup: "Best pickup",
  got: "Got",
  gave: "Gave",
  pointsNet: "points gained, net",
  tradeLocked: "Your best trade, graded, is part of Pro.",
  luckActual: "Actual wins",
  luckExpected: "Expected",
  luckUnit: "wins vs expected",
  luckNote: "Expected wins come from how your points stacked up against the whole league every week.",
  journeyStart: "Week 1",
  journeyPeak: "Peak",
  journeyFinal: "Final",
  gradeOverall: "Overall",
  shareSeason: "Share my season",
  shareCard: "Share this card",
  posterFoot: "See yours on FantasyDesk.",
  posterMvp: "MVP",
  posterBestWeek: "Best week",
  posterGrade: "Manager grade",
  posterBestTrade: "Best trade",
  posterPointsFor: "Points for",
  posterVsExpected: "Wins vs expected",
  posterEyebrowPartial: "Season so far",
  posterTitle: "Your season, wrapped",
  benchPerWeek: "Per week",
  benchStarted: "Of your best lineup",
  benchCostWins: "Weeks it cost a win",
  benchMissed: "Sat on your bench",
  playoffsBye: "First-round bye",
  playoffsLeft: "sat on your bench",
  playoffsLed: "led you with",
  moveTrade: "Trade",
  movePickup: "Pickup",
  moveRunnerUp: "Runner-up",
  moveFoot: "The top trade or pickup by points gained.",
  closeLabel: "Close Season Wrapped",
  unlock: "Unlock with Pro",
} as const;

export interface WrappedTile {
  value: string;
  label: string;
  tone: WrappedTone;
}

export interface WrappedChartPoint {
  week: number;
  value: number;
}

export interface WrappedPoster {
  eyebrow: string;
  teamName: string;
  initials: string;
  record: string;
  outcomeLine: string | null;
  mvp: { player: WrappedPlayer; pts: string } | null;
  tiles: WrappedTile[];
  foot: string;
}

export interface WrappedHeader {
  eyebrow: string;
  title: string;
  subtitle: string | null;
}

export type WrappedSlideBody =
  | { kind: "intro"; initials: string; record: string; fraction: number; outcome: string | null; tiles: WrappedTile[]; foot: string }
  | { kind: "mvp"; player: WrappedPlayer; pts: string; chip: string; vsProjection: string | null; tiles: WrappedTile[] }
  | { kind: "weeks"; series: WrappedChartPoint[]; peak: WrappedChartPoint; valley: WrappedChartPoint; best: { value: string; note: string }; worst: { value: string; note: string } }
  | { kind: "rival"; mine: { name: string; initials: string; pts: string; leads: boolean }; theirs: { name: string; initials: string; pts: string; leads: boolean }; tiles: WrappedTile[] }
  | { kind: "moves"; trade: WrappedTradeSide | null; tradeNet: string | null; tradeLocked: boolean; pickup: { player: WrappedPlayer; net: string; week: number | null; dropped: WrappedPlayer | null } | null }
  | { kind: "bench"; left: string; fraction: number; tiles: WrappedTile[]; miss: { player: WrappedPlayer; line: string } | null }
  | { kind: "playoffs"; steps: { mark: string; label: string; tone: WrappedTone }[]; outcome: string; rounds: WrappedPlayoffRound[] }
  | { kind: "bestmove"; move: WrappedBestMove; runnerUp: { label: string; player: WrappedPlayer | null; net: string } | null; foot: string }
  | { kind: "luck"; diff: string; diffTone: WrappedTone; actual: number; expected: number; max: number; actualText: string; expectedText: string }
  | { kind: "journey"; ranks: number[]; teams: number; lo: number; hi: number; ticks: number[]; tiles: WrappedTile[] }
  | { kind: "grade"; overall: string; persona: string | null; subs: { label: string; letter: string; fraction: number }[]; lines: string[] }
  | { kind: "share"; poster: WrappedPoster }
  | RecapBody;

export interface WrappedPlayoffRound {
  title: string;
  mine: string | null;
  theirs: string | null;
  opponent: string | null;
  result: "win" | "loss" | "bye";
  lead: { player: WrappedPlayer; line: string } | null;
  note: string | null;
}

export interface WrappedBestMove {
  label: string;
  net: string;
  unit: string;
  grade: string | null;
  got: WrappedPlayer[];
  sent: WrappedPlayer[];
  player: WrappedPlayer | null;
  dropped: WrappedPlayer | null;
}

export interface WrappedSlide {
  key: string;
  /** Short name for the progress segment's accessible label. */
  label: string;
  header: WrappedHeader;
  body: WrappedSlideBody;
  /** The server card whose single-card share image this slide offers (null: none, the share slide shares the whole season). */
  cardId: string | null;
  /** The recap slides (trades, waiver, draft, manager type) sit on a tinted background; the rest on the plain one. */
  tint?: RecapTint | null;
}

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function wrappedPlayerOf(value: unknown): WrappedPlayer | null {
  const p = rec(value);
  if (typeof p.id !== "string" || typeof p.name !== "string") return null;
  return { id: p.id, headshot_id: typeof p.headshot_id === "string" ? p.headshot_id : null, name: p.name, pos: typeof p.pos === "string" ? p.pos : "", team: typeof p.team === "string" ? p.team : "" };
}

function wrappedPlayersOf(value: unknown): WrappedPlayer[] {
  return Array.isArray(value) ? value.map(wrappedPlayerOf).filter((p): p is WrappedPlayer => p !== null) : [];
}

function find(deck: WrappedDeck, id: string): WrappedCard | null {
  const c = deck.cards.find((x) => x.id === id);
  return c && !c.locked && c.data ? c : null;
}

/** "Gridiron Ghosts" -> "GG"; one word -> its first two letters; nothing -> "?". */
export function wrappedInitials(name: string | null | undefined): string {
  const words = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/** "10-4" or "10-4-1" -> wins out of games played (a tie is half a win); null when it does not parse. */
export function wrappedRingFraction(record: string): number | null {
  const m = /^(\d+)-(\d+)(?:-(\d+))?$/.exec(record.trim());
  if (!m) return null;
  const wins = Number(m[1]);
  const games = wins + Number(m[2]) + Number(m[3] ?? 0);
  if (games <= 0) return null;
  return Math.max(0, Math.min(1, (wins + 0.5 * Number(m[3] ?? 0)) / games));
}

const LETTER_FRACTION: Record<string, number> = { A: 0.95, B: 0.82, C: 0.68, D: 0.55, F: 0.4 };

/** How full a sub-grade ring is for a letter ("A-" a little under "A"); null for a dash. */
export function wrappedLetterFraction(letter: string): number | null {
  const base = LETTER_FRACTION[(letter || "").charAt(0).toUpperCase()];
  if (base === undefined) return null;
  const mod = letter.endsWith("+") ? 0.03 : letter.endsWith("-") ? -0.03 : 0;
  return Math.max(0.1, Math.min(1, base + mod));
}

/** Wins vs expected: neutral when it is negative (never a bad-news color), green when you won more than the points said. */
export function wrappedLuckTone(diff: number): WrappedTone {
  return diff > 0 ? "good" : "neutral";
}

function luckDiff(deck: WrappedDeck): number | null {
  const luck = find(deck, "luck");
  return luck ? wrappedNum(rec(luck.data).diff) : null;
}

function resultNote(week: number | null, opponent: unknown, pts: unknown, oppPts: unknown, best: boolean): string {
  const wk = week === null ? "" : `Wk ${week}`;
  const p = wrappedNum(pts);
  const o = wrappedNum(oppPts);
  if (p !== null && o !== null) {
    const margin = wrappedFmt(Math.abs(p - o));
    const result = p > o ? (best ? `won by ${margin}` : `still a win, by ${margin}`) : p < o ? `lost by ${margin}` : "a tie";
    return [wk, result].filter(Boolean).join(" · ");
  }
  return [wk, typeof opponent === "string" && opponent ? `vs ${opponent}` : ""].filter(Boolean).join(" · ");
}

function poster(deck: WrappedDeck, intro: Extract<WrappedSlideBody, { kind: "intro" }>, introCard: WrappedCard, slides: WrappedSlide[]): WrappedPoster {
  const d = rec(introCard.data);
  const rank = wrappedNum(d.rank);
  const teams = wrappedNum(d.teams);
  const outcome = typeof d.outcome === "string" && d.outcome ? d.outcome : null;
  const outcomeLine = outcome && /^rank\s/i.test(outcome) ? outcome : [rank !== null && teams !== null ? `Rank ${rank} of ${teams}` : null, outcome].filter(Boolean).join(" · ") || null;
  const mvpSlide = slides.find((s) => s.body.kind === "mvp");
  const weeks = slides.find((s) => s.body.kind === "weeks");
  const grade = slides.find((s) => s.body.kind === "grade");
  const moves = slides.find((s) => s.body.kind === "moves");
  const candidates: (WrappedTile | null)[] = [
    weeks && weeks.body.kind === "weeks" ? { value: weeks.body.best.value, label: WRAPPED_COPY.posterBestWeek, tone: "good" } : null,
    grade && grade.body.kind === "grade" ? { value: grade.body.overall, label: WRAPPED_COPY.posterGrade, tone: "good" } : null,
    moves && moves.body.kind === "moves" && moves.body.tradeNet ? { value: moves.body.tradeNet, label: WRAPPED_COPY.posterBestTrade, tone: "good" } : null,
    intro.tiles.find((t) => t.label === WRAPPED_COPY.pointsFor) ? { ...(intro.tiles.find((t) => t.label === WRAPPED_COPY.pointsFor) as WrappedTile), label: WRAPPED_COPY.posterPointsFor, tone: "neutral" } : null,
    intro.tiles.find((t) => t.label === WRAPPED_COPY.winsVsExpected) ? { ...(intro.tiles.find((t) => t.label === WRAPPED_COPY.winsVsExpected) as WrappedTile), label: WRAPPED_COPY.posterVsExpected } : null,
  ];
  return {
    eyebrow: deck.partial ? WRAPPED_COPY.posterEyebrowPartial : deck.season_label,
    teamName: deck.team_name,
    initials: intro.initials,
    record: intro.record,
    outcomeLine,
    mvp: mvpSlide && mvpSlide.body.kind === "mvp" ? { player: mvpSlide.body.player, pts: mvpSlide.body.pts } : null,
    tiles: candidates.filter((t): t is WrappedTile => t !== null).slice(0, 3),
    foot: WRAPPED_COPY.posterFoot,
  };
}

/**
 * The deck's slides in story order, or null when the deck is not a season deck (no intro card: the Draft & Watch report keeps its own
 * card list). The last slide is always the whole-season share poster.
 */
export function wrappedSlides(deck: WrappedDeck): WrappedSlide[] | null {
  const introCard = find(deck, "intro");
  if (!introCard) return null;
  const slides: WrappedSlide[] = [];
  const header = (c: WrappedCard, eyebrow = c.eyebrow): WrappedHeader => ({ eyebrow, title: c.title, subtitle: c.sub });

  // 1. Intro: the win ring.
  const id = rec(introCard.data);
  const record = typeof id.record === "string" && id.record ? id.record : null;
  if (!record) return null;
  const fraction = wrappedRingFraction(record);
  const tiles: WrappedTile[] = [];
  const pf = wrappedNum(id.points_for);
  if (pf !== null) tiles.push({ value: Math.round(pf).toLocaleString("en-US"), label: WRAPPED_COPY.pointsFor, tone: "neutral" });
  const rank = wrappedNum(id.rank);
  if (rank !== null) tiles.push({ value: wrappedOrdinal(rank), label: deck.partial ? WRAPPED_COPY.introRankLabelPartial : WRAPPED_COPY.introRankLabel, tone: "neutral" });
  const diff = luckDiff(deck);
  if (diff !== null) tiles.push({ value: wrappedSigned(diff), label: WRAPPED_COPY.winsVsExpected, tone: wrappedLuckTone(diff) });
  const introBody: Extract<WrappedSlideBody, { kind: "intro" }> = {
    kind: "intro",
    initials: wrappedInitials(deck.team_name),
    record,
    fraction: fraction ?? 0,
    outcome: typeof id.outcome === "string" && id.outcome && !/^rank\s/i.test(id.outcome) ? id.outcome : null,
    tiles,
    foot: WRAPPED_COPY.introFoot,
  };
  slides.push({ key: "intro", label: "Intro", header: header(introCard, deck.season_label || introCard.eyebrow), body: introBody, cardId: "intro" });

  // 2. MVP with a real headshot.
  const mvpCard = find(deck, "mvp");
  const mvp = mvpCard ? wrappedView(mvpCard) : null;
  if (mvpCard && mvp && mvp.kind === "hero" && mvp.player) {
    const d = rec(mvpCard.data);
    const mvpTiles: WrappedTile[] = [{ value: wrappedFmt(d.ppg), label: WRAPPED_COPY.ppg, tone: "neutral" }];
    const best = rec(d.best);
    if (wrappedNum(best.pts) !== null) mvpTiles.push({ value: wrappedFmt(best.pts), label: WRAPPED_COPY.bestGame, tone: "neutral" });
    if (wrappedNum(d.share) !== null) mvpTiles.push({ value: `${Math.round(Number(d.share))}%`, label: WRAPPED_COPY.shareOfPoints, tone: "neutral" });
    slides.push({ key: "mvp", label: "MVP", header: header(mvpCard), body: { kind: "mvp", player: mvp.player, pts: mvp.hero, chip: WRAPPED_COPY.mvpChip, vsProjection: mvp.chip, tiles: mvpTiles }, cardId: "mvp" });
  }

  // 3. Best and worst weeks, drawn over the season's weekly scores when the server sent them.
  const weeksCard = find(deck, "weeks");
  if (weeksCard) {
    const d = rec(weeksCard.data);
    const b = rec(d.best);
    const w = rec(d.worst);
    const bw = wrappedNum(b.week);
    const ww = wrappedNum(w.week);
    const bp = wrappedNum(b.pts);
    const wp = wrappedNum(w.pts);
    if (bp !== null && wp !== null && bw !== null && ww !== null) {
      const raw = Array.isArray(d.series) ? d.series : [];
      const series = raw.map((r) => ({ week: wrappedNum(rec(r).week), value: wrappedNum(rec(r).pts) })).filter((p): p is WrappedChartPoint => p.week !== null && p.value !== null);
      slides.push({
        key: "weeks",
        label: "Best and worst week",
        header: header(weeksCard),
        body: {
          kind: "weeks",
          series: series.length >= 3 ? series : [],
          peak: { week: bw, value: bp },
          valley: { week: ww, value: wp },
          best: { value: wrappedFmt(bp, 0), note: resultNote(bw, b.opponent, b.pts, b.opp_pts, true) },
          worst: { value: wrappedFmt(wp, 0), note: resultNote(ww, w.opponent, w.pts, w.opp_pts, false) },
        },
        cardId: "weeks",
      });
    }
  }

  // 4. Rival head to head.
  const rivalCard = find(deck, "rival");
  const rv = rivalCard ? wrappedView(rivalCard) : null;
  if (rivalCard && rv && rv.kind === "rival") {
    const d = rec(rivalCard.data);
    const mine = Number(d.my_pts);
    const theirs = Number(d.their_pts);
    const wins = wrappedNum(d.wins) ?? 0;
    const losses = wrappedNum(d.losses) ?? 0;
    const rTiles: WrappedTile[] = [{ value: rv.record, label: WRAPPED_COPY.rivalYourRecord, tone: wins > losses ? "good" : "neutral" }];
    if (rv.closestWin) rTiles.push({ value: rv.closestWin.split(" in ")[0], label: WRAPPED_COPY.rivalClosestWin, tone: "neutral" });
    if (rv.closestLoss) rTiles.push({ value: rv.closestLoss.split(" in ")[0], label: WRAPPED_COPY.rivalClosestLoss, tone: "neutral" });
    slides.push({
      key: "rival",
      label: "Rival",
      header: { eyebrow: rivalCard.eyebrow, title: rivalCard.title, subtitle: rv.meetings > 1 ? WRAPPED_COPY.rivalMeetings : WRAPPED_COPY.rivalSingle },
      body: {
        kind: "rival",
        mine: { name: deck.team_name || "You", initials: introBody.initials, pts: rv.myPts, leads: mine >= theirs },
        theirs: { name: rv.opponent, initials: wrappedInitials(rv.opponent), pts: rv.theirPts, leads: theirs > mine },
        tiles: rTiles.slice(0, 3),
      },
      cardId: "rival",
    });
  }

  // 4b. Lineup calls: points left on the bench (the best lineup in hindsight against the one started).
  const benchCard = find(deck, "bench");
  if (benchCard) {
    const d = rec(benchCard.data);
    const left = wrappedNum(d.left_total);
    if (left !== null) {
      const costWins = wrappedNum(d.cost_wins) ?? 0;
      const pct = wrappedNum(d.started_pct);
      const miss = rec(d.miss);
      const mp = wrappedPlayerOf(miss.player);
      const benchTiles: WrappedTile[] = [{ value: wrappedFmt(d.per_week), label: WRAPPED_COPY.benchPerWeek, tone: "neutral" }];
      if (pct !== null) benchTiles.push({ value: `${Math.round(pct)}%`, label: WRAPPED_COPY.benchStarted, tone: "good" });
      if (costWins > 0) benchTiles.push({ value: String(costWins), label: WRAPPED_COPY.benchCostWins, tone: "neutral" });
      slides.push({
        key: "bench",
        label: "Lineup calls",
        header: header(benchCard),
        body: {
          kind: "bench",
          left: wrappedFmt(left),
          fraction: pct === null ? 0 : Math.max(0, Math.min(1, pct / 100)),
          tiles: benchTiles,
          miss: mp ? { player: mp, line: `${wrappedNum(miss.week) !== null ? `Wk ${wrappedNum(miss.week)} · ` : ""}${WRAPPED_COPY.benchMissed.toLowerCase()}, scored ${wrappedFmt(miss.pts)}` } : null,
        },
        cardId: "bench",
      });
    }
  }

  // 4c. The road through the playoffs.
  const poCard = find(deck, "playoffs");
  if (poCard) {
    const d = rec(poCard.data);
    const rounds = (Array.isArray(d.rounds) ? d.rounds : []).map(rec).filter((r) => r.result === "win" || r.result === "loss" || r.result === "bye");
    const seed = wrappedNum(d.seed);
    if (rounds.length && seed !== null) {
      const steps: { mark: string; label: string; tone: WrappedTone }[] = [{ mark: String(seed), label: `Seed ${seed}`, tone: "good" }];
      const views: WrappedPlayoffRound[] = rounds.map((r) => {
        const result = r.result as "win" | "loss" | "bye";
        const name = String(r.round ?? "");
        steps.push({ mark: result === "bye" ? "B" : result === "win" ? "W" : "L", label: result === "bye" ? WRAPPED_COPY.playoffsBye : name, tone: result === "loss" ? "neutral" : "good" });
        const wk = wrappedNum(r.week);
        const lp = wrappedPlayerOf(rec(r.mvp).player);
        const left = wrappedNum(r.left_on_bench);
        return {
          title: [name, wk !== null ? `Wk ${wk}` : ""].filter(Boolean).join(" · "),
          mine: result === "bye" ? null : wrappedFmt(r.pts),
          theirs: result === "bye" ? null : wrappedFmt(r.opp_pts),
          opponent: typeof r.opponent === "string" && r.opponent ? r.opponent : null,
          result,
          lead: lp ? { player: lp, line: `${WRAPPED_COPY.playoffsLed} ${wrappedFmt(rec(r.mvp).pts)}` } : null,
          note: left !== null ? `${wrappedFmt(left)} pts ${WRAPPED_COPY.playoffsLeft} that week` : null,
        };
      });
      slides.push({ key: "playoffs", label: "Playoffs", header: header(poCard), body: { kind: "playoffs", steps, outcome: String(d.outcome ?? ""), rounds: views }, cardId: "playoffs" });
    }
  }

  // 5. Moves: best trade and best pickup (Fantasy Sim only; a real league has neither stored).
  // A real league's recap cards reuse the ids "trades" and "waiver" with their own shape; they get their own slides below.
  const tradesRaw = deck.cards.find((c) => c.id === "trades" && !isRecapTrades(c));
  const tradesCard = find(deck, "trades") && !isRecapTrades(find(deck, "trades")) ? find(deck, "trades") : null;
  const waiverCard = find(deck, "waiver") && !isRecapWaiver(find(deck, "waiver")) ? find(deck, "waiver") : null;
  const tv = tradesCard ? wrappedView(tradesCard) : null;
  const trade = tv && tv.kind === "trades" && tv.sides[0] ? tv.sides[0] : null;
  const pv = waiverCard ? wrappedView(waiverCard) : null;
  const wd = waiverCard ? rec(waiverCard.data) : {};
  const pickup = pv && pv.kind === "hero" && pv.player ? { player: pv.player, net: pv.hero, week: wrappedNum(wd.week), dropped: pv.second } : null;
  const tradeLocked = !!tradesRaw && tradesRaw.locked;
  if (trade || pickup || tradeLocked) {
    slides.push({
      key: "moves",
      label: "Your moves",
      header: { eyebrow: "YOUR MOVES", title: trade && pickup ? "Best trade, best pickup" : trade ? "Your best trade" : "Your best pickup", subtitle: "Graded on what happened next" },
      body: { kind: "moves", trade, tradeNet: trade ? wrappedSigned(rec(rec(tradesCard?.data).best).net) : null, tradeLocked: !trade && tradeLocked, pickup },
      cardId: trade ? "trades" : pickup ? "waiver" : null,
    });
  }

  // 5b. Best move of the year: the single trade or pickup that gained the most points.
  const bmCard = find(deck, "bestmove");
  if (bmCard) {
    const d = rec(bmCard.data);
    const net = wrappedNum(d.net);
    const move = (raw: Record<string, unknown>): WrappedBestMove | null => {
      const wk = wrappedNum(raw.week);
      const n = wrappedNum(raw.net);
      if (n === null) return null;
      const isTrade = raw.type === "trade";
      const player = wrappedPlayerOf(raw.player);
      if (!isTrade && !player) return null;
      return {
        label: `${isTrade ? WRAPPED_COPY.moveTrade : WRAPPED_COPY.movePickup}${wk !== null ? ` · Wk ${wk}` : ""}`,
        net: wrappedSigned(n),
        unit: isTrade ? WRAPPED_COPY.pointsNet : "pts after the pickup",
        grade: typeof raw.grade === "string" ? raw.grade : null,
        got: isTrade ? wrappedPlayersOf(raw.got) : [],
        sent: isTrade ? wrappedPlayersOf(raw.sent) : [],
        player,
        dropped: wrappedPlayerOf(raw.dropped),
      };
    };
    const main = net !== null ? move(d) : null;
    if (main) {
      const ru = rec(d.runner_up);
      const runner = move(ru);
      slides.push({
        key: "bestmove",
        label: "Best move",
        header: header(bmCard),
        body: { kind: "bestmove", move: main, runnerUp: runner ? { label: runner.label, player: runner.player ?? runner.got[0] ?? null, net: `${runner.net} pts` } : null, foot: WRAPPED_COPY.moveFoot },
        cardId: "bestmove",
      });
    }
  }

  // 5c. The recap slides for a real league: trades and waiver wire (only when the server sent them with real numbers).
  const addRecap = (r: RecapSlide | null) => {
    if (r) slides.push({ key: r.key, label: r.label, header: r.header, body: r.body, cardId: r.cardId, tint: r.tint });
  };
  const recapTrades = find(deck, "trades");
  if (recapTrades && isRecapTrades(recapTrades)) addRecap(recapTradesSlide(recapTrades, deck.partial));
  const recapWaiver = find(deck, "waiver");
  if (recapWaiver && isRecapWaiver(recapWaiver)) addRecap(recapWaiverSlide(recapWaiver, deck.partial));

  // 6. Luck gauge.
  const luckCard = find(deck, "luck");
  if (luckCard) {
    const lv = wrappedView(luckCard);
    const d = rec(luckCard.data);
    const ld = wrappedNum(d.diff);
    if (lv.kind === "luck" && ld !== null) {
      slides.push({
        key: "luck",
        label: "Luck",
        header: header(luckCard),
        body: { kind: "luck", diff: wrappedSigned(ld), diffTone: wrappedLuckTone(ld), actual: lv.actual, expected: lv.expected, max: lv.max, actualText: Number.isInteger(lv.actual) ? String(lv.actual) : lv.actual.toFixed(1), expectedText: wrappedFmt(lv.expected) },
        cardId: "luck",
      });
    }
  }

  // 7. Rank journey.
  const jCard = find(deck, "journey");
  if (jCard) {
    const jv = wrappedView(jCard);
    if (jv.kind === "journey" && jv.ranks.length >= 2) {
      const weeksArr = Array.isArray(rec(jCard.data).weeks) ? (rec(jCard.data).weeks as unknown[]).map(Number) : [];
      const best = Math.min(...jv.ranks);
      const peakAt = jv.ranks.indexOf(best);
      const peakWeek = weeksArr[peakAt];
      const last = jv.ranks[jv.ranks.length - 1];
      const lo = best;
      const hi = Math.max(...jv.ranks);
      // Ticks sit at the best, middle and worst rank the manager actually had, so the line fills the chart.
      const ticks = Array.from(new Set([lo, Math.round((lo + hi) / 2), hi])).sort((a, b) => a - b);
      slides.push({
        key: "journey",
        label: "Rank journey",
        header: header(jCard),
        body: {
          kind: "journey",
          ranks: jv.ranks,
          teams: jv.teams,
          lo,
          hi,
          ticks,
          tiles: [
            { value: wrappedOrdinal(jv.ranks[0]), label: WRAPPED_COPY.journeyStart, tone: "neutral" },
            { value: wrappedOrdinal(best), label: Number.isFinite(peakWeek) && peakWeek ? `Week ${peakWeek} peak` : WRAPPED_COPY.journeyPeak, tone: "good" },
            { value: wrappedOrdinal(last), label: WRAPPED_COPY.journeyFinal, tone: "neutral" },
          ],
        },
        cardId: "journey",
      });
    }
  }

  // 7b. Draft class (real league recap).
  const draftCard = find(deck, "draft");
  if (draftCard) addRecap(recapDraftSlide(draftCard));

  // 7c. Manager type (real league recap): the persona card with the four-axis percentiles. The sim's persona has no axes and feeds the grade slide.
  const personaCard = find(deck, "persona");
  if (personaCard) addRecap(recapPersonaSlide(personaCard));

  // 8. Grade medal (Fantasy Sim only).
  const gCard = find(deck, "grade");
  const gv = gCard ? wrappedView(gCard) : null;
  if (gCard && gv && gv.kind === "grade" && gv.overall !== "-") {
    const pCard = find(deck, "persona");
    const pv2 = pCard ? wrappedView(pCard) : null;
    slides.push({
      key: "grade",
      label: "Grade",
      header: header(gCard),
      body: {
        kind: "grade",
        overall: gv.overall,
        persona: pv2 && pv2.kind === "persona" && pv2.name ? pv2.name : null,
        subs: gv.subs.filter((s) => wrappedLetterFraction(s.letter) !== null).map((s) => ({ label: s.label, letter: s.letter, fraction: wrappedLetterFraction(s.letter) as number })),
        lines: pv2 && pv2.kind === "persona" ? [...pv2.lines, ...(pv2.runnerUp ? [pv2.runnerUp] : [])].slice(0, 3) : [],
      },
      cardId: "grade",
    });
  }

  // 9. The whole-season share poster.
  const pst = poster(deck, introBody, introCard, slides);
  slides.push({
    key: "share",
    label: "Share",
    header: { eyebrow: deck.partial ? WRAPPED_COPY.posterEyebrowPartial : deck.season_label, title: WRAPPED_COPY.posterTitle, subtitle: deck.team_name || null },
    body: { kind: "share", poster: pst },
    cardId: null,
  });
  return slides;
}

/** Plain-text share fallback for the whole season. */
export function wrappedPosterText(p: WrappedPoster): string {
  const lines = [`${p.teamName ? `${p.teamName}: ` : ""}${p.record}${p.outcomeLine ? ` (${p.outcomeLine})` : ""}`];
  if (p.mvp) lines.push(`${WRAPPED_COPY.posterMvp}: ${wrappedShortName(p.mvp.player.name)}, ${p.mvp.pts} pts`);
  for (const t of p.tiles) lines.push(`${t.label}: ${t.value}`);
  return [...lines, "", `${p.eyebrow}`.trim(), p.foot].join("\n");
}

/** Stable share-cache key for the poster's content. */
export function wrappedPosterKey(p: WrappedPoster): string {
  return JSON.stringify([p.eyebrow, p.teamName, p.record, p.outcomeLine, p.mvp ? [p.mvp.player.id, p.mvp.pts] : null, p.tiles.map((t) => [t.label, t.value])]);
}

// ---------- chart geometry (one definition for the web SVG and the app's react-native-svg) ----------

export interface ChartBox {
  width: number;
  height: number;
  /** Left gutter for axis labels so a label never sits on the line's start. */
  left: number;
  /** Right and top/bottom padding so an end dot (radius included) never clips at the edge. */
  right: number;
  top: number;
  bottom: number;
}

export function chartX(box: ChartBox, index: number, count: number): number {
  const span = box.width - box.left - box.right;
  return box.left + (count <= 1 ? span / 2 : (span * index) / (count - 1));
}

/** Higher values are higher on screen. */
export function chartYValue(box: ChartBox, value: number, min: number, max: number): number {
  const span = box.height - box.top - box.bottom;
  const t = max === min ? 0.5 : (value - min) / (max - min);
  return box.top + span * (1 - t);
}

/** Rank 1 is the top of the chart. */
export function chartYRank(box: ChartBox, rank: number, teams: number): number {
  const span = box.height - box.top - box.bottom;
  return box.top + (teams <= 1 ? span / 2 : (span * (rank - 1)) / (teams - 1));
}

/** A smooth path through the points (monotone-ish Catmull-Rom to Bezier, flattened at the turning points so it never overshoots a peak). */
export function smoothPath(points: { x: number; y: number }[]): string {
  if (!points.length) return "";
  if (points.length === 1) return `M${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  const f = (n: number) => n.toFixed(1);
  let d = `M${f(points[0].x)} ${f(points[0].y)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const flat1 = (p1.y - p0.y) * (p2.y - p1.y) <= 0;
    const flat2 = (p2.y - p1.y) * (p3.y - p2.y) <= 0;
    const c1y = flat1 ? p1.y : p1.y + (p2.y - p0.y) / 6;
    const c2y = flat2 ? p2.y : p2.y - (p3.y - p1.y) / 6;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6;
    d += ` C${f(Math.min(c1x, p2.x))} ${f(c1y)} ${f(Math.max(c2x, p1.x))} ${f(c2y)} ${f(p2.x)} ${f(p2.y)}`;
  }
  return d;
}

/** Where the luck gauge's inner (actual) and outer (expected) arcs end, as 0..1 of a half circle. */
export function gaugeFraction(value: number, max: number): number {
  return max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
}

/** `final` with every number in it scaled to `t` (0..1) of its value, keeping the shape ("10-4", "1,684", "+38.5"): the count-up frame. */
export function wrappedCountText(final: string, t: number): string {
  const k = Math.max(0, Math.min(1, t));
  return final.replace(/\d[\d,]*(\.\d+)?/g, (m) => {
    const target = Number(m.replace(/,/g, ""));
    const decimals = m.includes(".") ? m.split(".")[1].length : 0;
    const v = (target * k).toFixed(decimals);
    return m.includes(",") ? Number(v).toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : v;
  });
}

/** Total length of a polyline, for the app's stroke-dash line draw (the smooth curve is a touch longer, so callers pad it). */
export function polylineLength(points: { x: number; y: number }[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return total;
}
