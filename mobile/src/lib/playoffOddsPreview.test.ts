import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { oddsPreviewTeams } from './playoffOddsPreview.ts';

const teams = [1, 2, 3, 4, 5].map((n) => ({ roster_id: n }));

describe('oddsPreviewTeams', () => {
  it('shows the top three', () => {
    assert.deepEqual(oddsPreviewTeams(teams, '2').map((t) => t.roster_id), [1, 2, 3]);
  });
  it('adds your own team when it sits below the top three', () => {
    assert.deepEqual(oddsPreviewTeams(teams, '5').map((t) => t.roster_id), [1, 2, 3, 5]);
  });
  it('handles an unknown team and a short list', () => {
    assert.deepEqual(oddsPreviewTeams(teams, '').length, 3);
    assert.equal(oddsPreviewTeams(teams.slice(0, 2), '9').length, 2);
  });
});
