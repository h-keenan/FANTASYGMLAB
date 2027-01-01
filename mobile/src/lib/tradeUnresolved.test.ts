import assert from 'node:assert/strict';
import { test } from 'node:test';

import { unresolvedHeld, unresolvedName, type HeldAsset } from './tradeUnresolved.ts';

const held: HeldAsset[] = [
  { id: '1', name: 'Ann Runner', side: 'send', kind: 'player' },
  { id: '2026:1:3', name: '2026 1st', side: 'receive', kind: 'pick' },
  { id: '9', name: ' ', side: 'receive', kind: 'player' },
];

test('only the assets the server could not find are named, on their own side', () => {
  assert.deepEqual(unresolvedHeld(['2026:1:3', '9'], held).map((a) => [a.id, a.side]), [['2026:1:3', 'receive'], ['9', 'receive']]);
  assert.deepEqual(unresolvedHeld(undefined, held), []);
  assert.deepEqual(unresolvedHeld(['404'], held), []);
});

test('a blank name falls back to a plain word', () => {
  assert.equal(unresolvedName(held[2]), 'A player');
  assert.equal(unresolvedName({ ...held[2], kind: 'pick' }), 'A draft pick');
});
