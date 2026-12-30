import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Guard (twin of mobile/src/lib/lensGuard.test.ts): every league read that takes a valuation lens is called WITH one,
 * and the api client no longer lets a caller leave it out. A redraft league (Non-Dynasty) must reach every screen the same way.
 * The lens-taking methods are read from lib/api.ts itself, so a new lens-aware method is covered without editing this test.
 */
const ROOT = join(__dirname, "..");

// Cross-league reads (no leagueId): they keep the account-wide Dynasty default on purpose.
const CROSS_LEAGUE = new Set(["getPortfolio", "getPortfolioIndex", "getPortfolioExposure"]);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name)) out.push(path);
  }
  return out;
}

function apiSource(): string {
  return readFileSync(join(ROOT, "lib", "api.ts"), "utf8");
}

function lensMethods(): string[] {
  const names: string[] = [];
  for (const match of apiSource().matchAll(/^ {2}(\w+): \(([\s\S]*?)\) =>/gm)) {
    if (/\blens\b/.test(match[2]) && !/default_lens/.test(match[2]) && !CROSS_LEAGUE.has(match[1])) names.push(match[1]);
  }
  return names;
}

function callArgs(source: string, openIndex: number): string {
  let depth = 0;
  for (let i = openIndex; i < source.length; i += 1) {
    if (source[i] === "(") depth += 1;
    else if (source[i] === ")") {
      depth -= 1;
      if (depth === 0) return source.slice(openIndex + 1, i);
    }
  }
  return source.slice(openIndex + 1);
}

describe("lens guard", () => {
  it("sees the lens-taking api methods it is meant to cover", () => {
    const methods = lensMethods();
    for (const name of ["getMyTeam", "getLeagueMatchup", "getDashboard", "getTeamRankings", "getLeagueDraftCenter", "getGmPlan", "getLeaguePlayoffOdds", "getLeagueWaivers", "getGamesSeasonSim", "postMatchupWhatIf", "postTradeAnalyzer"]) {
      expect(methods, `${name} is not detected as lens-taking`).toContain(name);
    }
  });

  it("the api client never defaults or omits the lens for a league read", () => {
    const source = apiSource();
    const offenders: string[] = [];
    for (const match of source.matchAll(/^ {2}(\w+): \(([\s\S]*?)\) =>/gm)) {
      if (CROSS_LEAGUE.has(match[1])) continue;
      if (/\blens\??: string(\s*\|\s*undefined)?\s*=\s*"Dynasty"|\blens\?:/.test(match[2])) offenders.push(match[1]);
    }
    expect(offenders).toEqual([]);
    expect(source).not.toMatch(/lens: (body|options)\.lens \?\? "Dynasty"/);
  });

  it("every league read that takes a lens is called with one, never a hard-coded Dynasty", () => {
    const methods = lensMethods();
    const offenders: string[] = [];
    for (const file of walk(ROOT)) {
      const rel = relative(ROOT, file);
      if (rel === join("lib", "api.ts")) continue;
      const source = readFileSync(file, "utf8");
      for (const name of methods) {
        for (const match of source.matchAll(new RegExp(`\\b${name}\\(`, "g"))) {
          const args = callArgs(source, (match.index ?? 0) + match[0].length - 1).replace(/\s+/g, " ");
          if (!/lens/i.test(args)) offenders.push(`${rel}: ${name}(${args.slice(0, 60)}) sends no lens`);
          else if (/["']Dynasty["']/.test(args)) offenders.push(`${rel}: ${name}(${args.slice(0, 60)}) hard-codes Dynasty`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
