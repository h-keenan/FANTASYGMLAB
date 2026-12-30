import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';

import { createOnClosedQueue } from './onClosedQueue.ts';

test('every opener callback runs exactly once on close, in order, including a second player opened over the first', () => {
  const q = createOnClosedQueue();
  const log: string[] = [];
  q.add(() => log.push('first'));
  q.add(() => log.push('second'));
  q.add(undefined);
  q.flush();
  assert.deepEqual(log, ['first', 'second']);
  q.flush();
  assert.deepEqual(log, ['first', 'second']);
});

test('a callback added while flushing waits for the next close', () => {
  const q = createOnClosedQueue();
  const log: string[] = [];
  q.add(() => {
    log.push('a');
    q.add(() => log.push('b'));
  });
  q.flush();
  assert.deepEqual(log, ['a']);
  q.flush();
  assert.deepEqual(log, ['a', 'b']);
});

test('the provider uses the queue, not a single overwritten ref', () => {
  const src = readFileSync(join(import.meta.dirname, '../context/PlayerQuickViewContext.tsx'), 'utf8');
  assert.match(src, /closedQueue\.flush\(\)/);
  assert.doesNotMatch(src, /onClosedRef/);
});
