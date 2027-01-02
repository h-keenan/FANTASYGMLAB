import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PRIVATE_LEAGUE_BODY, PRIVATE_LEAGUE_STEPS_LABEL, PRIVATE_LEAGUE_TITLE, PRIVATE_LEAGUE_TRY_AGAIN, PRIVATE_LEAGUE_USE_SLEEPER, isPrivateLeagueFailure } from './privateLeagueHelp.ts';

test('applies to ESPN, Fleaflicker and MFL private leagues only', () => {
  assert.equal(isPrivateLeagueFailure('espn', 'private_league'), true);
  assert.equal(isPrivateLeagueFailure('fleaflicker', 'private_league'), true);
  assert.equal(isPrivateLeagueFailure('mfl', 'private_league'), true);
  assert.equal(isPrivateLeagueFailure('yahoo', 'private_league'), false);
  assert.equal(isPrivateLeagueFailure('espn', 'league_not_found'), false);
  assert.equal(isPrivateLeagueFailure('espn', null), false);
});

test('keeps the words short, plain and free of em-dashes', () => {
  for (const line of [PRIVATE_LEAGUE_TITLE, PRIVATE_LEAGUE_BODY, PRIVATE_LEAGUE_USE_SLEEPER, PRIVATE_LEAGUE_STEPS_LABEL, PRIVATE_LEAGUE_TRY_AGAIN]) {
    assert.doesNotMatch(line, /[—–]/);
  }
  assert.equal(PRIVATE_LEAGUE_TRY_AGAIN, 'Try again');
  assert.ok(PRIVATE_LEAGUE_BODY.length < 90);
});
