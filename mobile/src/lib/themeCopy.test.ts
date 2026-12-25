import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DEFAULT_THEME_MODE, THEME_OPTIONS } from './themeCopy.ts';

test('dark is the default and Day and Auto stay available', () => {
  assert.equal(DEFAULT_THEME_MODE, 'dark');
  assert.deepEqual(THEME_OPTIONS.map((o) => o.value).sort(), ['auto', 'dark', 'light']);
  assert.ok(!THEME_OPTIONS.some((o) => o.description.includes('—')));
});
