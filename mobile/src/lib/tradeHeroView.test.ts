import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { tradeAssetSub, tradeBandTag, tradeEdgeText, tradeEdgeTone, tradeFullRationale, tradePartnerTag } from './tradeHeroView.ts';

describe('tradeHeroView', () => {
  it('formats the edge with a sign', () => {
    assert.equal(tradeEdgeText(150), '+150');
    assert.equal(tradeEdgeText(-1200), '-1,200');
    assert.equal(tradeEdgeText(0), 'Even');
  });
  it('is green when favourable and amber (never red) when not', () => {
    assert.equal(tradeEdgeTone(150, 'Favorable'), 'positive');
    assert.equal(tradeEdgeTone(-300, 'Slight Overpay'), 'caution');
    assert.equal(tradeEdgeTone(40, 'Major Overpay'), 'caution');
    assert.equal(tradeEdgeTone(0), 'neutral');
    assert.deepEqual(tradeBandTag('Major Overpay'), { label: 'Major overpay', tone: 'caution' });
    assert.equal(tradeBandTag('Favorable')?.tone, 'positive');
    assert.equal(tradeBandTag(''), null);
  });
  it('returns the rationale whole', () => {
    const long = 'Their team is rebuilding and needs a young RB. You have WR depth and need a starter at RB, which makes this a fit for both sides.';
    assert.equal(tradeFullRationale({ rationale: ` ${long} ` }), long);
    assert.equal(tradeFullRationale({ rationale: ' ' }), null);
  });
  it('builds the sub line and partner tag', () => {
    assert.equal(tradeAssetSub({ position: 'WR', team: 'TM', age: 24 }), 'WR · TM · Age 24');
    assert.deepEqual(tradePartnerTag({ partner_team_archetype_label: 'Rebuilding' }), { label: 'Rebuilding', tone: 'accent' });
    assert.equal(tradePartnerTag({}), null);
  });
});
