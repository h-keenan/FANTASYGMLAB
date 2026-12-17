import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { waiverHeroKicker, waiverHeroSub, waiverNeedTag, waiverWhyText } from './waiverHeroView.ts';

describe('waiverHeroView', () => {
  it('builds the sub line with age', () => {
    assert.equal(waiverHeroSub({ position: 'WR', team: 'TM', age: 24 }), 'WR · TM · Age 24');
    assert.equal(waiverHeroSub({ position: 'RB', team: null, age: null }), 'RB');
  });
  it('returns the why whole, falling back to the fit reason', () => {
    const long = '3 teams need a WR and 2 of them have more FAAB than you, so a bid near the high end gives you the best shot at winning the claim without overpaying for a depth piece.';
    assert.equal(waiverWhyText({ faab: { why: long } }), long);
    assert.equal(waiverWhyText({ faab: { why: ' ' }, recommendation_reason: 'Fits your WR2 hole' }), 'Fits your WR2 hole');
    assert.equal(waiverWhyText({}), null);
  });
  it('tags needs without red', () => {
    assert.equal(waiverNeedTag({ fills_need: true })?.tone, 'positive');
    assert.equal(waiverNeedTag({ stash_for_need: true })?.tone, 'accent');
    assert.equal(waiverNeedTag({}), null);
  });
  it('kicker switches for steals', () => {
    assert.equal(waiverHeroKicker(true), 'Steal available now');
    assert.equal(waiverHeroKicker(false), 'Best add for your roster');
  });
});
