import assert from 'node:assert/strict';
import test from 'node:test';

import { externalOpenFailureMessage, openExternalWith } from './externalLink.ts';
import { SUPPORT_EMAIL } from './support.ts';

test('a mail link that cannot open names the support address', () => {
  assert.match(externalOpenFailureMessage('mailto:x@y.z'), new RegExp(SUPPORT_EMAIL.replace('.', '\\.')));
});

test('a web link that cannot open says so plainly', () => {
  assert.match(externalOpenFailureMessage('https://example.com'), /could not open that link/);
});

test('a rejected open reports once and resolves false, never throws', async () => {
  const seen: string[] = [];
  const ok = await openExternalWith(() => Promise.reject(new Error('no handler')), 'mailto:a@b.c', (m) => seen.push(m));
  assert.equal(ok, false);
  assert.equal(seen.length, 1);
});

test('an open that works reports nothing', async () => {
  const seen: string[] = [];
  const ok = await openExternalWith(() => Promise.resolve(true), 'https://example.com', (m) => seen.push(m));
  assert.equal(ok, true);
  assert.deepEqual(seen, []);
});
