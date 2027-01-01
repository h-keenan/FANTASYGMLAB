// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import nextConfig from "../../next.config";

describe("Season Forecast route", () => {
  it("the old address goes to the new one for good, keeping the league id (Next carries the query string)", async () => {
    const rules = await nextConfig.redirects!();
    expect(rules).toContainEqual({ source: "/fantasy-sim/:leagueId", destination: "/season-forecast/:leagueId", permanent: true });
  });

  it("no page, link or menu entry in the site points at the old address (only the redirect does)", () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const file = path.join(dir, name);
        if (statSync(file).isDirectory()) walk(file);
        else if (/\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) && /["'`]\/fantasy-sim\b/.test(readFileSync(file, "utf8"))) hits.push(file);
      }
    };
    walk(path.join(process.cwd(), "src"));
    expect(hits).toEqual([]);
  });

  it("the page lives at /season-forecast/[leagueId]", () => {
    expect(statSync(path.join(process.cwd(), "src/app/season-forecast/[leagueId]/page.tsx")).isFile()).toBe(true);
    expect(() => statSync(path.join(process.cwd(), "src/app/fantasy-sim"))).toThrow();
  });
});
