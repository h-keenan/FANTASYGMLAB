import { newsPlayerKey, type DigestItem } from "./newsDigest.ts";
import { shortPlayerName } from "./playerNameDisplay.ts";
import type { TagTone } from "./uiPrimitives.ts";

/**
 * Shared view logic for the News feed (hero story for a player on your roster, then photo rows grouped under Today and
 * Yesterday). Byte-identical twin on web and mobile (scripts/check_lib_twins.mjs). Sentence case everywhere, middle dots,
 * never an em-dash. Colour rule: an injury is amber (never red), nothing here is ever red.
 */

export const NEWS_COPY = {
  title: "News",
  sectionNfl: "NFL",
  sectionLeague: "My league",
  onRoster: "On your roster",
  unconfirmed: "Unconfirmed",
  alsoReportedBy: "also reported by",
} as const;

export interface NewsStoryPlayer {
  id: string | null;
  name: string;
  position: string | null;
  team: string | null;
  tier: string | null;
}

/** The slice of a news or alert item the feed reads. */
export interface NewsFeedItem extends DigestItem {
  also_reported_by?: Array<{ source: string | null; link: string | null }>;
  matched_players?: Array<{
    matched_player: string | null;
    matched_player_id: string | null;
    matched_player_position: string | null;
    matched_player_team: string | null;
  }> | null;
}

export interface NewsStoryTag {
  label: string;
  tone: TagTone;
}

export interface NewsStoryView {
  key: string;
  /** The headline, in full (never clamped). */
  title: string;
  /** The summary, in full (never clamped). */
  summary: string | null;
  link: string | null;
  tags: NewsStoryTag[];
  eventTag: NewsStoryTag | null;
  /** "ESPN · 2h ago · also reported by Rotoworld, The Athletic". */
  anchor: string;
  players: NewsStoryPlayer[];
  onRoster: boolean;
  /** What the story means for your roster (roster stories only). */
  impact: string | null;
}

const EVENT_LABELS: Record<string, string> = {
  "injury/status": "Injury",
  transaction: "Roster move",
  "role/depth chart": "Role",
  "off-field/drama": "Off the field",
};

/** Sentence-case label for an event type ("Injury", "Roster move", "Role", "Off the field"). */
export function newsEventLabel(eventType: string | null | undefined): string {
  if (!eventType) return "Update";
  const known = EVENT_LABELS[eventType];
  if (known) return known;
  const flat = eventType.split("/").join(" ").trim().toLowerCase();
  return flat ? flat.charAt(0).toUpperCase() + flat.slice(1) : "Update";
}

/** Tag tone for an event type. Injury is amber (caution), never red. */
export function newsEventTone(eventType: string | null | undefined): TagTone {
  if (eventType === "injury/status") return "caution";
  if (eventType === "transaction") return "accent";
  if (eventType === "role/depth chart") return "positive";
  return "neutral";
}

