import assert from 'node:assert/strict';
import { test } from 'node:test';

import { findManagerRow, headlineChips, tradeDateLabel } from './managerTendencies.ts';

test('headlineChips splits and drops not-enough-data lead-ins', () => {
  assert.deepEqual(headlineChips('Targets WRs. Sells picks.'), ['Targets WRs', 'Sells picks']);
  assert.deepEqual(headlineChips('Not enough trades yet (2 trades).'), []);
  assert.deepEqual(headlineChips('Not enough trades yet (2 trades). Sells picks.'), ['Sells picks']);
  assert.deepEqual(headlineChips(null), []);
});

test('findManagerRow matches roster id then team name', () => {
  const data = {
    ok: true,
    is_premium: true,
    upsell: null,
    managers: [{ roster_id: 3, team_name: 'Big Dogs', owner_handle: 'a', headline: 'x' }],
  };
  assert.equal(findManagerRow(data, '', 3)?.roster_id, 3);
  assert.equal(findManagerRow(data, ' big dogs ')?.roster_id, 3);
  assert.equal(findManagerRow(data, 'nope'), undefined);
});

test('tradeDateLabel formats date and week, degrades to week only, never invents', () => {
  assert.equal(tradeDateLabel('2026-10-04', 5), 'Oct 4, 2026 · Wk 5');
  assert.equal(tradeDateLabel('2026-10-04', 0), 'Oct 4, 2026');
  assert.equal(tradeDateLabel('', 7), 'Week 7');
  assert.equal(tradeDateLabel(null, null), '');
});

test('every tendency label has the same tone name on web and app, and each tone is a theme token on both', async () => {
  const { readFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const here = (rel: string) => join(import.meta.dirname, rel);
  const block = (path: string) => {
    const source = readFileSync(here(path), 'utf8');
    const start = source.indexOf('LABEL_TONES');
    const text = source.slice(source.indexOf('{', start), source.indexOf('};', start));
    return [...text.matchAll(/(\w+):\s*['"](\w+)['"]/g)].map((m) => `${m[1]}=${m[2]}`).sort();
  };
  const app = block('./managerTendencies.ts');
  assert.ok(app.length >= 15);
  assert.deepEqual(app, block('../../../web-next/src/lib/managerTendencies.ts'));
  const theme = readFileSync(here('../theme.ts'), 'utf8');
  const css = readFileSync(here('../../../web-next/src/app/globals.css'), 'utf8');
  for (const tone of ['success', 'warning', 'accent', 'premium']) {
    assert.match(theme, new RegExp(`\\n  ${tone}: '`), `${tone} is not an app theme token`);
    assert.match(css, new RegExp(`--color-${tone}:`), `${tone} is not a web color token`);
  }
  const modal = readFileSync(here('../components/ManagerProfileModal.tsx'), 'utf8');
  assert.match(modal, /warning: colors\.warning, accent: colors\.accent, premium: colors\.premium/);
});
