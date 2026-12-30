// Run with: node --experimental-strip-types --test src/lib/kitPrimitives.test.ts
// Kit foundations (Surface/GlassCard, ListRow, Chip, kit.ts, font weights). The app has no component renderer in its node
// test runner, so the component contracts (roles, labels, 44pt target, reduced-motion path) are checked on source text,
// the same way typographyMinimums.test.ts does, and the shared logic is exercised directly.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { FONT_WEIGHT, TYPE_FLOOR, TYPE_SIZE } from './designTokens.ts';
import { KIT_MIN_TARGET, listRowDivider, listRowSpoken, normalizeSurfacePadding, normalizeSurfaceVariant, PRIMITIVE_TEST_IDS, SURFACE_PADDING } from './uiPrimitives.ts';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(SRC, rel), 'utf8');

test('two font weights and a 12 floor', () => {
  assert.deepEqual(FONT_WEIGHT, { semibold: 600, bold: 700 });
  assert.equal(TYPE_FLOOR, 12);
  assert.equal(Math.min(...Object.values(TYPE_SIZE)), TYPE_FLOOR);
  assert.match(read('theme.ts'), /fontWeights = \{\s*semibold: '600',\s*bold: '700',\s*\} as const/);
});

test('surface variant and padding normalize and map to the spacing scale', () => {
  assert.equal(normalizeSurfaceVariant('primary'), 'primary');
  assert.equal(normalizeSurfaceVariant('bogus'), 'default');
  assert.equal(normalizeSurfaceVariant(undefined), 'default');
  assert.equal(normalizeSurfacePadding('lg'), 'lg');
  assert.equal(normalizeSurfacePadding('none'), 'none');
  assert.equal(normalizeSurfacePadding('xl'), 'md');
  assert.deepEqual(SURFACE_PADDING, { none: 0, sm: 8, md: 12, lg: 16 });
});

test('listRowDivider drops the divider on the last row only', () => {
  assert.deepEqual([0, 1, 2].map((i) => listRowDivider(i, 3)), [true, true, false]);
  assert.equal(listRowDivider(0, 1), false);
  assert.equal(listRowDivider(-1, 3), false);
});

test('listRowSpoken joins the non-empty parts', () => {
  assert.equal(listRowSpoken(['J. Chase', 'WR, CIN', '', null, '91']), 'J. Chase, WR, CIN, 91');
});

test('Chip: button role, selected/disabled state, label, 44pt target', () => {
  const src = read('components/Chip.tsx');
  assert.match(src, /accessibilityRole="button"/);
  assert.match(src, /accessibilityState=\{\{ selected, disabled \}\}/);
  assert.match(src, /accessibilityLabel=\{label\}/);
  assert.match(src, /minHeight: KIT_MIN_TARGET/);
  assert.equal(KIT_MIN_TARGET, 44);
  assert.match(src, /testID = PRIMITIVE_TEST_IDS\.chip/);
  // Presses through PressableScale, which carries the Reduce Motion path (fade only, no shrink).
  assert.match(src, /from '\.\/PressableScale'/);
  assert.match(read('components/PressableScale.tsx'), /reduceMotionChanged/);
});

test('ListRow: 44pt, tappable row is a labelled button with a chevron, money tone is success green', () => {
  const src = read('components/ListRow.tsx');
  assert.match(src, /minHeight: KIT_MIN_TARGET/);
  assert.match(src, /accessibilityRole="button"/);
  assert.match(src, /accessibilityLabel=\{accessibilityLabel \?\? listRowSpoken/);
  // a tappable row shows the chevron unless it carries its own end action (a Claim button) or chevron={false}
  assert.match(src, /chevron \?\? \(Boolean\(onPress\) && !action\)/);
  assert.match(src, /money: \{ color: colors\.success \}/);
  assert.match(src, /importantForAccessibility="no-hide-descendants"/);
  assert.doesNotMatch(src, /danger/i);
  assert.equal(PRIMITIVE_TEST_IDS.listRow, 'list-row');
});

test('GlassCard keeps its legacy props and gains variant / padding / onPress', () => {
  const src = read('components/GlassCard.tsx');
  for (const prop of ['compact', 'padding', 'radius', 'primary', 'variant', 'onPress']) assert.match(src, new RegExp(`\\b${prop}\\b`));
  assert.match(src, /onPress && styles\.tap/);
  assert.match(src, /tap: \{ minHeight: 44 \}/);
  assert.match(src, /accessibilityRole="button"/);
  // The default look is unchanged: same fill, rim and radius tokens.
  assert.match(src, /backgroundColor: colors\.glass/);
  assert.match(src, /borderRadius: radii\.lg/);
});

test('kit.ts exposes one tab control (SegmentedControl) and the other primitives from one place', () => {
  const src = read('components/kit.ts');
  for (const name of ['Surface', 'ListRow', 'Chip', 'Button', 'SegmentedControl', 'Tabs']) assert.match(src, new RegExp(`as ${name}\\b`));
  assert.match(src, /preferred tab control/);
});
