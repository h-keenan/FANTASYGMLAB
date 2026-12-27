import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DEFAULT_THEME_MODE, THEME_OPTIONS } from './themeCopy.ts';
import { resolveIsDark } from './themeResolve.ts';

test('auto (follow the device) is the default and Night and Day stay available', () => {
  assert.equal(DEFAULT_THEME_MODE, 'auto');
  assert.deepEqual(THEME_OPTIONS.map((o) => o.value).sort(), ['auto', 'dark', 'light']);
  assert.ok(!THEME_OPTIONS.some((o) => o.description.includes('\u2014')));
});

test('"The default" belongs to Auto only', () => {
  const withDefault = THEME_OPTIONS.filter((o) => o.description.includes('The default'));
  assert.deepEqual(withDefault.map((o) => o.value), ['auto']);
});

test('auto resolves to light on a light device and to dark on a dark one', () => {
  assert.equal(resolveIsDark(DEFAULT_THEME_MODE, 'light'), false);
  assert.equal(resolveIsDark(DEFAULT_THEME_MODE, 'dark'), true);
});

test('a saved choice wins over the device, including a saved dark', () => {
  assert.equal(resolveIsDark('dark', 'light'), true);
  assert.equal(resolveIsDark('light', 'dark'), false);
});
