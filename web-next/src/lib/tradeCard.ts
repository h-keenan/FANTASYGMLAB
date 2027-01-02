// Twin file: web-next/src/lib/tradeCard.ts and mobile/src/lib/tradeCard.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// The facts behind THE trade card (web components/ui/TradeCard.tsx, app components/TradeCard.tsx): every place that draws one deal
// (a trade idea, an offer, a Fantasy Sim offer, a counter, a past trade) builds its words and numbers from here, so the verdict wording,
// the value line, the side order and the totals cannot differ from page to page. Pure: no imports, no colours (the card paints
// "+400 value for you" green and a negative line muted gray, never red).

/** Sizes in px. */
export const TRADE_CARD = {
  /** Player photo and the round pick badge in a side row. */
  photo: 44,
  /** A side row is never shorter than this. */
  rowMin: 64,
  /** The verdict title. */
  title: 22,
  /** The main player's photo in a list row of ideas. */
  listPhoto: 48,
  /** The other team's crest at the top of the card. */
  crest: 32,
  /** Every button and tap target. */
  target: 44,
} as const;

/** "idea" is a deal you would propose, "offer" is one another team made to you. The same band reads differently in each. */
export type TradeKind = "idea" | "offer";

export type ValueTone = "positive" | "neutral" | "muted";

const IDEA_WORDS = {
  great: "Great trade for you",
  good: "Good trade for you",
  fair: "Fair trade",
  slight: "You pay a bit extra",
  major: "You pay too much",
} as const;

const OFFER_WORDS = {
  great: "A great offer for you",
  good: "A good offer for you",
  fair: "A fair offer",
  slight: "They offer a bit less",
  major: "They offer much less",
} as const;

type Rung = keyof typeof IDEA_WORDS;

/**
 * The verdict in words, from the label the server already sends. Every band that exists in the code maps here: the value-edge badge
 * (Favorable, Fair, Slight Overpay, Major Overpay) and the verdict ladder (Smash Accept, Accept, Fair / Preference, Counter, Decline,
 * Hard Decline). A label this table does not know gives null, so the card says nothing instead of guessing (never "fair" for a band
 * that is not).
 */
export function tradeVerdictWords(band: string | null | undefined, kind: TradeKind = "idea"): string | null {
  const key = (band ?? "").trim().toLowerCase().replace(/[\s_/-]+/g, " ");
  if (!key) return null;
  let rung: Rung | null = null;
  if (key === "smash accept" || key === "smash") rung = "great";
  else if (key === "favorable" || key === "accept" || key === "good") rung = "good";
  else if (key === "fair" || key === "fair preference" || key.startsWith("fair ")) rung = "fair";
  else if (key === "slight overpay" || key === "counter" || key === "close call") rung = "slight";
  else if (key === "major overpay" || key === "decline" || key === "hard decline") rung = "major";
  if (!rung) return null;
  return (kind === "offer" ? OFFER_WORDS : IDEA_WORDS)[rung];
}

function finite(n: number | null | undefined): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

/** A whole number with thousands commas: "1,700". */
export function tradeNumber(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

export interface TradeValueLine {
  text: string;
  tone: ValueTone;
}

/** "+400 value for you" (green), "-60 value for you" (muted gray, never red), "Even value" at zero; null when the number is missing. */
export function tradeValueLine(net: number | null | undefined): TradeValueLine | null {
  if (!finite(net)) return null;
  const whole = Math.round(net);
  if (whole > 0) return { text: `+${tradeNumber(whole)} value for you`, tone: "positive" };
  if (whole < 0) return { text: `-${tradeNumber(Math.abs(whole))} value for you`, tone: "muted" };
  return { text: "Even value", tone: "neutral" };
}

/** The side total ("1,700"): only when EVERY asset has a value, so a pick without one never makes the total read too low. Null otherwise. */
export function tradeSideTotal(values: readonly (number | null | undefined)[]): string | null {
  if (values.length === 0) return null;
  let sum = 0;
  for (const v of values) {
    if (!finite(v)) return null;
    sum += v;
  }
  return tradeNumber(sum);
}

export interface TradeSideLabels {
  get: string;
  send: string;
}

/** "You get" / "You send", or the two team names for a deal between other teams ("Harbor Foxes get"; `past` for a deal already made: "Harbor Foxes got", "You got", "You sent"). */
export function tradeSideLabels(perspective?: { getTeam?: string | null; sendTeam?: string | null } | null, past = false): TradeSideLabels {
  const getTeam = (perspective?.getTeam ?? "").trim();
  const sendTeam = (perspective?.sendTeam ?? "").trim();
  return {
    get: getTeam ? `${getTeam} ${past ? "got" : "get"}` : past ? "You got" : "You get",
    send: sendTeam ? `${sendTeam} ${past ? "got" : "get"}` : past ? "You sent" : "You send",
  };
}

/** Joins the quiet facts under a name or a note ("3-6, needs a running back"); empty parts leave. */
export function tradeJoin(parts: readonly (string | null | undefined)[], sep = ", "): string | null {
  const text = parts
    .map((p) => (p ?? "").trim())
    .filter(Boolean)
    .join(sep);
  return text || null;
}

export interface TradeListRowText {
  /** "Get Cole Hart" */
  get: string | null;
  /** "Send Sam Rivers, Ty Boone" */
  send: string | null;
}

/** The two lines of a list row: what you get (the main player first) and what you send. A side with no names leaves its line out. */
export function tradeListRowText(getNames: readonly (string | null | undefined)[], sendNames: readonly (string | null | undefined)[]): TradeListRowText {
  const clean = (xs: readonly (string | null | undefined)[]) => xs.map((x) => (x ?? "").trim()).filter(Boolean);
  const g = clean(getNames);
  const s = clean(sendNames);
  return { get: g.length ? `Get ${g.join(", ")}` : null, send: s.length ? `Send ${s.join(", ")}` : null };
}

/** The value at the right of a list row: the signed number, or null when it is missing ("Even" reads "0"). */
export function tradeListValue(net: number | null | undefined): { text: string; tone: ValueTone } | null {
  if (!finite(net)) return null;
  const whole = Math.round(net);
  if (whole > 0) return { text: `+${tradeNumber(whole)}`, tone: "positive" };
  if (whole < 0) return { text: `-${tradeNumber(Math.abs(whole))}`, tone: "muted" };
  return { text: "0", tone: "neutral" };
}

/** One quiet line under the reason: the confidence and any caution, joined. */
export function tradeQuietLine(parts: readonly (string | null | undefined)[]): string | null {
  return tradeJoin(parts, " · ");
}
