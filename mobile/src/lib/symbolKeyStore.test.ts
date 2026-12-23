import test from 'node:test';
import assert from 'node:assert/strict';
import { symbolKeyStore } from './symbolKeyStore.ts';

test('opens on a symbol, notifies subscribers, and closes', () => {
  let calls = 0;
  const off = symbolKeyStore.subscribe(() => (calls += 1));
  assert.equal(symbolKeyStore.get(), null);
  symbolKeyStore.open('fillin');
  assert.equal(symbolKeyStore.get(), 'fillin');
  symbolKeyStore.open('position');
  assert.equal(symbolKeyStore.get(), 'position');
  symbolKeyStore.close();
  symbolKeyStore.close();
  assert.equal(symbolKeyStore.get(), null);
  assert.equal(calls, 3);
  off();
  symbolKeyStore.open('ir');
  symbolKeyStore.close();
  assert.equal(calls, 3);
});
