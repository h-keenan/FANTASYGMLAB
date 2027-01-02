// @vitest-environment node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RankedPlayer, TradeIdea } from "@/lib/api";

import { brandFor, clearShareCachesForTests, isAllowedImageUrl, renderPlayerCardPng, renderPng, renderTradeCardPng, sniffImageType, type ShareFormat } from "./server";
import { WrappedPosterCard, WrappedShareCard } from "./wrappedCard";
import { fixtureIdea as idea, fixturePlayer as player, pngSize } from "./testFixtures";
import { confidenceBars, maxRowsFor } from "./tradeCard";
import { plainTradeWhy } from "./tradeCopy";
import { shareSize } from "./server";

describe("share card rendering", () => {
  beforeEach(() => {
    clearShareCachesForTests();
    // Hermetic: every remote image "has no photo", exercising the fallback.
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 404 })));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders the trade card as a 1080x1350 PNG", async () => {
    expect(pngSize(await renderTradeCardPng(idea, "Dynasty"))).toEqual({ width: 1080, height: 1350, isPng: true });
  }, 60_000);

  it("renders the 1200x630 OG variants of both cards", async () => {
    expect(pngSize(await renderTradeCardPng(idea, "Dynasty", { format: "og", myTeamName: "My Team" }))).toEqual({ width: 1200, height: 630, isPng: true });
    expect(pngSize(await renderPlayerCardPng(player, "Dynasty", { format: "og" }))).toEqual({ width: 1200, height: 630, isPng: true });
  }, 60_000);

  it("renders a trade with many assets without throwing", async () => {
    const many = { ...idea, package: { ...idea.package, send: Array(6).fill(idea.package.send[0]) } };
    expect(pngSize(await renderTradeCardPng(many, "Non-Dynasty")).height).toBe(1350);
  }, 60_000);

  it("renders the player card as a 1080x1350 PNG, with or without a rating", async () => {
    expect(pngSize(await renderPlayerCardPng(player, "Dynasty"))).toEqual({ width: 1080, height: 1350, isPng: true });
    const bare = { ...player, overall_rating: null, overall_rank: null, position_rank: null, score: null, tier: null };
    expect(pngSize(await renderPlayerCardPng(bare, "Dynasty")).isPng).toBe(true);
  }, 60_000);
});

describe("share card helpers", () => {
  it("only fetches images from Sleeper's CDN", () => {
    expect(isAllowedImageUrl("https://sleepercdn.com/content/nfl/players/thumb/1.jpg")).toBe(true);
    expect(isAllowedImageUrl("https://evil.example.com/a.png")).toBe(false);
    expect(isAllowedImageUrl("http://sleepercdn.com/a.png")).toBe(false);
    expect(isAllowedImageUrl("https://sleepercdn.com.evil.com/a.png")).toBe(false);
  });

  it("types images by their bytes, not Sleeper's Content-Type header", () => {
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0]))).toBe("image/jpeg");
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]))).toBe("image/png");
    expect(sniffImageType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0]))).toBeNull();
  });

  it("caps rows so big trades stay legible", () => {
    expect(maxRowsFor(false)).toBe(4);
    expect(maxRowsFor(true)).toBe(2);
  });

  it("maps confidence to meter bars only when the label is real", () => {
    expect(confidenceBars("Low")).toBe(1);
    expect(confidenceBars("Medium")).toBe(2);
    expect(confidenceBars("High")).toBe(3);
    expect(confidenceBars("")).toBeNull();
    expect(confidenceBars("Unrated")).toBeNull();
  });

  it("rewrites engine reasons to plain English, whole sentences only", () => {
    const raw =
      "RB: active room covered; future asset injured; Epstein\u2019s List - WR: active room covered; future asset injured. Epstein\u2019s List can move from RB surplus. You can move from WR / TE surplus.";
    expect(plainTradeWhy(raw, "Epstein\u2019s List")).toBe("Epstein\u2019s List has RB depth to spare. You have WR / TE depth to spare.");
    expect(plainTradeWhy("RB: short-term starter coverage; Rival - WR: long-term upside.", "Rival")).toBe("You need an RB starter. Rival wants long-term WR upside.");
    expect(plainTradeWhy("", "Rival")).toBe("");
    // One engine sentence about two teams: each clause keeps its own team.
    expect(plainTradeWhy("You can move from TE surplus; Rival can move from RB surplus.", "Rival")).toBe(
      "You have TE depth to spare. Rival has RB depth to spare.",
    );
    // A clause that is not a plain surplus statement is dropped, never merged.
    expect(plainTradeWhy("You can move from TE surplus; the room is covered.", "Rival")).toBe("");
    const long = "This one sentence is far too long to fit on the card in two short lines because it keeps going and going without any end in sight.";
    expect(plainTradeWhy(`${long} Short and sweet.`, "Rival")).toBe("Short and sweet.");
    expect(plainTradeWhy("A fine reason. Another fine reason. A third reason.", "Rival")).toBe("A fine reason. Another fine reason.");
    expect(plainTradeWhy("RB: active room covered; future asset injured.", "Rival")).toBe("");
  });
});

