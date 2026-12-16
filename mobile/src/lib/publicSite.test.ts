import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PUBLIC_PAGES, PUBLIC_SITE_URL } from './publicSite.ts';

test('every public page link points at fantasydesk.app', () => {
  assert.equal(PUBLIC_SITE_URL, 'https://fantasydesk.app');
  for (const url of Object.values(PUBLIC_PAGES)) {
    assert.ok(url.startsWith('https://fantasydesk.app/'));
  }
  assert.deepEqual(Object.keys(PUBLIC_PAGES).sort(), ['pricing', 'privacy', 'refund', 'support', 'terms']);
});
