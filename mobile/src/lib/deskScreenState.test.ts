import assert from 'node:assert/strict';
import { test } from 'node:test';

import { screenState } from './deskView.ts';

const UPSELL = { title: 'All your leagues at a glance', body: 'Pro keeps every league.' };

test('a Free account with zero leagues (server sends an upsell) still gets the start choices, not the Pro box', () => {
  const state = screenState({ leagues: [], failed_leagues: [], upsell: UPSELL, is_premium: false }, null, true, false);
  assert.equal(state.noLeagues, true);
  assert.equal(state.upsell, null);
});

test('a Pro account with zero leagues gets the start choices', () => {
  const state = screenState({ leagues: [], failed_leagues: [], upsell: null, is_premium: true }, null, true, false);
  assert.equal(state.noLeagues, true);
  assert.equal(state.upsell, null);
});

test('an unreadable league list is never called "no leagues"', () => {
  const state = screenState({ leagues: [], failed_leagues: [], upsell: UPSELL, reason: 'saved_leagues_unavailable' }, null, true, false);
  assert.equal(state.noLeagues, false);
  assert.deepEqual(state.upsell, UPSELL);
});

test('failed leagues are not "no leagues"', () => {
  const state = screenState({ leagues: [], failed_leagues: [{ league_id: 'a', league_name: 'A' }] }, null, true, false);
  assert.equal(state.noLeagues, false);
});

test('while loading nothing is decided', () => {
  const state = screenState(null, null, false, false);
  assert.equal(state.noLeagues, false);
  assert.equal(state.loading, true);
});