const mkAsset = (id: string, name: string, position: string, team: string | null, score: number, tier = "Starter", age = 25): TradeIdea["package"]["send"][number] => ({
  asset_type: "player",
  player_id: id,
  name,
  position,
  team: team as string,
  age,
  score,
  tier,
  overall_rating: 70,
});

/** Made-up scenarios for the opt-in picture preview (no real people or leagues). */
function tradeScenarios(): Record<string, { idea: TradeIdea; pitch?: { headline: string; lines: string[] } }> {
  const base = { ...idea, partner_team_name: "Harbor Foxes", partner_team_avatar_url: null, caution_tag: "" };
  const mk = (over: Partial<TradeIdea>, send: TradeIdea["package"]["send"], receive: TradeIdea["package"]["receive"]): TradeIdea => ({
    ...base,
    ...over,
    send_score: send.reduce((n, a) => n + (a.score ?? 0), 0),
    receive_score: receive.reduce((n, a) => n + (a.score ?? 0), 0),
    package: { ...base.package, send, receive },
  });
  const why = "You need an RB starter. Harbor Foxes has WR depth to spare.";
  const many = (prefix: string, n: number, pos: string) => Array.from({ length: n }, (_, i) => mkAsset(`${prefix}${i}`, ["Cole Hart", "Sam Rivers", "Max Ellison", "Ty Boone"][i % 4], pos, ["DET", "SEA", "KC", "BUF"][i % 4], 2000 - i * 250));
  return {
    "1v1": { idea: mk({ trade_gain: 400, value_edge_band: "Fair", confidence_label: "High", rationale: why }, [mkAsset("a", "Sam Rivers", "RB", "SEA", 1000)], [mkAsset("b", "Cole Hart", "WR", "DET", 1400)]) },
    "1v2": { idea: mk({ trade_gain: 650, value_edge_band: "Favorable", confidence_label: "Medium", rationale: why }, [mkAsset("a", "Sam Rivers", "RB", "SEA", 1000)], [mkAsset("b", "Cole Hart", "WR", "DET", 1400), { asset_type: "pick", label: "2027 Round 2", season: "2027", round: "2", score: 250 }]) },
    "4v4": { idea: mk({ trade_gain: 150, value_edge_band: "Fair", confidence_label: "Medium", rationale: why }, many("s", 4, "RB"), many("r", 4, "WR")) },
    "5v4": { idea: mk({ trade_gain: 150, value_edge_band: "Fair", confidence_label: "Medium", rationale: why }, many("s", 5, "RB"), many("r", 4, "WR")) },
    negative: { idea: mk({ trade_gain: -900, value_edge_band: "Major Overpay", confidence_label: "High", rationale: why }, [mkAsset("a", "Sam Rivers", "RB", "SEA", 2400), mkAsset("c", "Ty Boone", "WR", "BUF", 500)], [mkAsset("b", "Cole Hart", "WR", "DET", 2000)]) },
    "low-caution": { idea: mk({ trade_gain: 120, value_edge_band: "Fair", confidence_label: "Low", caution_tag: "Injury news could move this", rationale: why }, [mkAsset("a", "Sam Rivers", "RB", "SEA", 1000)], [mkAsset("b", "Max Ellison", "WR", "DET", 1120)]) },
    pitch: {
      idea: mk({ trade_gain: 300, value_edge_band: "Fair", confidence_label: "", rationale: "" }, [mkAsset("a", "Sam Rivers", "RB", "SEA", 1000)], [mkAsset("b", "Cole Hart", "WR", "DET", 1300)]),
      pitch: { headline: "A trade that helps both of us", lines: ["You gain 300 in value", "You fill your RB need"] },
    },
  };
}

function playerScenarios(): Record<string, RankedPlayer> {
  return {
    full: { ...player, name: "Sam Rivers", position: "RB", team: "SEA", age: 25, overall_rank: 2, position_rank: 1, overall_rating: 89, score: 4800, tier: "Elite" },
    little: { ...player, name: "Ty Boone", position: "WR", team: "DET", age: 22, overall_rating: null, overall_rank: null, position_rank: null, score: null, tier: null, stats: [], usage_trend: null, opportunity_label: null },
    "free-agent": { ...player, name: "Max Ellison", position: "TE", team: null as unknown as string, age: 29, overall_rank: 140, position_rank: 18, overall_rating: 58, stats: [], usage_trend: null },
    "long-name": { ...player, name: "Bartholomew Montgomery-Featherstonehaugh III", position: "QB", team: "KC", age: 31, overall_rank: 12, position_rank: 3, overall_rating: 84 },
  };
}

