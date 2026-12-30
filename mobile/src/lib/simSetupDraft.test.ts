import assert from 'node:assert/strict';
import { test } from 'node:test';

import { SIM_SETUP_DRAFT_MAX_AGE_MS, saveSimSetupDraft, takeSimSetupDraft } from './simSetupDraft.ts';

test('a saved setup comes back once, then is gone', () => {
  saveSimSetupDraft({ start: 'league', leagueId: '' }, 1000);
  assert.deepEqual(takeSimSetupDraft(2000), { start: 'league', leagueId: '' });
  assert.equal(takeSimSetupDraft(2000), null);
});

test('a stale draft is dropped', () => {
  saveSimSetupDraft({ a: 1 }, 0);
  assert.equal(takeSimSetupDraft(SIM_SETUP_DRAFT_MAX_AGE_MS + 1), null);
});
