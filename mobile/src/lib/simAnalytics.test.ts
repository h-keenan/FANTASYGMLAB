// Run with: node --experimental-strip-types --test src/lib/simAnalytics.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimAnalytics } from './simAnalyticsCore.ts';

function make() {
  const calls: Array<{ feature: string; action: string; props: Record<string, unknown> }> = [];
  const sim = createSimAnalytics((feature, action, o) => calls.push({ feature, action, props: o.props }));
  return { sim, calls };
}

test('started carries the source and nothing personal', () => {
  const { sim, calls } = make();
  sim.trackSimStarted('onboarding_tab');
  assert.deepEqual(calls, [{ feature: 'sim_game', action: 'started', props: { source_surface: 'onboarding_tab' } }]);
});

test('source: noted wins once, then quickstart deep link, else hub', () => {
  const { sim } = make();
  assert.equal(sim.takeSimStartSource(true), 'quickstart_link');
  assert.equal(sim.takeSimStartSource(false), 'hub');
  sim.noteSimStartSource('onboarding_practice');
  assert.equal(sim.takeSimStartSource(true), 'onboarding_practice');
  assert.equal(sim.takeSimStartSource(true), 'quickstart_link');
});

test('week_advanced carries the week as an integer and ignores junk', () => {
  const { sim, calls } = make();
  sim.trackSimWeekAdvanced(3);
  sim.trackSimWeekAdvanced(Number.NaN);
  assert.deepEqual(calls, [{ feature: 'sim_game', action: 'week_advanced', props: { week: 3 } }]);
});

test('season_finished fires once per game', () => {
  const { sim, calls } = make();
  sim.trackSimSeasonFinishedOnce('g1', 17);
  sim.trackSimSeasonFinishedOnce('g1', 17);
  sim.trackSimSeasonFinishedOnce('g2', 16);
  assert.deepEqual(calls.map((c) => [c.action, c.props.week]), [['season_finished', 17], ['season_finished', 16]]);
});
