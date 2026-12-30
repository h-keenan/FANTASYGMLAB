import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { tradeHubRouteParams, tradeIdeaHeadlinePlayerId } from './tradeIdeaTarget.ts';

test('the hub route carries the idea player as highlightPlayerId, or none', () => {
  assert.deepEqual(tradeHubRouteParams('L', 'N', 'p1'), { leagueId: 'L', leagueName: 'N', initialTab: 'block', highlightPlayerId: 'p1' });
  assert.deepEqual(tradeHubRouteParams('L', 'N'), { leagueId: 'L', leagueName: 'N', initialTab: 'block' });
});

test('the headline player is the first non-pick asset coming in', () => {
  assert.equal(tradeIdeaHeadlinePlayerId({ receive: [{ id: 'pick', isPick: true }, { id: 'p2' }] }), 'p2');
  assert.equal(tradeIdeaHeadlinePlayerId({ receive: [] }), undefined);
  assert.equal(tradeIdeaHeadlinePlayerId(null), undefined);
});

/** Guard: no screen opens Trades with a `playerId` param (the route only knows highlightPlayerId, so the idea would not open). */
test('no entry passes a playerId to the Trades route', () => {
  const root = join(import.meta.dirname, '..');
  const offenders: string[] = [];
  for (const dir of ['components', 'screens']) {
    for (const name of readdirSync(join(root, dir))) {
      if (!/\.tsx?$/.test(name)) continue;
      const source = readFileSync(join(root, dir, name), 'utf8');
      if (/['"]Trades['"],\s*\{[^}]*\bplayerId\b/.test(source)) offenders.push(`${dir}/${name}`);
    }
  }
  assert.deepEqual(offenders, [], 'Use tradeHubRouteParams (lib/tradeIdeaTarget.ts)');
});
