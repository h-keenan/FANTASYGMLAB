import assert from 'node:assert/strict';
import { test } from 'node:test';

import { myTeamNotShownLine } from './myTeamNotShown.ts';

test('nothing is said for none, missing or bad counts', () => {
  for (const value of [0, -1, null, undefined, Number.NaN]) assert.equal(myTeamNotShownLine(value), null);
});

test('the count is said in plain words with the reason', () => {
  assert.equal(myTeamNotShownLine(1), "1 player on your Sleeper roster isn't shown: retired or no current NFL record.");
  assert.equal(myTeamNotShownLine(3), "3 players on your Sleeper roster aren't shown: retired or no current NFL record.");
});
