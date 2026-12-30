import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { choicesFor, currentBlock, myMatchup, reactionOutcome, reactionTags, showsControl, weekCountText, type ReactionsBlock } from './simReactions.ts';

const block = (): ReactionsBlock => ({
  options: [
    { id: 'good_luck', text: 'Good luck', when: 'before' },
    { id: 'good_game', text: 'Good game', when: 'after' },
    { id: 'nice_win', text: 'Nice win', when: 'after' },
  ],
  muted: false,
  matchups: [
    { week: 9, when: 'before', home: '3', away: '8', count: 0, you: true, can_react: true, choices: ['good_luck'], mine: null, theirs: null },
    { week: 8, when: 'after', home: '3', away: '5', count: 2, you: true, can_react: true, choices: ['good_game', 'nice_win'], mine: { id: 'good_game', text: 'Good game' }, theirs: { id: 'nice_win', text: 'Nice win', from: 'Pike Street Owls' } },
    { week: 8, when: 'after', home: '1', away: '2', count: 1, you: false, can_react: false },
  ],
});

describe('reactions words and rules', () => {
  it('finds your game, offers what it accepts and tags who sent what', () => {
    const b = block();
    assert.equal(myMatchup(b, 9, 'before')?.home, '3');
    assert.equal(myMatchup(b, 8, 'before'), null);
    assert.deepEqual(choicesFor(b, myMatchup(b, 8, 'after')!).map((o) => o.text), ['Good game', 'Nice win']);
    assert.deepEqual(reactionTags(myMatchup(b, 8, 'after')!), ['Pike Street Owls: Nice win', 'You: Good game']);
    assert.deepEqual(reactionTags(myMatchup(b, 9, 'before')!), []);
  });

  it('counts a finished week for everybody and draws no control for a muted person', () => {
    const b = block();
    assert.equal(weekCountText(b, 8), '3 reactions');
    assert.equal(weekCountText(b, 9), '');
    assert.equal(showsControl(b, myMatchup(b, 9, 'before')), true);
    assert.equal(showsControl({ ...b, muted: true }, myMatchup(b, 9, 'before')), false);
  });

  it('maps an answer to the new block or a plain Try again line, and a fresh read beats an older send', () => {
    const b = block();
    assert.deepEqual(reactionOutcome({ ok: true, reactions: b }), { kind: 'done', block: b });
    assert.equal((reactionOutcome({ ok: false, reason: 'nope' }) as { message: string }).message, 'Could not send that. Try again.');
    const sent = block();
    assert.equal(currentBlock(b, { base: b, block: sent }), sent);
    assert.notEqual(currentBlock(block(), { base: b, block: sent }), sent);
  });
});
