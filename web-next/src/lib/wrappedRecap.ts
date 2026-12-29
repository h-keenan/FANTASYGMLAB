// Season Wrapped, the four recap slides (Trades, Waiver wire, Draft class, Manager type) for a real league: the server's cards
// (modules/wrapped_real_recap.py) turned into display bodies with every headline and number already formatted. Pure: web and the app
// keep byte-identical copies (scripts/check_lib_twins.mjs, scripts/check_wrapped_copy.mjs).
//
// Rules: a slide exists only when its card carries real numbers. A missing optional field drops its row, never a zero or a blank box.
// A headline only says what the numbers say (a trade that lost points never reads as a win). The sim decks reuse the card ids
// "trades", "waiver" and "persona" with other data, so each builder first checks the recap shape and ignores anything else.

import { formatMoney } from "./money";
import {
  wrappedFmt,
  wrappedGradeTone,
  wrappedNum,
  wrappedOrdinal,
  wrappedShortName,
  wrappedSigned,
  type WrappedCard,
  type WrappedPlayer,
  type WrappedTone,
} from "./wrapped";

export type RecapTint = "trades" | "waiver" | "draft" | "persona";

export const RECAP_COPY = {
  got: "You got",
  gave: "You gave",
  moreSuffix: "more",
  tradesTiles: { made: "made", gained: "gained you points" },
  tradeCaptionGain: "points gained since week",
  tradeCaptionLoss: "points lost since week",
  tradeCaptionEven: "points since week",
  tradePicksOnly: "Trades with only picks are not counted in points.",
  tradeIncomplete: "Some weeks could not be loaded, so a trade may be missing.",
  waiverRank: "most waiver points in your league",
  gotAwayLead: "The one that got away",
  draftFoot: "Keepers are not graded.",
  personaLoyalty: "Loyalty",
  personaRunnerUp: "Runner-up",
  personaIncomplete: "Some trades and adds could not be loaded.",
  radarLabel: "How you manage, against your league",
  shareCard: "Share this card",
} as const;

export interface RecapTile {
  value: string;
  label: string;
}

/** One side of a trade: a player (with a headshot) or a draft pick (text only). */
export interface RecapAsset {
  player: WrappedPlayer | null;
  name: string;
  meta: string | null;
}

export interface RecapTradesBody {
  kind: "recapTrades";
  photo: WrappedPlayer | null;
  hero: string | null;
  heroTone: WrappedTone;
  caption: string | null;
  got: RecapAsset[];
  gave: RecapAsset[];
  tiles: RecapTile[];
  note: string | null;
}

export interface RecapPickupRow {
  player: WrappedPlayer;
  meta: string;
  value: string;
  /** 0..1 of the best pickup's points; null when there is nothing to scale against. */
  fraction: number | null;
}

export interface RecapWaiverBody {
  kind: "recapWaiver";
  photos: WrappedPlayer[];
  rows: RecapPickupRow[];
  tiles: RecapTile[];
  gotAway: string | null;
}

export interface RecapDraftRow {
  player: WrappedPlayer;
  meta: string;
  grade: string | null;
  gradeTone: WrappedTone;
  fraction: number | null;
}

export interface RecapDraftBody {
  kind: "recapDraft";
  photo: WrappedPlayer;
  hero: string | null;
  caption: string | null;
  grade: string | null;
  gradeTone: WrappedTone;
  rows: RecapDraftRow[];
  foot: string | null;
}

export interface RecapAxis {
  key: string;
  label: string;
  /** 0..1 percentile among the league's managers. */
  value: number;
}

export interface RecapFact {
  title: string;
  sub: string | null;
}

export interface RecapPersonaBody {
  kind: "recapPersona";
  name: string;
  runnerUp: string | null;
  axes: RecapAxis[];
  facts: RecapFact[];
  note: string | null;
}

export type RecapBody = RecapTradesBody | RecapWaiverBody | RecapDraftBody | RecapPersonaBody;

