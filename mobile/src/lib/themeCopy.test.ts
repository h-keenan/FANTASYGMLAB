import assert from 'node:assert/strict';
import { test } from 'node:test';

import { APP_DEFAULT_THEME_MODE as DEFAULT_THEME_MODE, DEFAULT_THEME_MODE as WEB_DEFAULT_THEME_MODE, THEME_OPTIONS } from './themeCopy.ts';
import { resolveIsDark } from './themeResolve.ts';

test('the app defaults to auto (follow the phone), the website to Night, and all three stay available', () => {
  assert.equal(DEFAULT_THEME_MODE, 'auto');
  assert.equal(WEB_DEFAULT_THEME_MODE, 'dark');
  assert.deepEqual(THEME_OPTIONS.map((o) => o.value).sort(), ['auto', 'dark', 'light']);
  assert.ok(!THEME_OPTIONS.some((o) => o.description.includes('\u2014')));
});

test('auto resolves to light on a light device and to dark on a dark one', () => {
  assert.equal(resolveIsDark(DEFAULT_THEME_MODE, 'light'), false);
  assert.equal(resolveIsDark(DEFAULT_THEME_MODE, 'dark'), true);
});

test('a saved choice wins over the device, including a saved dark', () => {
  assert.equal(resolveIsDark('dark', 'light'), true);
  assert.equal(resolveIsDark('light', 'dark'), false);
});
