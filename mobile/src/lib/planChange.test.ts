import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { announcePlanChanged, getPlanVersion, onPlanChanged, resetPlanChangeForTests } from './planChange.ts';

afterEach(() => resetPlanChangeForTests());

test('announcing bumps the version and tells every listener', () => {
  let a = 0;
  let b = 0;
  onPlanChanged(() => (a += 1));
  onPlanChanged(() => (b += 1));
  announcePlanChanged();
  assert.equal(getPlanVersion(), 1);
  assert.equal(a, 1);
  assert.equal(b, 1);
});

test('a listener that unsubscribed hears nothing', () => {
  let a = 0;
  const off = onPlanChanged(() => (a += 1));
  off();
  announcePlanChanged();
  assert.equal(a, 0);
});

test('a throwing listener does not stop the others', () => {
  let b = 0;
  onPlanChanged(() => {
    throw new Error('boom');
  });
  onPlanChanged(() => (b += 1));
  announcePlanChanged();
  assert.equal(b, 1);
});
