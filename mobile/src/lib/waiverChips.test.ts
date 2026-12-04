import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { acquisitionView, filterByRecommendation, waiverReasonChips, waiverReasonLine } from './waiverChips.ts';
import { faabDisplayText } from './faabDisplay.ts';

describe('waiverReasonChips', () => {
  it('maps real signals, catalysts first, capped at 2', () => {
    assert.deepEqual(
      waiverReasonChips({
        sleeper_trending_add: true,
        faab: { reasons: ['Fills a starting WR need for you', 'Usage up 40% lately', '3 teams need a WR'] },
      }),
      ['Trending', 'Usage +40%'],
    );
  });

  it('never invents a chip without a backing signal', () => {
    assert.deepEqual(waiverReasonChips({ faab: { reasons: ['Something else'] } }), []);
    assert.deepEqual(waiverReasonChips({}), []);
  });

  it('maps role, depth chart and injury cover', () => {
    assert.deepEqual(
      waiverReasonChips(
        { injury_replacement_fit: true, faab: { reasons: ['Moved up 2 spots on the depth chart', 'Role rising'] } },
        3,
      ),
      ['Role rising', 'Depth chart up', 'Injury cover'],
    );
  });
});

describe('bigger upgrade chip', () => {
  it('is one short line with the lineup gain, first, and absent without the server flag', () => {
    assert.deepEqual(waiverReasonChips({ bigger_upgrade: true, lineup_ppw: 1.84, sleeper_trending_add: true }), [
      'Bigger than your need: +1.8 pts/wk',
      'Trending',
    ]);
    assert.deepEqual(waiverReasonChips({ lineup_ppw: 1.84 }), []);
    assert.deepEqual(waiverReasonChips({ bigger_upgrade: true, lineup_ppw: null }), ['Bigger than your need']);
  });
});

describe('filterByRecommendation', () => {
  it('filters by recommendation label', () => {
    const rows = [{ recommendation_label: 'Add' }, { recommendation_label: 'Stash' }];
    assert.equal(filterByRecommendation(rows, 'Stash').length, 1);
    assert.equal(filterByRecommendation(rows, 'all').length, 2);
  });
});

describe('waiverReasonLine', () => {
  it('is the top chip plus a count of the rest (chips and the usage flag)', () => {
    const line = waiverReasonLine({
      sleeper_trending_add: true,
      injury_replacement_fit: true,
      usage_flag: { label: 'Role growing' },
      faab: { reasons: ['Usage up 40% lately'] },
    });
    assert.deepEqual(line, { line: 'Trending', more: 3 });
  });
  it('falls back to the usage flag and is empty with no signals', () => {
    assert.deepEqual(waiverReasonLine({ usage_flag: { label: 'Role growing' } }), { line: 'Role growing', more: 0 });
    assert.deepEqual(waiverReasonLine({}), { line: null, more: 0 });
  });
});

describe('acquisition states', () => {
  it('free agent: first chip, add-now action, no bid', () => {
    assert.deepEqual(waiverReasonChips({ acquisition: 'free_agent_now', sleeper_trending_add: true }), [
      'Free agent · add now',
      'Trending',
    ]);
    assert.deepEqual(acquisitionView({ acquisition: 'free_agent_now', acquisition_reason: ' Instant. ' }), {
      kind: 'free_agent',
      addNow: true,
      reason: 'Instant.',
    });
    assert.deepEqual(faabDisplayText(null, 'free_agent_now'), { isBid: false, primary: 'No bid', secondary: 'Free agent' });
  });

  it('on waivers keeps the claim and the bid; no add-now, no free-agent chip', () => {
    assert.equal(acquisitionView({ acquisition: 'on_waivers' }).addNow, false);
    assert.deepEqual(waiverReasonChips({ acquisition: 'on_waivers' }), []);
    assert.equal(faabDisplayText(null, 'on_waivers').primary, 'Waiver claim');
  });

  it('locked and unknown are never an add-now action', () => {
    assert.equal(acquisitionView({ acquisition: 'locked_until_waivers' }).kind, 'locked');
    assert.equal(acquisitionView({ acquisition: 'locked_until_waivers' }).addNow, false);
    assert.equal(acquisitionView({ acquisition: 'unknown' }).addNow, false);
    assert.deepEqual(waiverReasonChips({ acquisition: 'unknown' }), []);
  });

  it('an older server (no status) renders as before', () => {
    assert.deepEqual(acquisitionView({}), { kind: 'none', addNow: false, reason: '' });
  });
});

it('a named injury cover replaces the bare "Injury cover" reason chip', () => {
  assert.deepEqual(waiverReasonChips({ injury_replacement_fit: true, injury_cover_for: 'Colston Loveland' }, 6), []);
  assert.deepEqual(waiverReasonChips({ injury_replacement_fit: true }, 6), ['Injury cover']);
});

it('a low-confidence FAAB bid is drawn wider; other confidences are unchanged', () => {
  const faab = { low_bid: 8, high_bid: 14, pct_low: 8, pct_high: 14, remaining: 100, dollars_known: true, label: 'x' };
  assert.equal(faabDisplayText({ ...faab, data_confidence: 'low' }).primary, '$6–$18');
  assert.equal(faabDisplayText({ ...faab, data_confidence: 'high' }).primary, '$8–$14');
  assert.equal(faabDisplayText(faab).primary, '$8–$14');
});
