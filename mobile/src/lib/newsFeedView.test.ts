import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { NEWS_COPY, buildNewsFeed, newsAnchorLine, newsBucket, newsEventLabel, newsEventTone, newsStoryPlayers, newsStoryView, type NewsFeedItem } from './newsFeedView.ts';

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
    assert.equal(newsEventLabel("injury/status"), "Injury");
    assert.equal(newsEventLabel("transaction"), "Roster move");
    assert.equal(newsEventLabel("role/depth chart"), "Role");
    assert.equal(newsEventLabel("off-field/drama"), "Off the field");
    assert.equal(newsEventLabel(null), "Update");
    assert.equal(newsEventTone("injury/status"), "caution");
    assert.equal(newsEventTone("transaction"), "accent");
    assert.equal(newsEventTone("role/depth chart"), "positive");
    assert.equal(newsEventTone("off-field/drama"), "neutral");
  });

  it("builds the source, time and also-reported anchor line", () => {
    assert.equal(newsAnchorLine(item({ also_reported_by: [{ source: "Rotoworld", link: null }, { source: "The Athletic", link: null }] }), NOW), "ESPN · 2h ago · also reported by Rotoworld, The Athletic");
    assert.equal(newsAnchorLine(item({ source: null, published_ts: null }), NOW), "");
  });

  it("buckets by day", () => {
    assert.equal(newsBucket(ts(2), NOW), "Today");
    assert.equal(newsBucket(ts(24), NOW), "Yesterday");
    assert.equal(newsBucket(ts(24 * 5), NOW), "Earlier");
    assert.equal(newsBucket(null, NOW), "Earlier");
  });

  it("returns both players of a two-player story, one for a single match, none otherwise", () => {
    const two = item({
      matched_players: [
        { matched_player: "P. Tightend", matched_player_id: "1", matched_player_position: "TE", matched_player_team: "AAA" },
        { matched_player: "D. Backup", matched_player_id: "2", matched_player_position: "RB", matched_player_team: "BBB" },
      ],
    });
    assert.deepEqual(newsStoryPlayers(two).map((p) => p.id), ["1", "2"]);
    assert.deepEqual(newsStoryPlayers(item()).map((p) => p.id), ["7"]);
    assert.deepEqual(newsStoryPlayers(item({ matched_player: null })), []);
  });

  it("tags an unconfirmed story and keeps headline and summary whole", () => {
    const long = "word ".repeat(80).trim();
    const story = newsStoryView(item({ speculative: true, title: long, summary: long }), { index: 0, onRoster: false, nowMs: NOW });
    assert.deepEqual(story.tags.map((t) => t.label), ["Injury", "Unconfirmed"]);
    assert.equal(story.title, long);
    assert.equal(story.summary, long);
  });

  it("makes the hero the first roster story about one player, roster stories first, grouped by day", () => {
    const view = buildNewsFeed({
      roster: [{ item: item(), impact: "Check his status before lineups lock." }],
      league: [item({ link: "https://example.com/b", title: "Older", published_ts: ts(30), event_type: "transaction", matched_player: null }), item({ link: "https://example.com/c", title: "Today league", published_ts: ts(1) })],
      nowMs: NOW,
    });
    assert.equal(view.hero?.onRoster, true);
    assert.equal(view.hero?.impact, "Check his status before lineups lock.");
    assert.deepEqual(view.sections.map((s) => s.label), ["Today", "Yesterday"]);
    assert.deepEqual(view.sections[0].stories.map((s) => s.title), ["Today league"]);
  });

  it("has no hero when nothing on your roster has news", () => {
    assert.equal(buildNewsFeed({ roster: [], league: [item()], nowMs: NOW }).hero, null);
  });

  it("never uses an em-dash or red in its copy", () => {
    for (const text of Object.values(NEWS_COPY)) assert.equal(text.includes("\u2014"), false);
    for (const type of ["injury/status", "transaction", "role/depth chart", "off-field/drama", null]) {
      assert.equal(newsEventLabel(type).includes("\u2014"), false);
      assert.doesNotMatch(String(newsEventTone(type)), /danger|risk|red/);
    }
  });
});
