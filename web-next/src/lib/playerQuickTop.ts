// Shared (web + mobile twin, byte-identical, import-free): what the top of the Player Quick View says. The three numbers
// (Value, next game, Projected), the one advice sentence and how much of it shows at half height, and the quiet line that
// opens the Overview. Every function returns null or "—" when the answer has no data: nothing here is ever made up.

export type QuickSnap = "peek" | "full";

export interface QuickNumber {
  key: string;
  label: string;
  /** The big figure; "—" when the answer has none (the tile keeps its place, so the top never changes height). */
  value: string;
  /** The small line under it. */
  sub: string | null;
}

/** The slice of a schedule week the top reads (a ScheduleWeek fits). */
export interface QuickWeek {
  week: number;
  opponent: string | null;
  is_home: boolean | null;
  played: boolean;
  bye: boolean;
  opponent_defense_tier?: "tough" | "average" | "weak" | null;
  projection?: { status?: string; point_estimate: number | null } | null;
}

const TIER_WORD = { weak: "soft", average: "mid", tough: "tough" } as const;

/** The next unplayed week of his team's schedule, or null. */
export function upcomingWeek<T extends QuickWeek>(weeks: readonly T[] | null | undefined): T | null {
  return [...(weeks ?? [])].filter((w) => !w.played).sort((a, b) => a.week - b.week)[0] ?? null;
}

/** "vs SEA" over "Wk 10 · soft"; "BYE" on a bye week; his bye week when there is no schedule; "—" when nothing is known. */
export function nextGameNumber(weeks: readonly QuickWeek[] | null | undefined, byeWeek?: number | null): QuickNumber {
  const next = upcomingWeek(weeks);
  if (next?.bye) return { key: "next", label: "Next game", value: "BYE", sub: `Wk ${next.week}` };
  if (next?.opponent) {
    const tier = next.opponent_defense_tier ? TIER_WORD[next.opponent_defense_tier] : null;
    return { key: "next", label: "Next game", value: `${next.is_home === false ? "@" : "vs"} ${next.opponent}`, sub: tier ? `Wk ${next.week} · ${tier}` : `Wk ${next.week}` };
  }
  if (byeWeek != null && byeWeek > 0) return { key: "next", label: "Next game", value: "—", sub: `Bye wk ${byeWeek}` };
  return { key: "next", label: "Next game", value: "—", sub: null };
}

/** His projected points for that next game, from the same schedule answer. "—" without a real estimate (bye, no data). */
export function projectedNumber(weeks: readonly QuickWeek[] | null | undefined): QuickNumber {
  const estimate = upcomingWeek(weeks)?.projection?.point_estimate;
  const real = typeof estimate === "number" && Number.isFinite(estimate);
  return { key: "projected", label: "Projected", value: real ? (Math.round(estimate * 10) / 10).toFixed(1) : "—", sub: real ? "Next game" : null };
}

/** "Value" with his overall rank when there is one ("Value · #6"). */
export function valueLabelWithRank(label: string, overallRank: number | null | undefined): string {
  return typeof overallRank === "number" && overallRank > 0 ? `${label} · #${Math.round(overallRank)}` : label;
}

/** The server's one-sentence read, trimmed. Null when there is none: the top then shows no sentence at all. */
export function quickAdvice(narrative: string | null | undefined): string | null {
  const text = (narrative ?? "").replace(/\s+/g, " ").trim();
  return text ? text : null;
}

/** The Fantasy Sim's sentence, from the fields already in its answer. Null when it has nothing real to say. */
export function simAdviceSentence(player: {
  status?: "healthy" | "out" | "bye" | string | null;
  out_weeks?: number | null;
  projection?: number | null;
  next_projection?: number | null;
  projection_note?: "bye" | "out" | null;
}): string | null {
  const out = player.projection_note === "out" || player.status === "out";
  const bye = !out && (player.projection_note === "bye" || player.status === "bye");
  const oneDecimal = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
  if (out) {
    const weeks = player.out_weeks ?? 0;
    return weeks > 0 ? `Out for ${weeks} ${weeks === 1 ? "week" : "weeks"}, so he scores nothing until he is back.` : "Out this week, so he scores nothing.";
  }
  if (bye) {
    return typeof player.next_projection === "number" && player.next_projection > 0
      ? `On a bye this week. Next game he is projected for ${oneDecimal(player.next_projection)}.`
      : "On a bye this week, so he scores nothing.";
  }
  if (player.status === "healthy" && typeof player.projection === "number" && player.projection > 0) return `Healthy and projected for ${oneDecimal(player.projection)} this week.`;
  return null;
}

/**
 * The depth-chart role as it reads right after the tier on the quiet line, so the line never says the same word twice:
 * "Starter tier · Job at risk", not "Starter tier · Starter At Risk". Any other pairing keeps the role's own words.
 */
export function roleAfterTier(tier: string | null | undefined, role: string | null | undefined): string | null {
  const text = (role ?? "").trim();
  if (!text) return null;
  const tierWords = new Set((tier ?? "").toLowerCase().split(/\s+/).filter(Boolean));
  if (!text.toLowerCase().split(/\s+/).some((word) => tierWords.has(word))) return text;
  const short: Record<string, string> = { "starter at risk": "Job at risk", "elite opportunity": "Top opportunity", "buried depth": "Buried" };
  return short[text.toLowerCase()] ?? text;
}

/** The quiet line atop the Overview: the first three facts that are real, in order, without repeats. The rest are in the Profile tab. */
export function overviewFacts(facts: ReadonlyArray<string | null | undefined | false>, show = 3): string[] {
  const seen = new Set<string>();
  return facts
    .flatMap((f) => {
      const text = typeof f === "string" ? f.trim() : "";
      const key = text.toLowerCase();
      if (!text || seen.has(key)) return [];
      seen.add(key);
      return [text];
    })
    .slice(0, show);
}

/**
 * A number's caption as its parts ("Wk 10 · soft" -> ["Wk 10", "soft"]). The top draws the parts on one line with the dot; on the smallest
 * phones it stacks them and hides the dot, so a dot never ends or starts a line.
 */
export function quickLabelParts(label: string): string[] {
  return label
    .split("·")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}
