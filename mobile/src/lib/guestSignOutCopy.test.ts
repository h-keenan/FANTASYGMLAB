import assert from 'node:assert/strict';
import { test } from 'node:test';

import { GUEST_SIGN_IN_EXISTING, GUEST_SIGN_OUT } from './guestSignOutCopy.ts';

test('guest sign out says plainly that the guest data cannot be recovered', () => {
  assert.match(GUEST_SIGN_OUT.message, /cannot be recovered/);
  assert.match(GUEST_SIGN_IN_EXISTING.message, /cannot be recovered/);
});

test('guest copy has no em-dashes and no emoji', () => {
  for (const group of [GUEST_SIGN_OUT, GUEST_SIGN_IN_EXISTING]) {
    for (const value of Object.values(group)) {
      assert.ok(!String(value).includes('—'));
      assert.ok(!/\p{Extended_Pictographic}/u.test(String(value)));
    }
  }
});
