// Run with: node --experimental-strip-types --test src/lib/pushKeepPromptStore.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { announcePushTapCategory, subscribePushTapCategory } from './pushKeepPromptStore.ts';

test('delivers the tapped payload category to subscribers until they unsubscribe', () => {
  const seen: string[] = [];
  const off = subscribePushTapCategory((category) => seen.push(category));
  announcePushTapCategory({ category: 'injury', league_id: 'L1' });
  announcePushTapCategory({ league_id: 'L1' });
  announcePushTapCategory(null);
  announcePushTapCategory({ category: 7 });
  off();
  announcePushTapCategory({ category: 'lineup_lock' });
  assert.deepEqual(seen, ['injury']);
});
