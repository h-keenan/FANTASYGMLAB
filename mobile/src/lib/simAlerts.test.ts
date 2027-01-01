// Run with: node --experimental-strip-types --test src/lib/simAlerts.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { keepInRosterAlerts, simAlertTarget, SIM_LEAGUES_SETTING, withSimLeaguesSetting } from './simAlerts.ts';

const rows = [{ value: 'watch', label: 'Watch items', description: 'x' }];

test('the Fantasy Sim leagues group is listed only when the server sent its key', () => {
  assert.deepEqual(withSimLeaguesSetting(rows, { watch: true }), rows);
  assert.deepEqual(withSimLeaguesSetting(rows, null), rows);
  const listed = withSimLeaguesSetting(rows, { watch: true, sim_leagues: false });
  assert.equal(listed.length, 2);
  assert.equal(listed[1].label, 'Fantasy Sim leagues');
  assert.equal(listed[1].value, SIM_LEAGUES_SETTING.value);
});

test('a Fantasy Sim league alert has an app target and stays in the Today list', () => {
  assert.deepEqual(simAlertTarget({ sim_screen: 'SimLeagueDetail', sim_params: { id: 'S1' } }), { screen: 'SimLeagueDetail', params: { id: 'S1' } });
  assert.equal(simAlertTarget({}), null);
  assert.equal(keepInRosterAlerts({ sim_screen: 'SimLeagueDetail' }), true);
  assert.equal(keepInRosterAlerts({ matched_player_id: 'p1', roster_relationship: 'starter' }), true);
  assert.equal(keepInRosterAlerts({ matched_player_id: null, roster_relationship: null }), false);
});

test('the words carry no em dash and no emoji', () => {
  assert.doesNotMatch(`${SIM_LEAGUES_SETTING.label} ${SIM_LEAGUES_SETTING.description}`, /[—–\u{1F300}-\u{1FAFF}]/u);
});
