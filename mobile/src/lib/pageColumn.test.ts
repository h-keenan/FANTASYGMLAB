import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { PAGE_MAX_WIDTH, pageUsesColumn } from './pageColumn.ts';
import { FOOTER_PILL_MAX_WIDTH } from './appFooter.ts';

const SRC = join(process.cwd(), 'src');

test('the page column is wider than any phone, so a phone is unchanged, and is the same shared value everywhere', () => {
  assert.ok(PAGE_MAX_WIDTH > 440);
  assert.ok(FOOTER_PILL_MAX_WIDTH <= PAGE_MAX_WIDTH);
  assert.equal(pageUsesColumn('Dashboard'), true);
  assert.equal(pageUsesColumn('Onboarding'), false);
});

test('every page goes through the one container, and the footer no longer turns off by width', () => {
  const screens = readFileSync(join(SRC, 'navigation/screens.tsx'), 'utf8');
  const entries = screens.split('\n').filter((l: string) => /^ {2}\w+: withScreenBackground\(/.test(l));
  assert.ok(entries.length > 60);
  for (const line of entries) {
    const name = line.trim().split(':')[0];
    assert.ok(line.includes(`'${name}')`), `${name} must pass its route name to withScreenBackground`);
  }
  const footer = readFileSync(join(SRC, 'components/AppFooter.tsx'), 'utf8');
  assert.ok(!footer.includes('useWindowDimensions'));
});
