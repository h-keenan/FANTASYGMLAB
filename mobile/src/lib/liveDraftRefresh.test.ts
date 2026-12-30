import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { LIVE_DRAFT_REFRESH_FAILED } from './liveDraftRefresh.ts';

const room = readFileSync(join(import.meta.dirname, '..', 'components', 'LiveDraftRoom.tsx'), 'utf8');

test('a failed live draft refresh is told at once, with the web wording, and cleared by the next good read', () => {
  assert.match(LIVE_DRAFT_REFRESH_FAILED, /Couldn't refresh the draft board/);
  // No count of misses before saying so.
  assert.doesNotMatch(room, /POLL_MISSES_BEFORE_STALE|misses\.current/);
  // The first failure with a board on screen flags it; a good read clears it; a draft or lens change starts clean.
  assert.match(room, /else setRefreshFailed\(true\)/);
  assert.match(room, /setRefreshFailed\(false\);\n      \/\/ A Free caller/);
  assert.match(room, /text=\{LIVE_DRAFT_REFRESH_FAILED\}/);
});

test('a failed refresh never replaces the board already shown', () => {
  const catchBlock = room.slice(room.indexOf('} catch (err) {', room.indexOf('const fetchSnapshot')), room.indexOf('const refreshNow'));
  assert.doesNotMatch(catchBlock, /setState\(/);
});
