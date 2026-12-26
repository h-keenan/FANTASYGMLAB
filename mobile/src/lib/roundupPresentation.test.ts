// Run with: node --experimental-strip-types --test src/lib/roundupPresentation.test.ts
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  BENCH_CARD_COPY,
  PREDICTABILITY_LABEL,
  beatMarginLabel,
  beatStarterNote,
  benchCardItems,
  calloutDetail,
  calloutNumbers,
  formatPoints,
  predictabilityToken,
  regretBarPercent,
  roundupReasonMessage,
  roundupWeeks,
  swapLine,
} from './roundupPresentation.ts';

test('formats points and swap lines', () => {
  assert.equal(formatPoints(3), '3.0');
  assert.equal(formatPoints(null), '0.0');
  assert.equal(
    swapLine({ started: { name: 'Alpha', points: 3 }, benched: { name: 'Beta', points: 21.04 } }),
    'Alpha (3.0) over Beta (21.0)',
  );
});

test('each predictability tag has its own label and semantic token', () => {
  const tags = ['foreseeable', 'coin_flip', 'unforeseeable'] as const;
  assert.equal(new Set(tags.map(predictabilityToken)).size, 3);
  assert.deepEqual(tags.map((t) => PREDICTABILITY_LABEL[t]), ['Foreseeable', 'Coin flip', 'Unforeseeable']);
});

test('reasons degrade to specific copy with a generic fallback', () => {
  assert.equal(roundupReasonMessage('no_completed_week').title, 'No roundup yet');
  assert.match(roundupReasonMessage('unsupported_platform').subtitle, /ESPN/);
  assert.equal(roundupReasonMessage('mystery').title, 'Roundup is not ready');
});

test('week lists and regret bars', () => {
  assert.deepEqual(roundupWeeks(3), [1, 2, 3]);
  assert.deepEqual(roundupWeeks(0), []);
  assert.equal(regretBarPercent(10, 20), 50);
  assert.equal(regretBarPercent(0, 20), 0);
  assert.equal(regretBarPercent(0.1, 100), 4);
});

test('web twin has the same copy and tag labels', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const web = readFileSync(join(here, '..', '..', '..', 'web-next', 'src', 'lib', 'roundupPresentation.ts'), 'utf8');
  for (const label of Object.values(PREDICTABILITY_LABEL)) assert.ok(web.includes(`"${label}"`), label);
  for (const reason of ['no_completed_week', 'unsupported_platform', 'no_sleeper_username_linked']) {
    const { title, subtitle } = roundupReasonMessage(reason);
    assert.ok(web.includes(title.replace(/'/g, "\\'")) || web.includes(title), title);
    assert.ok(web.includes(subtitle), subtitle);
  }
});

test('tags are never red', () => {
  for (const tag of ['foreseeable', 'coin_flip', 'unforeseeable'] as const) assert.notEqual(predictabilityToken(tag), 'danger');
});

test('bench cards hide when empty and cap at three', () => {
  assert.deepEqual(benchCardItems(undefined), []);
  assert.deepEqual(benchCardItems(null), []);
  assert.deepEqual(benchCardItems([]), []);
  assert.deepEqual(benchCardItems([1, 2, 3, 4, 5]), [1, 2, 3]);
});

test('beat-a-starter lines and callout sentence', () => {
  const item = { name: 'D. Kessler', points: 17.3, margin: 8.24, beat: { name: 'T. Brandt', points: 9.1, slot_label: 'Flex' } };
  assert.equal(beatStarterNote(item), 'Started T. Brandt at Flex, scored 9.1');
  assert.equal(beatMarginLabel(item), '+8.2 over starter');
  const base = { week: 9, lost_by: 3.2, left_on_bench: 13.2, your_score: 118.4, opponent_score: 121.6 };
  assert.deepEqual(calloutNumbers({ ...base, flip_players: [] }), { lostBy: '3.2', left: '13.2' });
  assert.equal(
    calloutDetail({ ...base, flip_players: [{ name: 'J. Marlowe' }, { name: 'D. Kessler' }] }),
    'Starting J. Marlowe and D. Kessler instead of two of your starters would have flipped Week 9 into a win. Final: 118.4 to 121.6.',
  );
  assert.match(calloutDetail({ ...base, flip_players: [{ name: 'J. Marlowe' }] }), /instead of one of your starters/);
  assert.equal(calloutDetail({ ...base, flip_players: [] }), 'Your best possible lineup would have flipped Week 9 into a win. Final: 118.4 to 121.6.');
});

test('copy has no em dashes or all caps words', () => {
  const text = JSON.stringify(BENCH_CARD_COPY);
  assert.ok(!text.includes('\u2014'));
  assert.ok(!/\b[A-Z]{4,}\b/.test(text));
});