export interface RecapSlide {
  key: string;
  label: string;
  tint: RecapTint;
  header: { eyebrow: string; title: string; subtitle: string | null };
  body: RecapBody;
  cardId: string | null;
}

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function playerOf(value: unknown): WrappedPlayer | null {
  const p = rec(value);
  if (typeof p.id !== "string" || typeof p.name !== "string" || !p.name.trim()) return null;
  return { id: p.id, headshot_id: typeof p.headshot_id === "string" ? p.headshot_id : null, name: p.name, pos: typeof p.pos === "string" ? p.pos : "", team: typeof p.team === "string" ? p.team : "" };
}

function metaOf(p: WrappedPlayer): string | null {
  return [p.pos, p.team].filter(Boolean).join(" · ") || null;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function usable(card: WrappedCard | null | undefined): Record<string, unknown> | null {
  return card && !card.locked && card.data ? card.data : null;
}

// ---------------------------------------------------------------- shape checks (the sim decks use some of these ids too)

export function isRecapTrades(card: WrappedCard | null | undefined): boolean {
  const d = usable(card);
  if (!d || wrappedNum(d.count) === null) return false;
  const best = d.best;
  return best == null || (typeof best === "object" && typeof rec(best).grade !== "string");
}

export function isRecapWaiver(card: WrappedCard | null | undefined): boolean {
  const d = usable(card);
  return !!d && Array.isArray(d.pickups);
}

export function isRecapPersona(card: WrappedCard | null | undefined): boolean {
  const d = usable(card);
  return !!d && typeof d.key === "string" && !!d.axes && typeof d.axes === "object" && !Array.isArray(d.axes);
}

// ---------------------------------------------------------------- trades

function assetsOf(players: unknown, picks: unknown): RecapAsset[] {
  const out: RecapAsset[] = [];
  for (const raw of Array.isArray(players) ? players : []) {
    const p = playerOf(raw);
    if (p) out.push({ player: p, name: wrappedShortName(p.name), meta: metaOf(p) });
  }
  for (const raw of Array.isArray(picks) ? picks : []) {
    const label = rec(raw).label;
    if (typeof label === "string" && label.trim()) out.push({ player: null, name: label.trim(), meta: null });
  }
  return out;
}

function tradesHeadline(count: number, net: number | null, future: boolean, partial: boolean): string {
  if (net === null) return `You made ${plural(count, "trade", "trades")}`;
  if (net > 0) return future ? "Your best trade added points" : "You won your best trade";
  if (net < 0) return count === 1 ? (partial ? "Your trade has cost points so far" : "Your trade cost points") : "Even your best trade cost points";
  return "Your best trade broke even on points";
}

export function recapTradesSlide(card: WrappedCard, partial: boolean): RecapSlide | null {
  const d = usable(card);
  if (!d || !isRecapTrades(card)) return null;
  const count = wrappedNum(d.count);
  if (count === null || count < 1) return null;
  const measured = wrappedNum(d.measured) ?? 0;
  const gained = wrappedNum(d.gained) ?? 0;
  const best = d.best && typeof d.best === "object" ? rec(d.best) : null;
  const net = best ? wrappedNum(best.net) : null;
  const week = best ? wrappedNum(best.week) : null;
  const future = !!best && best.future_assets === true;
  const got = best ? assetsOf(best.got, best.got_picks) : [];
  const gave = best ? assetsOf(best.gave, best.gave_picks) : [];
  const gotPlayer = best ? (Array.isArray(best.got) ? best.got : []).map(playerOf).find((p): p is WrappedPlayer => p !== null) ?? null : null;
  const showHero = net !== null && week !== null;
  const tiles: RecapTile[] = [{ value: String(count), label: `${count === 1 ? "trade" : "trades"} ${RECAP_COPY.tradesTiles.made}` }];
  if (measured > 1 && gained >= 0 && gained <= measured) tiles.push({ value: `${gained} of ${measured}`, label: RECAP_COPY.tradesTiles.gained });
  const caption = showHero ? `${net > 0 ? RECAP_COPY.tradeCaptionGain : net < 0 ? RECAP_COPY.tradeCaptionLoss : RECAP_COPY.tradeCaptionEven} ${week}` : null;
  return {
    key: "recap-trades",
    label: "Trades",
    tint: "trades",
    header: { eyebrow: card.eyebrow || "TRADES", title: tradesHeadline(count, net, future, partial), subtitle: card.sub },
    body: {
      kind: "recapTrades",
      photo: showHero ? gotPlayer : null,
      hero: showHero ? wrappedSigned(net) : null,
      heroTone: net !== null && net > 0 ? "good" : "neutral",
      caption,
      got,
      gave,
      tiles,
      note: net === null ? RECAP_COPY.tradePicksOnly : d.complete === false ? RECAP_COPY.tradeIncomplete : null,
    },
    cardId: null,
  };
}

// ---------------------------------------------------------------- waiver wire

export function recapWaiverSlide(card: WrappedCard, partial: boolean): RecapSlide | null {
  const d = usable(card);
  if (!d || !isRecapWaiver(card)) return null;
  const faab = d.faab && typeof d.faab === "object" ? rec(d.faab) : null;
  const rows: RecapPickupRow[] = [];
  for (const raw of d.pickups as unknown[]) {
    const r = rec(raw);
    const p = playerOf(r.player);
    const pts = wrappedNum(r.pts);
    if (!p || pts === null) continue;
    const week = wrappedNum(r.week);
    const bid = wrappedNum(r.bid);
    const bits = [week !== null ? `Week ${week}` : null, bid !== null ? `${formatMoney(Math.round(bid))} bid` : faab ? "free" : null].filter(Boolean);
    rows.push({ player: p, meta: bits.join(" · "), value: wrappedFmt(pts), fraction: null });
  }
  const total = wrappedNum(d.total_pts);
  if (!rows.length || total === null) return null;
  const top = Math.max(...rows.map((r) => Number(r.value)));
  const sized = rows.map((r) => ({ ...r, fraction: top > 0 && Number(r.value) > 0 ? Math.min(1, Number(r.value) / top) : null }));
  const count = wrappedNum(d.pickup_count) ?? rows.length;
  const tiles: RecapTile[] = [];
  const rank = wrappedNum(d.rank);
  const teams = wrappedNum(d.teams);
  if (rank !== null && teams !== null && teams >= 2 && rank >= 1 && rank <= teams) tiles.push({ value: wrappedOrdinal(rank), label: RECAP_COPY.waiverRank });
  const spent = faab ? wrappedNum(faab.spent) : null;
  const budget = faab ? wrappedNum(faab.budget) : null;
  if (spent !== null && budget !== null && spent > 0 && budget > 0) tiles.push({ value: formatMoney(Math.round(spent)), label: `of ${formatMoney(Math.round(budget))} spent on waivers` });
  const away = d.got_away && typeof d.got_away === "object" ? rec(d.got_away) : null;
  const awayPlayer = away ? playerOf(away.player) : null;
  const awayPts = away ? wrappedNum(away.pts) : null;
  const awayWeek = away ? wrappedNum(away.week_dropped) : null;
  const gotAway = awayPlayer && awayPts !== null && awayPts > 0 ? `${RECAP_COPY.gotAwayLead}: you dropped ${wrappedShortName(awayPlayer.name)}${awayWeek !== null ? ` in week ${awayWeek}` : ""}. He scored ${wrappedFmt(awayPts)} for someone else.` : null;
  const title =
    total > 0
      ? `Your waiver ${count === 1 ? "pickup" : "pickups"} ${partial ? (count === 1 ? "has scored" : "have scored") : "scored"} ${wrappedFmt(total)} points`
      : `Your waiver ${count === 1 ? "pickup" : "pickups"} did not add points`;
  return {
    key: "recap-waiver",
    label: "Waiver wire",
    tint: "waiver",
    header: { eyebrow: card.eyebrow || "WAIVER WIRE", title, subtitle: card.sub },
    body: { kind: "recapWaiver", photos: sized.slice(0, 3).map((r) => r.player), rows: sized, tiles, gotAway },
    cardId: null,
  };
}

/** The waiver photo cluster, top pickup big in the middle: 2nd, 1st, 3rd (with two: 2nd, 1st; with one: just the 1st). */
export function recapTrio(photos: WrappedPlayer[]): { player: WrappedPlayer; big: boolean }[] {
  const [first, second, third] = photos;
  if (!first) return [];
  return [second, first, third].filter((p): p is WrappedPlayer => !!p).map((p) => ({ player: p, big: p === first }));
}

// ---------------------------------------------------------------- draft class

function draftHeadline(best: Record<string, unknown>, auction: boolean): string {
  const score = wrappedNum(best.score);
  const grade = typeof best.grade === "string" ? best.grade : "";
  const round = wrappedNum(best.round);
  if (score !== null && score > 0) return auction ? "Your best bid beat its price" : round !== null ? `Your round ${round} pick beat its slot` : "Your best pick beat its slot";
  if (grade === "D" || grade === "F") return "Your best pick has not paid off yet";
  return "Your best pick finished near its slot";
}

export function recapDraftSlide(card: WrappedCard): RecapSlide | null {
  const d = usable(card);
  if (!d || card.id !== "draft") return null;
  const best = rec(d.best);
  const photo = playerOf(best.player);
  const finish = wrappedNum(best.finish);
  if (!photo || finish === null) return null;
  const auction = d.type === "auction";
  const label = typeof best.label === "string" && best.label ? best.label : null;
  const overall = wrappedNum(best.overall);
  const cost = wrappedNum(best.cost);
  const hero = auction ? (cost !== null ? formatMoney(Math.round(cost)) : null) : label ? `Pick ${label}` : overall !== null ? `Pick ${overall}` : null;
  const slotText = (r: Record<string, unknown>): string | null => {
    const l = typeof r.label === "string" && r.label ? r.label : null;
    const o = wrappedNum(r.overall);
    const c = wrappedNum(r.cost);
    return auction ? (c !== null ? formatMoney(Math.round(c)) : null) : l ? `Pick ${l}` : o !== null ? `Pick ${o}` : null;
  };
  const finishText = (r: Record<string, unknown>): string | null => {
    const f = wrappedNum(r.finish);
    const p = typeof r.position === "string" ? r.position : "";
    return f === null ? null : `finished ${wrappedOrdinal(f)}${p ? ` at ${p}` : ""}`;
  };
  const ranked = [best, ...(Array.isArray(d.others) ? d.others : []).map(rec)];
  const top = Math.max(0, ...ranked.map((r) => wrappedNum(r.pts) ?? 0));
  const rows: RecapDraftRow[] = [];
  for (const raw of Array.isArray(d.others) ? d.others : []) {
    const r = rec(raw);
    const p = playerOf(r.player);
    if (!p) continue;
    const pts = wrappedNum(r.pts);
    const grade = typeof r.grade === "string" && r.grade ? r.grade : null;
    rows.push({ player: p, meta: [slotText(r), finishText(r)].filter(Boolean).join(" · "), grade, gradeTone: grade ? wrappedGradeTone(grade) : "neutral", fraction: pts !== null && pts > 0 && top > 0 ? Math.min(1, pts / top) : null });
  }
  const grade = typeof best.grade === "string" && best.grade ? best.grade : null;
  const graded = wrappedNum(d.graded);
  const total = wrappedNum(d.picks_total);
  const kept = wrappedNum(d.kept) ?? 0;
  const foot = graded !== null && total !== null && total >= graded && graded > 0 ? `${graded} of ${plural(total, "pick", "picks")} graded${kept > 0 ? `. ${RECAP_COPY.draftFoot}` : ""}` : null;
  return {
    key: "recap-draft",
    label: "Draft class",
    tint: "draft",
    header: { eyebrow: card.eyebrow || "DRAFT", title: draftHeadline(best, auction), subtitle: card.sub },
    body: {
      kind: "recapDraft",
      photo,
      hero,
      caption: `${wrappedShortName(photo.name)} ${finishText(best)}`,
      grade,
      gradeTone: grade ? wrappedGradeTone(grade) : "neutral",
      rows,
      foot,
    },
    cardId: null,
  };
}

// ---------------------------------------------------------------- manager type

const AXIS_ORDER: { key: string; label: string }[] = [
  { key: "trades", label: "Trades" },
  { key: "waivers", label: "Waivers" },
  { key: "lineups", label: "Lineups" },
  { key: "keeps", label: RECAP_COPY.personaLoyalty },
];

function pct(value: unknown): string | null {
  const n = wrappedNum(value);
  return n === null ? null : `${Math.round(n * 100)}%`;
}

function factOf(raw: unknown): RecapFact | null {
  const f = rec(raw);
  const axis = f.axis;
  const mine = wrappedNum(f.mine);
  const avg = wrappedNum(f.league_avg);
  const text = typeof f.text === "string" && f.text.trim() ? f.text.trim() : null;
  if (mine === null || avg === null) return text ? { title: text, sub: null } : null;
  if (axis === "trades") return { title: plural(mine, "trade", "trades"), sub: `league average ${wrappedFmt(avg)}` };
  if (axis === "waivers") return { title: `${mine} waiver or free agent ${mine === 1 ? "add" : "adds"}`, sub: `league average ${wrappedFmt(avg)}` };
  if (axis === "lineups") return { title: `${pct(mine)} of your best lineup`, sub: `league average ${pct(avg)}` };
  const of = wrappedNum(f.of);
  if (axis === "keeps" && of !== null) return { title: `Kept ${mine} of ${of} drafted players`, sub: `league average ${pct(avg)}` };
  return text ? { title: text, sub: null } : null;
}

export function recapPersonaSlide(card: WrappedCard): RecapSlide | null {
  const d = usable(card);
  if (!d || !isRecapPersona(card)) return null;
  const name = typeof d.name === "string" ? d.name.trim() : "";
  if (!name) return null;
  const axesRaw = rec(d.axes);
  const axes: RecapAxis[] = [];
  for (const a of AXIS_ORDER) {
    const v = wrappedNum(axesRaw[a.key]);
    if (v !== null) axes.push({ key: a.key, label: a.label, value: Math.max(0, Math.min(1, v)) });
  }
  const facts = (Array.isArray(d.facts) ? d.facts : []).map(factOf).filter((f): f is RecapFact => f !== null).slice(0, 3);
  return {
    key: "recap-persona",
    label: "Manager type",
    tint: "persona",
    header: { eyebrow: card.eyebrow || "YOUR MANAGER TYPE", title: name, subtitle: card.sub },
    body: {
      kind: "recapPersona",
      name,
      runnerUp: typeof d.runner_up === "string" && d.runner_up ? `${RECAP_COPY.personaRunnerUp}: ${d.runner_up}` : null,
      axes,
      facts,
      note: d.complete === false ? RECAP_COPY.personaIncomplete : null,
    },
    cardId: "persona",
  };
}

// ---------------------------------------------------------------- radar geometry (one definition for the web SVG and the app)

/** Corner `i` of `n` on a circle of `radius` around (cx, cy), the first corner straight up. */
export function radarPoint(cx: number, cy: number, radius: number, i: number, n: number): { x: number; y: number } {
  const angle = -Math.PI / 2 + (2 * Math.PI * i) / n;
  return { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) };
}

/** The filled shape: each axis at its value, with a small floor so a 0 still draws a visible corner. */
export function radarShape(cx: number, cy: number, radius: number, values: number[]): { x: number; y: number }[] {
  return values.map((v, i) => radarPoint(cx, cy, radius * (0.08 + 0.92 * Math.max(0, Math.min(1, v))), i, values.length));
}

export function radarPath(points: { x: number; y: number }[]): string {
  return points.length ? `${points.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ")} Z` : "";
}

/** The tint of each recap slide's background, dark theme values (the app blends them toward its background in light mode). Same four colors as web's wrappedRecap.css. */
export const RECAP_TINT_COLORS: Record<RecapTint, readonly [string, string]> = {
  trades: ["#0e3b3a", "#071a22"],
  waiver: ["#17324f", "#081321"],
  draft: ["#35244f", "#120d22"],
  persona: ["#0c4152", "#08131f"],
};
