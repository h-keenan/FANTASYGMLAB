import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EMPTY_COPY, PAGE_TITLES } from "./pageCopy";

const root = path.resolve(__dirname, "../../..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

describe("pageCopy", () => {
  it("is byte-identical on web and mobile", () => {
    expect(read("web-next/src/lib/pageCopy.ts")).toBe(read("mobile/src/lib/pageCopy.ts"));
  });

  it("has no em-dashes", () => {
    expect(JSON.stringify([PAGE_TITLES, EMPTY_COPY])).not.toContain("—");
  });

  it("app Dashboard header uses the shared Today term, not a raw Dashboard string", () => {
    const src = read("mobile/src/screens/DashboardScreen.tsx");
    expect(src).toContain("useScreenHeaderTitle(navigation, TERMS.today");
    expect(src).not.toMatch(/useScreenHeaderTitle\(navigation, 'Dashboard'/);
  });

  it("both sides read titles and empties from the shared module", () => {
    for (const rel of [
      "web-next/src/components/GuessThePlayerLeaderboardContent.tsx",
      "web-next/src/components/PlayerCompareContent.tsx",
      "web-next/src/components/WaiversContent.tsx",
      "web-next/src/components/TradeFinderContent.tsx",
      "web-next/src/components/TradeHubContent.tsx",
      "mobile/src/screens/GuessThePlayerLeaderboardScreen.tsx",
      "mobile/src/screens/PlayerCompareScreen.tsx",
      "mobile/src/screens/WaiversScreen.tsx",
      "mobile/src/screens/TradeFinderScreen.tsx",
      "mobile/src/screens/TradeHubScreen.tsx",
    ]) {
      expect(read(rel), rel).toMatch(/pageCopy/);
    }
  });
});