export function newsAgo(publishedTs: number | null | undefined, nowMs: number = Date.now()): string {
  if (!publishedTs) return "";
  const seconds = nowMs / 1000 - publishedTs;
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

export type NewsBucket = "Today" | "Yesterday" | "Earlier";
const BUCKET_ORDER: NewsBucket[] = ["Today", "Yesterday", "Earlier"];

export function newsBucket(publishedTs: number | null | undefined, nowMs: number = Date.now()): NewsBucket {
  if (!publishedTs) return "Earlier";
  const now = new Date(nowMs);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfYesterday = new Date(startOfToday);
  startOfYesterday.setDate(startOfYesterday.getDate() - 1);
  const published = new Date(publishedTs * 1000);
  if (published >= startOfToday) return "Today";
  if (published >= startOfYesterday) return "Yesterday";
  return "Earlier";
}

/** "ESPN · 2h ago · also reported by Rotoworld, The Athletic": the one quiet line under a story. */
export function newsAnchorLine(item: NewsFeedItem, nowMs: number = Date.now()): string {
  const also = (item.also_reported_by ?? []).map((other) => other.source).filter((s): s is string => Boolean(s));
  return [item.source, newsAgo(item.published_ts, nowMs), also.length > 0 ? `${NEWS_COPY.alsoReportedBy} ${also.join(", ")}` : null]
    .filter((bit): bit is string => Boolean(bit))
    .join(" · ");
}

/** The players a story is about: both of a two-player story, else the one matched player, else nobody. */
export function newsStoryPlayers(item: NewsFeedItem): NewsStoryPlayer[] {
  if (Array.isArray(item.matched_players) && item.matched_players.length === 2) {
    return item.matched_players
      .filter((entry) => Boolean(entry?.matched_player))
      .map((entry) => ({
        id: entry.matched_player_id ?? null,
        name: entry.matched_player as string,
        position: entry.matched_player_position ?? null,
        team: entry.matched_player_team ?? null,
        tier: null,
      }));
  }
  if (item.matched_player) {
    return [
      {
        id: item.matched_player_id ?? null,
        name: item.matched_player,
        position: item.matched_player_position ?? null,
        team: item.matched_player_team ?? null,
        tier: item.matched_player_tier ?? null,
      },
    ];
  }
  return [];
}

/** "J. Smith and A. Jones" for a two-player story headline fallback; one name otherwise. */
export function newsPlayerNames(players: readonly NewsStoryPlayer[]): string {
  return players.map((p) => shortPlayerName(p.name)).join(" and ");
}

export function newsStoryView(
  item: NewsFeedItem,
  opts: { index: number; onRoster: boolean; impact?: string | null; nowMs?: number },
): NewsStoryView {
  const eventTag = item.event_type ? { label: newsEventLabel(item.event_type), tone: newsEventTone(item.event_type) } : null;
  const tags: NewsStoryTag[] = [];
  if (eventTag) tags.push(eventTag);
  if (item.speculative) tags.push({ label: NEWS_COPY.unconfirmed, tone: "neutral" });
  return {
    key: item.link ?? `${item.title ?? "story"}-${item.published_ts ?? 0}-${opts.index}`,
    title: item.title ?? "",
    summary: item.summary ?? null,
    link: item.link ?? null,
    tags,
    eventTag,
    anchor: newsAnchorLine(item, opts.nowMs),
    players: newsStoryPlayers(item),
    onRoster: opts.onRoster,
    impact: opts.onRoster ? opts.impact ?? null : null,
  };
}

export interface NewsFeedSection {
  label: NewsBucket;
  stories: NewsStoryView[];
}

export interface NewsFeedView {
  /** The one hero: the newest story about a single player on your roster, or null when there is none. */
  hero: NewsStoryView | null;
  sections: NewsFeedSection[];
}

/**
 * Hero plus Today / Yesterday sections. Roster stories come first (feed order is kept inside each group), so within a
 * day your players lead. A story about the hero player is never repeated below it.
 */
export function buildNewsFeed(input: {
  roster: ReadonlyArray<{ item: NewsFeedItem; impact?: string | null }>;
  league: readonly NewsFeedItem[];
  nowMs?: number;
}): NewsFeedView {
  const nowMs = input.nowMs ?? Date.now();
  const all: Array<{ story: NewsStoryView; ts: number | null; roster: boolean }> = [
    ...input.roster.map((entry, index) => ({ story: newsStoryView(entry.item, { index, onRoster: true, impact: entry.impact, nowMs }), ts: entry.item.published_ts, roster: true })),
    ...input.league.map((item, index) => ({ story: newsStoryView(item, { index: input.roster.length + index, onRoster: false, nowMs }), ts: item.published_ts, roster: false })),
  ];
  const heroIndex = all.findIndex((entry) => entry.roster && entry.story.players.length === 1);
  const hero = heroIndex >= 0 ? all[heroIndex].story : null;
  const rest = all.filter((_, index) => index !== heroIndex);
  const sections: NewsFeedSection[] = [];
  for (const label of BUCKET_ORDER) {
    const stories = rest.filter((entry) => newsBucket(entry.ts, nowMs) === label).map((entry) => entry.story);
    if (stories.length > 0) sections.push({ label, stories });
  }
  return { hero, sections };
}

/** True when the item's player is one of `keys` (player ids or lowercased names of your roster). */
export function newsIsRosterItem(item: DigestItem, keys: ReadonlySet<string>): boolean {
  const key = newsPlayerKey(item);
  return Boolean(key && keys.has(key));
}
