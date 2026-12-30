// Run with: node --experimental-strip-types --test src/lib/playoffOddsSectionLock.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '..', 'components', 'PlayoffOddsSection.tsx'), 'utf8');

test('Playoff Odds locks a confirmed Free account as soon as the plan is read, before any odds run (matches web)', () => {
  const lockAt = src.indexOf('isProOrNull(me?.user) === false');
  const awaitOdds = src.indexOf('.getLeaguePlayoffOdds(');
  assert.ok(lockAt > 0 && awaitOdds > 0);
  assert.ok(lockAt < awaitOdds);
});
