import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PUBLIC_PAGES, PUBLIC_SITE_URL, supportPageUrl } from './publicSite.ts';

test('every public page link points at fantasydesk.app', () => {
  assert.equal(PUBLIC_SITE_URL, 'https://fantasydesk.app');
  for (const url of Object.values(PUBLIC_PAGES)) {
    assert.ok(url.startsWith('https://fantasydesk.app/'));
  }
  assert.deepEqual(Object.keys(PUBLIC_PAGES).sort(), ['pricing', 'privacy', 'refund', 'support', 'terms']);
});

test('the iPhone app opens the support page without the Pricing link, other platforms the normal one', () => {
  assert.equal(supportPageUrl('ios'), 'https://fantasydesk.app/support/app');
  assert.equal(supportPageUrl('android'), PUBLIC_PAGES.support);
  assert.equal(supportPageUrl('web'), PUBLIC_PAGES.support);
});
