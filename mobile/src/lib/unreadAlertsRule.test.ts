import assert from 'node:assert/strict';
import { test } from 'node:test';

import { unreadReadAllowed } from './unreadAlertsRule.ts';

test('unread alerts: only an active caller with a Sleeper league asks, never while the cache restores', () => {
  const ok = { restoring: false, active: true, leagueId: '123456' };
  assert.equal(unreadReadAllowed(ok), true);
  assert.equal(unreadReadAllowed({ ...ok, restoring: true }), false);
  assert.equal(unreadReadAllowed({ ...ok, active: false }), false);
  assert.equal(unreadReadAllowed({ ...ok, leagueId: '' }), false);
  assert.equal(unreadReadAllowed({ ...ok, leagueId: 'espn:123:2026' }), false);
});
