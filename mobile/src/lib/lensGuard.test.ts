import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { test } from 'node:test';

/**
 * Guard: every league read that accepts a valuation lens is called WITH one, taken from useValuationLens(leagueId) (or a
 * stored/resolved lens for background reads), never left to the server's Dynasty default and never a hard-coded 'Dynasty'.
 * A redraft league (default_lens 'Non-Dynasty') or a person's chosen Value view must reach every screen the same way.
 * The lens-taking methods are read from lib/api.ts itself, so a new lens-aware method is covered without editing this test.
 */
const ROOT = join(import.meta.dirname, '..');

// Calls that are allowed to name Dynasty on purpose, each with the reason.
const JUSTIFIED_DYNASTY: Record<string, string> = {};

// Methods that take the lens inside a context object the caller already built from its own lens (not a separate argument).
const LENS_INSIDE_CONTEXT: Record<string, string> = {
  postVerdictFeedback: 'VerdictReportContext.lens is set from the verdict screen\'s own useValuationLens (TradeAnalyzerScreen valuationLens={lens}).',
};

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name)) out.push(path);
  }
  return out;
}

// Hooks that take the lens as an argument and hand it to a lens-aware read; same rule as the api methods.
const LENS_HOOKS = ['useLeaguePlayerSearch'];

function lensMethods(): string[] {
  const source = readFileSync(join(ROOT, 'lib', 'api.ts'), 'utf8');
  const names: string[] = [...LENS_HOOKS];
  for (const match of source.matchAll(/^ {2}(\w+): \(([\s\S]*?)\) =>/gm)) {
    if (/\blens\b/.test(match[2]) && !/default_lens/.test(match[2])) names.push(match[1]);
  }
  return names;
}

/** The text between the call's parentheses, balanced. */
function callArgs(source: string, openIndex: number): string {
  let depth = 0;
  for (let i = openIndex; i < source.length; i += 1) {
    if (source[i] === '(') depth += 1;
    else if (source[i] === ')') {
      depth -= 1;
      if (depth === 0) return source.slice(openIndex + 1, i);
    }
  }
  return source.slice(openIndex + 1);
}

test('the guard sees the lens-taking api methods it is meant to cover', () => {
  const methods = lensMethods();
  for (const name of ['getLeagueMyTeam', 'getLeagueMatchup', 'getLeagueDashboard', 'getLeagueTeamRankings', 'getLeagueDraftCenter', 'getGmPlan', 'getLeaguePlayoffOdds', 'getLeagueWaivers', 'getGamesSeasonSim', 'getTradeHubIdeas', 'postMatchupWhatIf']) {
    assert.ok(methods.includes(name), `${name} is not detected as lens-taking`);
  }
});

test('every league read that takes a lens is called with one', () => {
  const methods = lensMethods();
  const offenders: string[] = [];
  for (const file of walk(ROOT)) {
    const rel = relative(ROOT, file);
    if (rel === join('lib', 'api.ts') || LENS_HOOKS.some((hook) => rel.endsWith(`${hook}.ts`) || rel.endsWith(`${hook}.tsx`))) continue;
    const source = readFileSync(file, 'utf8');
    for (const name of methods) {
      for (const match of source.matchAll(new RegExp(`\\b${name}\\(`, 'g'))) {
        const args = callArgs(source, (match.index ?? 0) + match[0].length - 1).replace(/\s+/g, ' ');
        if (LENS_INSIDE_CONTEXT[name]) continue;
        if (!/lens/i.test(args)) offenders.push(`${rel}: ${name}(${args.slice(0, 60)}) sends no lens`);
        else if (/['"]Dynasty['"]/.test(args) && !JUSTIFIED_DYNASTY[rel]) offenders.push(`${rel}: ${name}(${args.slice(0, 60)}) hard-codes Dynasty`);
      }
    }
  }
  assert.deepEqual(offenders, []);
});

test('lens-aware query keys carry the lens as their last segment', async () => {
  const keys = readFileSync(join(ROOT, 'lib', 'queryKeys.ts'), 'utf8');
  for (const name of ['dashboard', 'teamRankings', 'matchup', 'myTeam', 'myTeamNeeds', 'guillotine', 'keepers', 'waivers', 'playoffOdds', 'seasonSim']) {
    assert.match(keys, new RegExp(`${name}: \\(leagueId: string, lens: string\\)`), `${name} key has no lens`);
  }
});
