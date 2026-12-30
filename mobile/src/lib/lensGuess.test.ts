import test from 'node:test';
import assert from 'node:assert/strict';

import { markLensConfirmed, markLensGuessed, resetLensGuesses } from './lensGuess.ts';
import { shouldPersistQuery } from './persistFilter.ts';

const q = (lens: string) => ({ queryKey: ['user', 'u1', 'league', 'L1', 'dashboard', lens], state: { status: 'success' } });

test('a result read under a guessed lens is not persisted', () => {
  resetLensGuesses();
  assert.equal(shouldPersistQuery(q('Dynasty')), true);
  markLensGuessed('L1', 'Dynasty');
  assert.equal(shouldPersistQuery(q('Dynasty')), false);
  assert.equal(shouldPersistQuery(q('Non-Dynasty')), true);
  markLensConfirmed('L1', 'Dynasty');
  assert.equal(shouldPersistQuery(q('Dynasty')), true);
  resetLensGuesses();
});
