import { describe, expect, it } from "vitest";

import { NEWS_COPY, buildNewsFeed, newsAnchorLine, newsBucket, newsEventLabel, newsEventTone, newsStoryPlayers, newsStoryView, type NewsFeedItem } from "./newsFeedView";

const NOW = new Date(2026, 5, 15, 12, 0, 0).getTime();
const ts = (hoursAgo: number) => (NOW - hoursAgo * 3600_000) / 1000;
const item = (overrides: Partial<NewsFeedItem> = {}): NewsFeedItem => ({
  title: "Limited in practice",
  link: "https://example.com/a",
  source: "ESPN",
  summary: "The team has not ruled him out.",
  published_ts: ts(2),
  event_type: "injury/status",
  speculative: false,
  matched_player: "Aaron Receiver",
  matched_player_id: "7",
  matched_player_position: "WR",
  matched_player_team: "TM",
  ...overrides,
});

describe("newsFeedView", () => {
  it("labels event types in sentence case and tones an injury amber, never red", () => {
    expect(newsEventLabel("injury/status")).toBe("Injury");
    expect(newsEventLabel("transaction")).toBe("Roster move");
    expect(newsEventLabel("role/depth chart")).toBe("Role");
    expect(newsEventLabel("off-field/drama")).toBe("Off the field");
    expect(newsEventLabel(null)).toBe("Update");
    expect(newsEventTone("injury/status")).toBe("caution");
    expect(newsEventTone("transaction")).toBe("accent");
    expect(newsEventTone("role/depth chart")).toBe("positive");
    expect(newsEventTone("off-field/drama")).toBe("neutral");
  });

  it("builds the source, time and also-reported anchor line", () => {
    expect(newsAnchorLine(item({ also_reported_by: [{ source: "Rotoworld", link: null }, { source: "The Athletic", link: null }] }), NOW)).toBe("ESPN · 2h ago · also reported by Rotoworld, The Athletic");
    expect(newsAnchorLine(item({ source: null, published_ts: null }), NOW)).toBe("");
  });

  it("buckets by day", () => {
    expect(newsBucket(ts(2), NOW)).toBe("Today");
    expect(newsBucket(ts(24), NOW)).toBe("Yesterday");
    expect(newsBucket(ts(24 * 5), NOW)).toBe("Earlier");
    expect(newsBucket(null, NOW)).toBe("Earlier");
  });

  it("returns both players of a two-player story, one for a single match, none otherwise", () => {
    const two = item({
      matched_players: [
        { matched_player: "P. Tightend", matched_player_id: "1", matched_player_position: "TE", matched_player_team: "AAA" },
        { matched_player: "D. Backup", matched_player_id: "2", matched_player_position: "RB", matched_player_team: "BBB" },
      ],
    });
    expect(newsStoryPlayers(two).map((p) => p.id)).toEqual(["1", "2"]);
    expect(newsStoryPlayers(item()).map((p) => p.id)).toEqual(["7"]);
    expect(newsStoryPlayers(item({ matched_player: null }))).toEqual([]);
  });

  it("tags an unconfirmed story and keeps headline and summary whole", () => {
    const long = "word ".repeat(80).trim();
    const story = newsStoryView(item({ speculative: true, title: long, summary: long }), { index: 0, onRoster: false, nowMs: NOW });
    expect(story.tags.map((t) => t.label)).toEqual(["Injury", "Unconfirmed"]);
    expect(story.title).toBe(long);
    expect(story.summary).toBe(long);
  });

  it("makes the hero the first roster story about one player, roster stories first, grouped by day", () => {
    const view = buildNewsFeed({
      roster: [{ item: item(), impact: "Check his status before lineups lock." }],
      league: [item({ link: "https://example.com/b", title: "Older", published_ts: ts(30), event_type: "transaction", matched_player: null }), item({ link: "https://example.com/c", title: "Today league", published_ts: ts(1) })],
      nowMs: NOW,
    });
    expect(view.hero?.onRoster).toBe(true);
    expect(view.hero?.impact).toBe("Check his status before lineups lock.");
    expect(view.sections.map((s) => s.label)).toEqual(["Today", "Yesterday"]);
    expect(view.sections[0].stories.map((s) => s.title)).toEqual(["Today league"]);
  });

  it("has no hero when nothing on your roster has news", () => {
    expect(buildNewsFeed({ roster: [], league: [item()], nowMs: NOW }).hero).toBeNull();
  });

  it("never uses an em-dash or red in its copy", () => {
    for (const text of Object.values(NEWS_COPY)) expect(text.includes("\u2014")).toBe(false);
    for (const type of ["injury/status", "transaction", "role/depth chart", "off-field/drama", null]) {
      expect(newsEventLabel(type).includes("\u2014")).toBe(false);
      expect(String(newsEventTone(type))).not.toMatch(/danger|risk|red/);
    }
  });
});
