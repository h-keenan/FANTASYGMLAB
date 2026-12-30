import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { eventBadgeColors } from './eventBadgeColors.ts';

const colors = { warning: 'amber', accent: 'cyan', success: 'green', textSecondary: 'gray' };

test('news types read amber, cyan, green and gray, never red', () => {
  const map = eventBadgeColors(colors);
  assert.deepEqual(map, { 'injury/status': 'amber', transaction: 'cyan', 'role/depth chart': 'green', 'off-field/drama': 'gray' });
});

test('News, Today alerts and the player page all use the one mapping', () => {
  for (const file of ['../screens/NewsScreen.tsx', '../components/AlertsSection.tsx', '../screens/PlayerDetailScreen.tsx']) {
    const src = readFileSync(join(import.meta.dirname, file), 'utf8');
    assert.match(src, /from '\.\.\/lib\/eventBadgeColors'/, file);
    assert.doesNotMatch(src, /function (eventBadgeColors|newsImpactColor)/, file);
  }
});
