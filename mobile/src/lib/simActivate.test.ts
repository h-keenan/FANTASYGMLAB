// Run with: node --experimental-strip-types --test src/lib/simActivate.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { simCanMoveToRoster, simMakeRoomOptions, simMoveNeedsRoom, simReserveActions } from './simGame.ts';

const reserves = { enabled: true, ir_slots: 2, taxi_slots: 4, taxi_years: 2, ir_used: 1, taxi_used: 0 };
const row = (over: Record<string, unknown> = {}) =>
  ({ id: 'p1', name: 'Pat Nacua', pos: 'WR', squad: 'roster', status: 'healthy', out_weeks: 0, taxi_eligible: true, ...over }) as never;

test('a hurt IR player can be activated even on a full roster', () => {
  for (const rosterSize of [10, 16]) {
    const ctx = { reserves, rosterSize, rosterLimit: 16 };
    const hurt = row({ squad: 'ir', status: 'out', out_weeks: 6 });
    assert.deepEqual(simCanMoveToRoster(hurt, ctx), { ok: true });
    const [activate] = simReserveActions(hurt, ctx);
    assert.equal(activate.label, 'Activate');
    assert.deepEqual(activate.check, { ok: true });
  }
});

test('a full roster asks who to cut or move; an open one does not', () => {
  assert.equal(simMoveNeedsRoom({ rosterSize: 16, rosterLimit: 16 }), true);
  assert.equal(simMoveNeedsRoom({ rosterSize: 15, rosterLimit: 16 }), false);
  const ctx = { reserves, rosterSize: 16, rosterLimit: 16 };
  assert.deepEqual(simMakeRoomOptions(row(), ctx), ['cut', 'taxi']);
  assert.deepEqual(simMakeRoomOptions(row({ status: 'out', out_weeks: 3 }), ctx), ['cut', 'ir', 'taxi']);
});
