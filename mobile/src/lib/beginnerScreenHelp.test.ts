// Run with: node --experimental-strip-types --test src/lib/beginnerScreenHelp.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';

import { TRADE_HUB_PLAIN_INFO, myTeamHelpLines, playerQuickViewHelpLines, tradeHubInfoLines } from './beginnerScreenHelp.ts';
import { BEGINNER_HELP, experienceCopy } from './experienceCopy.ts';

const all = { value: true, overall: true, tier: true };

test('My Team help shows for beginners and unanswered, nothing for advanced', () => {
  assert.deepEqual(myTeamHelpLines(experienceCopy('beginner')), [BEGINNER_HELP.myTeamIntro, BEGINNER_HELP.myTeamValueTiers]);
  assert.equal(myTeamHelpLines(experienceCopy('new_to_fantasy')).length, 2);
  assert.equal(myTeamHelpLines(experienceCopy(null)).length, 2);
  assert.deepEqual(myTeamHelpLines(experienceCopy('advanced')), []);
});

test('quick view help only covers figures that are shown', () => {
  const copy = experienceCopy('beginner');
  assert.deepEqual(playerQuickViewHelpLines(copy, all), [BEGINNER_HELP.playerValue, BEGINNER_HELP.overallRating, BEGINNER_HELP.playerTier]);
  assert.deepEqual(playerQuickViewHelpLines(copy, { value: false, overall: true, tier: false }), [BEGINNER_HELP.overallRating]);
  assert.deepEqual(playerQuickViewHelpLines(experienceCopy('advanced'), all), []);
});

test('trade hub intro uses the idea intro without a posture sentence, stance help with one', () => {
  assert.deepEqual(tradeHubInfoLines(experienceCopy('beginner'), null), [BEGINNER_HELP.tradeHubIntro]);
  assert.deepEqual(tradeHubInfoLines(experienceCopy('beginner'), 'You are competing.'), ['You are competing.', BEGINNER_HELP.tradeHubPosture]);
  assert.deepEqual(tradeHubInfoLines(experienceCopy('advanced'), 'You are competing.'), ['You are competing.']);
  assert.deepEqual(tradeHubInfoLines(experienceCopy('advanced'), null), [TRADE_HUB_PLAIN_INFO]);
});
