import assert from 'node:assert/strict';
import { test } from 'node:test';

import { resetAccountCaches } from './accountCaches.ts';
import { getTodayShownAt, lastUpdatedText, setTodayShownAt, subscribeTodayShownAt } from './offlineToday.ts';

const HOUR = 3_600_000;
const now = 1_000_000_000_000;

test('lastUpdatedText words the age', () => {
  assert.equal(lastUpdatedText(now - 20_000, now), 'Last updated just now');
  assert.equal(lastUpdatedText(now - 12 * 60_000, now), 'Last updated 12 min ago');
  assert.equal(lastUpdatedText(now - 3 * HOUR, now), 'Last updated 3 h ago');
  assert.equal(lastUpdatedText(now - 50 * HOUR, now), 'Last updated 2 d ago');
  assert.equal(lastUpdatedText(now + 5_000, now), 'Last updated just now');
});

test('the shown-at stamp notifies, ignores repeats and clears on the account reset', () => {
  let calls = 0;
  const off = subscribeTodayShownAt(() => void (calls += 1));
  setTodayShownAt(5);
  setTodayShownAt(5);
  assert.equal(calls, 1);
  assert.equal(getTodayShownAt(), 5);
  resetAccountCaches();
  assert.equal(getTodayShownAt(), null);
  off();
});
