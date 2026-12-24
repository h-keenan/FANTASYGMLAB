/**
 * View-model for the My Leagues rows (Continue in hero, All leagues rows). Byte-identical twin on web and mobile
 * (scripts/check_lib_twins.mjs), no imports: both platforms show the same facts in the same order with the same copy.
 */

export const LEAGUE_ROW_COPY = {
  continueIn: "Continue in",
  openLeague: "Open league",
  allLeagues: "All leagues",
  myLeagues: "My leagues",
  record: "Record",
  rank: "Rank",
  news: "News",
  topAdd: "Top add",
  topAsset: "Top asset",
  tradeIdea: "Trade idea",
  teamNeed: "Team need",
  addAction: "Add",
} as const;

export interface ContinueInStat {
  key: "record" | "rank" | "news";
  value: string;
  label: string;
}

/**
 * The tiles under the Continue in header. Only facts that exist are shown (an 0-0 league has no rank yet, so the
 * Rank tile is omitted rather than invented).
 */
export function continueInStats(input: {
  record?: string | null;
  rank?: string | null;
  teamCount?: number | null;
  newsCount?: number | null;
  injuryCount?: number | null;
}): ContinueInStat[] {
  const stats: ContinueInStat[] = [];
  if (input.record) stats.push({ key: "record", value: input.record, label: LEAGUE_ROW_COPY.record });
  if (input.rank) {
    const [place] = input.rank.split(" of ");
    stats.push({
      key: "rank",
      value: place,
      label: input.teamCount && input.teamCount > 0 ? `of ${input.teamCount} teams` : LEAGUE_ROW_COPY.rank,
    });
  }
  const alerts = Math.max(0, input.newsCount ?? 0) + Math.max(0, input.injuryCount ?? 0);
  if (alerts > 0) stats.push({ key: "news", value: String(alerts), label: alerts === 1 ? "News item" : "News items" });
  return stats;
}

/** "Your team . 2-4 . 9th of 12": the one-line sub text of a league row. */
export function leagueRowSub(parts: ReadonlyArray<string | null | undefined>): string {
  return parts
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" · ");
}

/**
 * League status as a Tag: playoff language is positive, anything else stays neutral. Missing the line ("Outside playoff
 * line") also names the playoffs but is not good news, so it stays neutral.
 */
export function leagueStatusTone(status: string | null | undefined): "positive" | "neutral" {
  const text = status ?? "";
  if (/outside|out of|bubble/i.test(text)) return "neutral";
  return /playoff|clinch|first place|leading/i.test(text) ? "positive" : "neutral";
}

/**
 * The short, one-line label of the status pill. The server sends sentences ("Playoff seed #3", "On the bubble",
 * "Outside playoff line"); a pill never wraps, so they shorten to "Playoffs", "Bubble" and "Out". Anything else is shown
 * as sent.
 */
export function leagueStatusLabel(status: string | null | undefined): string {
  const text = (status ?? "").trim();
  if (!text) return "";
  if (/outside|out of/i.test(text)) return "Out";
  if (/bubble/i.test(text)) return "Bubble";
  if (/playoff|clinch/i.test(text)) return "Playoffs";
  return text;
}

/** The news and injuries row of a league glance card: "News", "2 news items, 1 injured player", total "3". */
export function leagueNewsRow(input: { newsCount?: number | null; injuryCount?: number | null }): {
  title: string;
  subtitle: string;
  value: string;
  hasInjury: boolean;
} {
  const news = Math.max(0, input.newsCount ?? 0);
  const injured = Math.max(0, input.injuryCount ?? 0);
  return {
    title: LEAGUE_ROW_COPY.news,
    subtitle: `${news} news ${news === 1 ? "item" : "items"}, ${injured} injured ${injured === 1 ? "player" : "players"}`,
    value: String(news + injured),
    hasInjury: injured > 0,
  };
}
