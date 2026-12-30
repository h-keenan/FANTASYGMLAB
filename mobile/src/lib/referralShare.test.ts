import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { referralShareContent } from './referralShare.ts';

test('the invite link appears once in what each platform shares', () => {
  const link = 'https://example.test/join/abc';
  const ios = referralShareContent(link, 'ios');
  assert.equal(ios.url, link);
  assert.ok(!ios.message.includes(link));
  const android = referralShareContent(link, 'android');
  assert.equal(android.url, undefined);
  assert.equal(android.message.split(link).length - 1, 1);
});

test('no screen builds the message with the link AND passes it as url', () => {
  for (const file of ['components/ReferralCard.tsx', 'lib/referralInvite.ts']) {
    assert.doesNotMatch(readFileSync(join(import.meta.dirname, '..', file), 'utf8'), /message: `Join me on FantasyDesk: \$\{referral\.link\}`, url/, file);
  }
});
