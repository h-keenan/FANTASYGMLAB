import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';

const src = readFileSync(join(import.meta.dirname, '../components/OfflineBanner.tsx'), 'utf8');

test('the banner clears its Retry note on every connectivity change, so a new episode starts clean', () => {
  const sub = src.slice(src.indexOf('subscribeConnectivity((next)'), src.indexOf('// Any answer from /health'));
  assert.match(sub, /setRetryNote\(null\)/);
});

test('every health check carries a timeout, so a hung socket never holds the button', () => {
  assert.match(src, /controller\.abort\(\)/);
  assert.doesNotMatch(src, /fetch\(`\$\{env\.apiBaseUrl\}\/health`, \{ method: 'GET' \}\)/);
  assert.equal((src.match(/probeHealth\(\)/g) ?? []).length, 3);
});
