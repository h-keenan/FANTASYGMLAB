import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const read = (p: string): string => readFileSync(join(here, '..', p), 'utf8');

test('pull to refresh: every data page re-reads through usePullRefresh and keeps what is on screen with the Retry strip', () => {
  for (const file of ['screens/CommissionerScreen.tsx', 'screens/FantasySimScreen.tsx', 'screens/PickDetailScreen.tsx', 'screens/PlayerCompareScreen.tsx', 'screens/TradeOfferScreen.tsx']) {
    const src = read(file);
    assert.match(src, /usePullRefresh\(/, `${file} uses the shared pull hook`);
    assert.match(src, /<RefreshControl refreshing=\{pull\.refreshing\}/, `${file} has the pull control`);
    assert.match(src, /<RefreshFailedStrip/, `${file} keeps its content on a failed pull`);
  }
});

test('commissioner: the read is trusted for a minute, not five, and a return to the page re-reads when older', () => {
  const src = read('screens/CommissionerScreen.tsx');
  assert.match(src, /COMMISSIONER_FRESH_MS = 60_000/);
  assert.match(src, /staleTime: COMMISSIONER_FRESH_MS/);
  assert.match(src, /useFocusEffect\(/);
  assert.match(src, /enabled: ruleReady,\s*staleTime: COMMISSIONER_FRESH_MS/);
});

test('build an offer: a pull re-reads without clearing the offers on screen', () => {
  const src = read('screens/TradeOfferScreen.tsx');
  assert.match(src, /if \(!quiet\) \{\s*setResult\(null\);/);
  assert.match(src, /usePullRefresh\(\(\) => read\(result !== null\)\)/);
});
