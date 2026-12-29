// Run with: node --experimental-strip-types --test src/lib/scrollListGuard.test.ts
//
// A long list drawn with `.map()` inside a vertical ScrollView renders every row at once and keeps all of them mounted. Long lists
// belong in a FlatList / SectionList (rows are created as they scroll into view). This test counts the `.map()` calls that sit
// directly inside a vertical ScrollView, per file, against a baseline that can only go down: a new one fails the test; fixing
// one makes the test ask you to lower the baseline so it can never grow back.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const srcRoot = join(here, '..');

function files(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...files(full));
    else if (name.endsWith('.tsx') && !name.endsWith('.test.tsx')) out.push(full);
  }
  return out;
}

/** The end of a JSX opening tag that starts at `from` (after `<Name`): skips braces and strings. Returns the index of its `>`. */
function tagEnd(src: string, from: number): number {
  let depth = 0;
  let quote = '';
  for (let i = from; i < src.length; i += 1) {
    const c = src[i];
    if (quote) {
      if (c === quote && src[i - 1] !== '\\') quote = '';
    } else if (c === '"' || c === "'" || c === '`') quote = c;
    else if (c === '{') depth += 1;
    else if (c === '}') depth -= 1;
    else if (c === '>' && depth === 0 && src[i - 1] !== '=') return i;
  }
  return src.length - 1;
}

/** `.map(...)` calls that sit directly inside a vertical ScrollView (not inside a horizontal one nested in it). */
export function verticalScrollMaps(src: string): number {
  const token = /<(?:Animated\.)?ScrollView\b|<\/(?:Animated\.)?ScrollView>/g;
  const stack: boolean[] = []; // true = horizontal
  let count = 0;
  let cursor = 0;
  const countIn = (text: string) => {
    if (stack.length && !stack[stack.length - 1]) count += (text.match(/\.map\(/g) ?? []).length;
  };
  for (let m = token.exec(src); m; m = token.exec(src)) {
    countIn(src.slice(cursor, m.index));
    if (m[0].startsWith('</')) {
      stack.pop();
      cursor = m.index + m[0].length;
    } else {
      const end = tagEnd(src, m.index + m[0].length);
      const opening = src.slice(m.index, end + 1);
      const selfClosing = opening.endsWith('/>');
      if (!selfClosing) stack.push(/\bhorizontal\b/.test(opening));
      cursor = end + 1;
      token.lastIndex = cursor;
    }
  }
  return count;
}

/** File (relative to src/) -> `.map()` calls inside a vertical ScrollView today. LOWER these when you fix one; never raise them. */
const BASELINE: Record<string, number> = {
  'components/EspnLeagueImport.tsx': 1,
  'components/LeagueHistoryPanel.tsx': 1,
  'components/LeagueStorylinesPanel.tsx': 2,
  'components/SegmentedTabBar.tsx': 1,
  'components/SwipeDismissSheet.tsx': 1,
  'screens/DashboardScreen.tsx': 4,
  'screens/DesignScreen.tsx': 6,
  'screens/DraftCenterScreen.tsx': 2,
  'screens/FeaturesScreen.tsx': 2,
  'screens/FirstLeagueGuideScreen.tsx': 1,
  'screens/FounderAnalyticsScreen.tsx': 1,
  'screens/GameDetailScreen.tsx': 1,
  'screens/GmGameScreen.tsx': 18,
  'screens/GmPlanScreen.tsx': 11,
  'screens/GuessThePlayerLeaderboardScreen.tsx': 1,
  'screens/MatchupScreen.tsx': 1,
  'screens/MoreScreen.tsx': 6,
  'screens/MyTeamScreen.tsx': 2,
  'screens/OnboardingScreen.tsx': 9,
  'screens/PaywallScreen.tsx': 5,
  'screens/PickDetailScreen.tsx': 1,
  'screens/PlayScreen.tsx': 1,
  'screens/PlayerCompareScreen.tsx': 4,
  'screens/TeamRosterScreen.tsx': 2,
  'screens/TradeOfferScreen.tsx': 4,
};

function measured(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const file of files(srcRoot)) {
    const n = verticalScrollMaps(readFileSync(file, 'utf8'));
    if (n > 0) out[relative(srcRoot, file)] = n;
  }
  return out;
}

test('the counter sees a map inside a vertical ScrollView, and ignores a horizontal one', () => {
  assert.equal(verticalScrollMaps('<ScrollView onScroll={(e) => go(e)}>{rows.map((r) => <Row key={r} />)}</ScrollView>'), 1);
  assert.equal(verticalScrollMaps('<ScrollView horizontal>{chips.map((c) => <Chip key={c} />)}</ScrollView>'), 0);
  assert.equal(verticalScrollMaps('<ScrollView><ScrollView horizontal>{a.map((c) => c)}</ScrollView>{b.map((c) => c)}</ScrollView>'), 1);
  assert.equal(verticalScrollMaps('{rows.map((r) => <Row key={r} />)}'), 0);
});

test('no new long list drawn with map() inside a vertical ScrollView, and the baseline only goes down', () => {
  const now = measured();
  const grew: string[] = [];
  const shrank: string[] = [];
  for (const [file, n] of Object.entries(now)) {
    const was = BASELINE[file] ?? 0;
    if (n > was) grew.push(`${file}: ${n} (baseline ${was})`);
    else if (n < was) shrank.push(`${file}: ${n} (baseline ${was})`);
  }
  for (const [file, was] of Object.entries(BASELINE)) if (!(file in now)) shrank.push(`${file}: 0 (baseline ${was})`);
  assert.deepEqual(grew, [], 'Use a FlatList / SectionList for long lists instead of map() inside a ScrollView');
  assert.deepEqual(shrank, [], 'Good: fewer map() lists in ScrollViews. Lower BASELINE in src/lib/scrollListGuard.test.ts to the new counts.');
});

