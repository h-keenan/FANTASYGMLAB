import test from 'node:test';
import assert from 'node:assert/strict';
import { BILLING_COPY, billingSourceOf, manageBilling } from './billingSource.ts';

test('unexpected values normalize to unknown', () => {
  assert.equal(billingSourceOf('stripe'), 'stripe');
  assert.equal(billingSourceOf('none'), 'unknown');
  assert.equal(billingSourceOf(undefined), 'unknown');
});
test('app routing', () => {
  assert.equal(manageBilling('stripe', 'app').action, 'web_account');
  assert.equal(manageBilling('store', 'app').action, 'store_settings');
  assert.equal(manageBilling('store', 'app').note, '');
  assert.equal(manageBilling(undefined, 'app').note, BILLING_COPY.unknownNoteApp);
});
test('web routing', () => {
  assert.equal(manageBilling('stripe', 'web').action, 'stripe_portal');
  assert.equal(manageBilling('store', 'web').action, 'store_settings');
  assert.equal(manageBilling('unknown', 'web').action, 'stripe_portal');
});
test('iPhone routing: a web subscriber gets plain text, never a link out', () => {
  const m = manageBilling('stripe', 'ios');
  assert.equal(m.action, 'text_only');
  assert.equal(m.note, BILLING_COPY.webNoteIos);
  assert.ok(!/open your account/i.test(m.note));
  assert.equal(manageBilling('store', 'ios').action, 'store_settings');
  assert.equal(manageBilling(undefined, 'ios').action, 'store_settings');
  assert.equal(manageBilling('stripe', 'app').action, 'web_account'); // Android keeps the link
});
