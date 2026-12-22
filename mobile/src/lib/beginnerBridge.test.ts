import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { createBridgeAnalytics } from './beginnerBridgeAnalytics.ts';
import { BRIDGE_CARD, SWITCH_PROMPT, bridgeMilestone, showsBridgeCard, showsSwitchPrompt } from './beginnerBridge.ts';

test('bridge milestone: week 4 or later, playoffs, or a finished season', () => {
  assert.equal(bridgeMilestone({ phase: 'regular_season', week: 3 }), null);
  assert.equal(bridgeMilestone({ phase: 'regular_season', week: 4 }), 'week3');
  assert.equal(bridgeMilestone({ phase: 'playoffs', week: 15 }), 'playoffs');
  assert.equal(bridgeMilestone({ phase: 'complete', week: 1 }), 'season_done');
  assert.equal(bridgeMilestone(null), null);
});

test('both prompts are for beginners only and never for a user who said no', () => {
  assert.equal(showsBridgeCard('advanced', 'week3'), false);
  assert.equal(showsBridgeCard(null, 'week3'), false);
  assert.equal(showsBridgeCard('new_to_fantasy', 'week3'), true);
  const now = 5_000_000;
  assert.equal(showsSwitchPrompt('beginner', String(now - 10), false, now), true);
  assert.equal(showsSwitchPrompt('beginner', String(now - 10), true, now), false);
  assert.equal(showsSwitchPrompt('advanced', String(now - 10), false, now), false);
});

test('copy has no em-dashes', () => {
  assert.ok(!JSON.stringify([BRIDGE_CARD, SWITCH_PROMPT]).includes('—'));
});

test('analytics sends fixed ids on feature_use', () => {
  const calls: string[] = [];
  const a = createBridgeAnalytics((f, act, o) => calls.push(`${f}:${act}:${String(o?.props.item_kind)}`));
  a.trackBridgeCardViewed('week3');
  a.trackBridgeCardViewed('week3');
  a.trackSwitchOffered('beginner');
  a.trackSwitchAccepted('beginner');
  assert.deepEqual(calls, ['bridge_card:viewed:week3', 'experience_switch:offered:beginner', 'experience_switch:accepted:beginner']);
});

test('mobile twins are byte-identical to web', () => {
  for (const f of ['beginnerBridge.ts', 'beginnerBridgeAnalytics.ts']) {
    const here = readFileSync(path.join(process.cwd(), 'src/lib', f), 'utf8');
    const web = readFileSync(path.join(process.cwd(), '../web-next/src/lib', f), 'utf8');
    assert.equal(here, web);
  }
});
