import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { nextTwistLine, thisTwistLine } from './simLeagueRanks.ts';
import { twistLine, twistOf } from './simLeagues.ts';

const superflex = { id: 'superflex', name: 'Superflex', text: 'One extra starting spot that a quarterback can fill.' };

describe('season twist words', () => {
  it('makes one line of a name and its sentence, and nothing without both', () => {
    assert.equal(twistLine(superflex), 'Superflex: One extra starting spot that a quarterback can fill.');
    assert.equal(twistLine(null), '');
    assert.equal(twistLine(undefined), '');
    assert.equal(twistOf({ id: 'old', name: '', text: 'x' }), null);
    assert.equal(twistOf({ id: 'old', name: 'Old rule', text: 'What it did.' })?.name, 'Old rule');
  });

  it("says this season's twist only when there is one (a Classic season sends none)", () => {
    assert.equal(thisTwistLine({ this: superflex, next: null }), 'This season: Superflex. One extra starting spot that a quarterback can fill.');
    assert.equal(thisTwistLine({ this: null, next: null }), '');
    assert.equal(thisTwistLine(undefined), '');
  });

  it("announces next season with the sign-up moment in the reader's own zone", () => {
    const twists = { this: null, next: { ...superflex, starts_on: '2027-01-25' } };
    assert.equal(
      nextTwistLine(twists, 'en-US', 'America/New_York'),
      'Next season: Superflex. One extra starting spot that a quarterback can fill. Sign-up opens Sun, Jan 24 at 7:00 PM EST.',
    );
    assert.ok(nextTwistLine(twists, 'en-US', 'UTC').includes('Mon, Jan 25 at 12:00 AM UTC'));
    assert.equal(nextTwistLine({ this: null, next: null }), '');
    assert.equal(nextTwistLine({ this: null, next: { ...superflex, starts_on: 'junk' } }), 'Next season: Superflex. One extra starting spot that a quarterback can fill.');
  });
});
