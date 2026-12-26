// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { bbBuildRecap } from "@/lib/basketballRecap";
import { game, pick, week } from "@/lib/basketballFixtures";
import { shortPlayerName } from "@/lib/playerNameDisplay";

import { renderBasketballRecapCardSvg, type ShareStaticAssets } from "./clientRender";

const DIR = join(process.cwd(), "public", "share-card");
const buf = (name: string) => {
  const b = readFileSync(join(DIR, name));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const dataUri = (name: string) => `data:image/png;base64,${readFileSync(join(DIR, name)).toString("base64")}`;
const assets: ShareStaticAssets = {
  yoga: buf("yoga.wasm"),
  lockup: dataUri("lockup-white.png"),
  qr: dataUri("qr-site.png"),
  fonts: ([500, 700, 800, 900] as const).map((weight) => ({ name: "Inter", data: buf(`inter-latin-${weight}-normal.woff`), weight, style: "normal" as const })),
};

const settled = (id: string, name: string, points: number, over = {}) =>
  pick(id, name, { state: "settled", can_change: false, points, game: game(`${id}-g`, "2027-01-07T11:00:00Z", { is_home: true, opponent_team_id: "CHI" }), ...over });

describe("basketball recap share card", () => {
  it("draws the 1080x1350 card with the total, the rows, the tags and the lesson", async () => {
    const recap = bbBuildRecap(week([settled("a", "Marcus Vell", 48.2), settled("b", "Dario Tesfaye", 25.3, { reopened: true }), settled("c", "Jalen Okafor", 41)]), shortPlayerName, "America/New_York")!;
    const svg = await renderBasketballRecapCardSvg(recap, assets);
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('width="1080"');
    expect(svg).toContain('height="1350"');
  }, 60_000);

  it("draws a long week (more picks than rows) and a week with no lesson", async () => {
    const picks = Array.from({ length: 11 }, (_, i) => settled(`p${i}`, `Player Number${i}`, 20 + i, { reason_code: "unknown" }));
    const recap = bbBuildRecap(week(picks), shortPlayerName, "America/New_York")!;
    expect(recap.lesson).toBe("");
    expect((await renderBasketballRecapCardSvg(recap, assets)).startsWith("<svg")).toBe(true);
  }, 60_000);
});
