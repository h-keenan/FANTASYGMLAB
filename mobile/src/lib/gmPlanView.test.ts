import assert from 'node:assert/strict';
import test from 'node:test';

import { capList, coreCountLabel, gmPlanHeroView, moreCountLabel, playoffLine, seeAllLabel, topOfLabel } from './gmPlanView.ts';

const base = { stance: 'rebuilding' as const, deadlineWeek: null, pastDeadline: false, tradeCount: 0, oddsPct: 0, record: '6-8', needs: 0 };

test('closed window leads with waivers', () => {
  const hero = gmPlanHeroView({ ...base, pastDeadline: true });
  assert.equal(hero.headline, 'Build for next year. Use waivers now, trade after the season.');
  assert.equal(hero.sub, '0% playoff odds at 6-8.');
  assert.deepEqual(hero.primary, { label: 'Open Waivers', target: 'waivers' });
});

test('open window with ideas leads with trades; no stance has no button', () => {
  const hero = gmPlanHeroView({ ...base, stance: 'competing', deadlineWeek: 11, tradeCount: 2 });
  assert.equal(hero.primary?.target, 'trades');
  assert.equal(hero.chips[1].label, 'Trades close Wk 11');
  assert.equal(gmPlanHeroView({ ...base, stance: '' }).primary, null);
});

test('lists cap at three', () => {
  assert.deepEqual(capList([1, 2, 3, 4, 5]), { head: [1, 2, 3], rest: [4, 5] });
  assert.equal(topOfLabel(11), 'top 3 of 11');
  assert.equal(seeAllLabel(11, 'step', false), 'See all 11 steps');
  assert.equal(moreCountLabel(11), '8 more');
  assert.equal(coreCountLabel(1, 36), '1 of 36');
  assert.equal(playoffLine(null, '3-7'), 'Record 3-7');
});
