// Shared (web + mobile twin, byte-identical, import-free): a trade sent to someone is an OFFER TO THEM, never the sender's own grade.
// The picture (web tradeCard.tsx, app TradeShareCard.tsx) and the text that travels with it read from the receiver's side: "You get" is
// what the sender gives up. Every line is a fact from the values and needs already on the sender's screen; an unsupported line is left
// out, and a deal the values say favors the sender never claims otherwise. The sender's verdict, edge, risk and counter notes stay home.

export interface PitchAsset {
  kind: "player" | "pick";
  name?: string | null;
  position?: string | null;
  score?: number | null;
  season?: number | string | null;
  round?: number | string | null;
  /** A pick's own label, used when season or round is missing. */
  label?: string | null;
}

export interface TradePitch {
  headline: string;
  /** Supported facts only; may be empty (then no "why" block is drawn). */
  lines: string[];
}

export const TRADE_OFFER_COPY = {
  kind: "Trade offer",
  get: "You get",
  send: "You send",
  why: "Why it helps you",
} as const;

/** Values this close (share of the larger side) are called even. */
const EVEN_SHARE = 0.05;
/** A two-name headline longer than this reads better as one name and "more". */
const HEADLINE_MAX = 40;

const scoreOf = (asset: PitchAsset) => Number(asset.score) || 0;
const total = (assets: readonly PitchAsset[]) => assets.reduce((sum, asset) => sum + scoreOf(asset), 0);

export function pitchPickName(asset: PitchAsset): string {
  if (asset.season && asset.round) return `${asset.season} Round ${asset.round} pick`;
  return (asset.label || "").replace(/\s*\([^)]*\)\s*$/, "") || "draft pick";
}

const assetName = (asset: PitchAsset) => (asset.kind === "pick" ? pitchPickName(asset) : (asset.name || "").trim() || "Unknown player");

/** The positions the server says this deal fills for the other team ("Fills their RB and TE hole · they're contending"). */
export function partnerNeedPositions(reason: string | null | undefined): string[] {
  const clause = (reason || "").split("·").find((part) => /^\s*fills their\b/i.test(part));
  return clause ? [...new Set(clause.match(/\b(?:QB|RB|WR|TE)\b/g) ?? [])] : [];
}

/** The best player per position. */
function bestByPosition(assets: readonly PitchAsset[]): Map<string, PitchAsset> {
  const best = new Map<string, PitchAsset>();
  for (const asset of assets) {
    if (asset.kind === "pick" || !asset.position) continue;
    const current = best.get(asset.position);
    if (!current || scoreOf(asset) > scoreOf(current)) best.set(asset.position, asset);
  }
  return best;
}

/** Leads with the best thing they get: "Get Sam Rivers", "Get Sam Rivers and Ty Boone", "Get Sam Rivers and 2 more". */
function headlineFor(incoming: readonly PitchAsset[]): string {
  const ranked = [...incoming].sort((a, b) => scoreOf(b) - scoreOf(a));
  if (!ranked.length) return TRADE_OFFER_COPY.kind;
  const named = (asset: PitchAsset) => (asset.kind === "pick" ? `a ${assetName(asset)}` : assetName(asset));
  const first = named(ranked[0]);
  if (ranked.length === 1) return `Get ${first}`;
  const both = `Get ${first} and ${named(ranked[1])}`;
  return ranked.length === 2 && both.length <= HEADLINE_MAX ? both : `Get ${first} and ${ranked.length - 1} more`;
}

/** `send` = what the sender gives, which is what the receiver of the offer gets. `partnerReason` = the server's partner_fit_reason. */
export function buildPartnerPitch(send: readonly PitchAsset[], receive: readonly PitchAsset[], partnerReason?: string | null): TradePitch {
  const gets = total(send);
  const gives = total(receive);
  const net = gets - gives;
  const larger = Math.max(gets, gives);
  const even = larger > 0 && Math.abs(net) <= larger * EVEN_SHARE;
  const incoming = bestByPosition(send);
  const outgoing = bestByPosition(receive);
  const lines: string[] = [];

  const filled = partnerNeedPositions(partnerReason).filter((pos) => incoming.has(pos));
  for (const pos of filled) lines.push(`Fills your need at ${pos}: ${assetName(incoming.get(pos)!)}`);

  let upgrade: { pos: string; gain: number; asset: PitchAsset } | null = null;
  for (const [pos, asset] of incoming) {
    const out = outgoing.get(pos);
    if (!out || filled.includes(pos)) continue;
    const gain = scoreOf(asset) - scoreOf(out);
    if (gain > 0 && (!upgrade || gain > upgrade.gain)) upgrade = { pos, gain, asset };
  }
  if (upgrade) lines.push(`Upgrade at ${upgrade.pos}: ${assetName(upgrade.asset)}`);

  if (even) lines.push("Fair value both ways");
  else if (net > 0) lines.push(`You gain ${Math.round(net).toLocaleString("en-US")} in value`);

  const picks = send.filter((asset) => asset.kind === "pick");
  if (picks.length === 1) lines.push(`Adds a ${pitchPickName(picks[0])}`);
  else if (picks.length > 1) lines.push(`Adds ${picks.length} draft picks`);

  return { headline: headlineFor(send), lines: lines.slice(0, 3) };
}

/** The offer as plain text, for a message instead of (or beside) the picture. */
export function tradeOfferText(input: { partnerName?: string | null; send: readonly PitchAsset[]; receive: readonly PitchAsset[]; partnerReason?: string | null }): string {
  const names = (assets: readonly PitchAsset[]) => assets.map(assetName).join(", ") || "nothing";
  const partner = (input.partnerName || "").trim();
  return [
    partner ? `${TRADE_OFFER_COPY.kind} for ${partner}` : TRADE_OFFER_COPY.kind,
    `${TRADE_OFFER_COPY.get}: ${names(input.send)}`,
    `${TRADE_OFFER_COPY.send}: ${names(input.receive)}`,
    ...buildPartnerPitch(input.send, input.receive, input.partnerReason).lines,
  ].join("\n");
}
