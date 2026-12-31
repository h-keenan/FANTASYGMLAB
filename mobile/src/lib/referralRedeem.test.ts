import assert from 'node:assert/strict';
import test from 'node:test';

import { redeemPendingReferral } from './referralRedeem.ts';

function rig(answer: { settled?: boolean; status?: string } | Error, stored = 'CODE9') {
  const state = { code: stored, calls: [] as string[] };
  return {
    state,
    deps: {
      getCode: async () => state.code,
      clearCode: async () => {
        state.code = '';
      },
      redeem: async (code: string) => {
        state.calls.push(code);
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
  };
}

test('the code is forgotten only when the server says it is settled', async () => {
  const r = rig({ settled: true, status: 'counted' });
  assert.equal(await redeemPendingReferral(r.deps, { isGuest: false }), true);
  assert.equal(r.state.code, '');
});

test('every answer that is not settled, and a failed call, keeps the code', async () => {
  for (const answer of [{ settled: false, status: 'no_league' }, { settled: false, status: 'not_real' }, { status: 'error' }, new Error('offline')]) {
    const r = rig(answer);
    assert.equal(await redeemPendingReferral(r.deps, { isGuest: false }), false);
    assert.equal(r.state.code, 'CODE9');
  }
});

test('a guest, or no waiting code, asks nothing', async () => {
  const guest = rig({ settled: true });
  assert.equal(await redeemPendingReferral(guest.deps, { isGuest: true }), false);
  assert.deepEqual(guest.state.calls, []);
  const none = rig({ settled: true }, '');
  assert.equal(await redeemPendingReferral(none.deps, { isGuest: false }), false);
  assert.deepEqual(none.state.calls, []);
});

test('two calls at the same moment share one request', async () => {
  const r = rig({ settled: true });
  const [a, b] = await Promise.all([redeemPendingReferral(r.deps, { isGuest: false }), redeemPendingReferral(r.deps, { isGuest: false })]);
  assert.equal(a && b, true);
  assert.deepEqual(r.state.calls, ['CODE9']);
});