/** Opt-in preview: SHARE_CARD_PREVIEW_DIR + SHARE_CARD_PREVIEW_IDEAS (a
 * real GET .../trade-hub response) and/or SHARE_CARD_PREVIEW_PLAYERS (real
 * RankedPlayer rows) write real PNGs, fetching real Sleeper photos. */
const previewDir = process.env.SHARE_CARD_PREVIEW_DIR;
describe.skipIf(!previewDir)("share card preview output", () => {
  it("writes preview PNGs", async () => {
    mkdirSync(previewDir as string, { recursive: true });
    const ideasPath = process.env.SHARE_CARD_PREVIEW_IDEAS;
    if (ideasPath) {
      const { ideas } = JSON.parse(readFileSync(ideasPath, "utf8")) as { ideas: TradeIdea[] };
      const wanted = process.env.SHARE_CARD_PREVIEW_REC_IDS?.split(",") ?? [];
      for (const real of ideas) {
        if (!wanted.includes(real.recommendation_id ?? "")) continue;
        const myTeamName = process.env.SHARE_CARD_PREVIEW_TEAM;
        writeFileSync(join(previewDir as string, `after-trade-${real.recommendation_id}.png`), Buffer.from(await renderTradeCardPng(real, "Dynasty", { myTeamName })));
        writeFileSync(join(previewDir as string, `after-trade-${real.recommendation_id}-og.png`), Buffer.from(await renderTradeCardPng(real, "Dynasty", { format: "og", myTeamName })));
      }
    }
    // Layout-only sample (a fixture player with stats), so the stats and
    // usage blocks can be eyeballed when the real rows carry none.
    writeFileSync(join(previewDir as string, "layout-sample-player.png"), Buffer.from(await renderPlayerCardPng(player, "Dynasty", { usageTrend: player.usage_trend })));
    writeFileSync(join(previewDir as string, "layout-sample-player-og.png"), Buffer.from(await renderPlayerCardPng(player, "Dynasty", { format: "og", usageTrend: player.usage_trend })));
    // Made-up scenarios, written as before/after picture sets.
    for (const [name, sc] of Object.entries(tradeScenarios())) {
      for (const format of ["story", "og"] as ShareFormat[]) {
        const png = await renderTradeCardPng(sc.idea, "Dynasty", { format, myTeamName: "Granite Lake Otters", pitch: sc.pitch });
        writeFileSync(join(previewDir as string, `trade-${name}-${format}.png`), Buffer.from(png));
      }
    }
    for (const [name, sc] of Object.entries(playerScenarios())) {
      for (const format of ["story", "og"] as ShareFormat[]) {
        writeFileSync(join(previewDir as string, `player-${name}-${format}.png`), Buffer.from(await renderPlayerCardPng(sc, "Dynasty", { format, usageTrend: sc.usage_trend })));
      }
    }
    for (const format of ["story"] as ShareFormat[]) {
      const brand = await brandFor(format);
      const wrapped = { eyebrow: "Your season", title: "Best waiver pickup", sub: "Granite Lake Otters", headline: "+206.4", unit: "pts", chip: "Week 6 add", rows: [{ label: "Points added", value: "206.4" }, { label: "Started", value: "9 weeks" }, { label: "Cost", value: "$12 FAAB" }], players: [{ id: "1", name: "Cole Hart", pos: "WR", team: "DET", headshot_id: null }], seasonLabel: "2026 season", teamName: "Granite Lake Otters" };
      writeFileSync(join(previewDir as string, `wrapped-${format}.png`), Buffer.from(await renderPng(<WrappedShareCard model={wrapped as never} brand={brand} {...shareSize(format)} />, format)));
      const poster = { eyebrow: "2026 season", teamName: "Granite Lake Otters", record: "11-3", outcomeLine: "Lost in the semifinal", mvp: { player: { id: "1", name: "Cole Hart", pos: "WR", team: "DET", headshot_id: null }, pts: 241 }, tiles: [{ label: "Points per game", value: "118.2", tone: "good" }, { label: "Best week", value: "171.4", tone: "plain" }, { label: "Trades", value: "3", tone: "plain" }] };
      writeFileSync(join(previewDir as string, `wrapped-poster-${format}.png`), Buffer.from(await renderPng(<WrappedPosterCard poster={poster as never} brand={brand} {...shareSize(format)} />, format)));
    }
    const playersPath = process.env.SHARE_CARD_PREVIEW_PLAYERS;
    if (playersPath) {
      const players = JSON.parse(readFileSync(playersPath, "utf8")) as RankedPlayer[];
      for (const real of players) {
        writeFileSync(join(previewDir as string, `after-player-${real.player_id}.png`), Buffer.from(await renderPlayerCardPng(real, "Dynasty", { usageTrend: real.usage_trend })));
        writeFileSync(join(previewDir as string, `after-player-${real.player_id}-og.png`), Buffer.from(await renderPlayerCardPng(real, "Dynasty", { format: "og", usageTrend: real.usage_trend })));
      }
    }
  }, 180_000);
});
