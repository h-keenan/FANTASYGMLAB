// Run with: node --experimental-strip-types --test src/lib/deskGrid.test.ts
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { deskGridColumns } from './deskGrid.ts';

test('two columns on a normal phone (390 wide), one at 320 wide or with large text', () => {
  assert.equal(deskGridColumns(390, 1), 2);
  assert.equal(deskGridColumns(430, 1.15), 2);
  assert.equal(deskGridColumns(320, 1), 1);
  assert.equal(deskGridColumns(390, 1.5), 1);
});
