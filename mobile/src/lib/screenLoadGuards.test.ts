// Run with: node --experimental-strip-types --test src/lib/screenLoadGuards.test.ts
// Source guards for load/race rules that live in screens (the logic that can be pure is tested in its own lib test).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const read = (...parts: string[]) => readFileSync(join(import.meta.dirname, '..', ...parts), 'utf8');

test('Trade Finder: the preset waits for a roster that really loaded, and a retry shows loading', () => {
  const src = read('screens', 'TradeFinderScreen.tsx');
  assert.match(src, /if \(loadedKey !== `\$\{leagueId\}:\$\{lens\}`\) return;\s*appliedPreset\.current = token;/);
  assert.match(src, /if \(loadedFor\.current !== key\) setLoadingRoster\(true\)/);
  // the reason branch and the catch share one failure path
  assert.equal((src.match(/failRead\(/g) ?? []).length, 2);
});

test('GM Plan: removals use the ordered pending-removals store, never a set cleared on commit', () => {
  const src = read('screens', 'GmPlanScreen.tsx');
  assert.ok(!src.includes('pendingRemovals.current'));
  assert.match(src, /removals\.isHidden\(t\.player_id, startedAt\)/);
  assert.match(src, /removals\.committed\(row\.player_id\)/);
  assert.ok(src.includes('<RefreshFailedStrip'), 'a failed re-read of the same lens uses the shared strip');
});

test('Live draft: evaluator answers pass the latest gate, and a lens change resets the poll misses', () => {
  const evaluator = read('components', 'LiveDraftTradeEvaluator.tsx');
  assert.match(evaluator, /evalGate\.begin\(\)/);
  assert.match(evaluator, /if \(!isCurrent\(\)\) return;/);
  assert.match(evaluator, /evalGate\.cancel\(\);\s*setEvaluating\(false\);\s*\}, \[evalGate, selectionKey\]\)/);
  const room = read('components', 'LiveDraftRoom.tsx');
  assert.match(room, /misses\.current = 0;\s*setPollStale\(false\);\s*prevRanks\.current = \{\};\s*prevTeamRanks\.current = \{\};\s*\}, \[leagueId, lens\]\)/);
});

test('GM orb: every close clears the earlier close timer, and rows that navigate wait for the menu to close', () => {
  const src = read('components', 'GmOrb.tsx');
  assert.match(src, /if \(closeTimer\.current\) clearTimeout\(closeTimer\.current\);\s*closeTimer\.current = setTimeout/);
  assert.match(src, /closeOverlaysThen\(\(\) => \{\s*void setLastLeague\(target\);/);
});

test('Team direction: consumers subscribe per league instead of reading a memoized context value', () => {
  const src = read('context', 'GmStanceContext.tsx');
  assert.ok(src.includes('useSyncExternalStore'));
  assert.ok(!src.includes('useMemo<GmStanceContextValue>'));
});
