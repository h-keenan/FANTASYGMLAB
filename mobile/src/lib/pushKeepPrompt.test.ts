// Run with: node --experimental-strip-types --test src/lib/pushKeepPrompt.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { claimKeepPrompt, keepPromptPrefKey, keepPromptTitle, localDayKey } from './pushKeepPrompt.ts';

type Key = 'injury' | 'waiver_reminder' | 'lineup_lock';

function harness(opts: { categories?: Record<string, boolean>; fail?: boolean } = {}) {
  const shown: Record<string, string> = {};
  return {
    shown,
    deps: (category: unknown, now: Date) => ({
      category,
      now,
      loadCategories: async () => {
        if (opts.fail) throw new Error('offline');
        return (opts.categories ?? { injury: true, waiver_reminder: true, lineup_lock: true }) as never;
      },
      readShownDay: async (key: Key) => shown[key] ?? null,
      writeShownDay: async (key: Key, day: string) => {
        shown[key] = day;
      },
    }),
  };
}

const MORNING = new Date(2026, 11, 25, 8, 0);
const EVENING = new Date(2026, 11, 25, 21, 0);
const NEXT_DAY = new Date(2026, 11, 26, 8, 0);

test('maps payload categories to the preference key the settings toggles use', () => {
  assert.equal(keepPromptPrefKey('waiver_steal'), 'waiver_reminder');
  assert.equal(keepPromptPrefKey('gm_stance_reminder'), 'team_situation');
  assert.equal(keepPromptPrefKey('injury'), 'injury');
  assert.equal(keepPromptPrefKey('nope'), null);
  assert.equal(keepPromptPrefKey(undefined), null);
  assert.equal(keepPromptTitle('injury'), 'Keep getting injury alerts?');
});

test('shows once per alert type per day, then again the next day', async () => {
  const h = harness();
  assert.equal(await claimKeepPrompt(h.deps('injury', MORNING) as never), 'injury');
  assert.equal(await claimKeepPrompt(h.deps('injury', EVENING) as never), null);
  assert.equal(await claimKeepPrompt(h.deps('lineup_lock', EVENING) as never), 'lineup_lock');
  assert.equal(await claimKeepPrompt(h.deps('injury', NEXT_DAY) as never), 'injury');
});

test('categories sharing one toggle share the daily slot', async () => {
  const h = harness();
  assert.equal(await claimKeepPrompt(h.deps('waiver_steal', MORNING) as never), 'waiver_reminder');
  assert.equal(await claimKeepPrompt(h.deps('waiver_reminder', EVENING) as never), null);
});

test('hides when that type is already off and does not burn the day', async () => {
  const h = harness({ categories: { injury: false } });
  assert.equal(await claimKeepPrompt(h.deps('injury', MORNING) as never), null);
  assert.deepEqual(h.shown, {});
});

test('hides when preferences cannot be read', async () => {
  const h = harness({ fail: true });
  assert.equal(await claimKeepPrompt(h.deps('injury', MORNING) as never), null);
});

test('formats the local day', () => {
  assert.equal(localDayKey(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
});
